import {
  defineEffect,
  defineLifecycle,
  EffectFailure,
  type JsonObject,
  type LifecycleRecord,
} from '@nocobase/lifecycle';
import {
  isValidPolishNip,
  normalizeNip,
  type VatRegistryLookup,
  type VatRegistryService,
} from '../providers/vat-registry.js';

export type CompanyVatState =
  'notRequested' | 'pending' | 'fetching' | 'enriched' | 'notFound' | 'failed';

export const COMPANY_VAT_LIFECYCLE = 'crmCompaniesVatLookup';
export const COMPANY_VAT_EFFECT = 'crmCompanies.fetchVatData';

const MAPPED_FIELDS = [
  'name',
  'regon',
  'krs',
  'vatStatus',
  'workingAddress',
  'residenceAddress',
] as const;

type MappedField = (typeof MAPPED_FIELDS)[number];
type MappedValues = Record<MappedField, string | null>;

type CompanyVatRecord = LifecycleRecord & {
  readonly nip?: string | null;
  readonly vatLookupStatus: CompanyVatState;
  readonly vatLifecycleVersion: number;
  readonly vatLookupGeneration: number;
  readonly vatLookupSnapshot?: Partial<MappedValues> | null;
  readonly vatLookupManualFields?: readonly MappedField[] | null;
};

interface CompanyVatTypes {
  record: CompanyVatRecord;
  state: CompanyVatState;
  parameters: Record<string, never>;
  services: { registry: VatRegistryService };
}

interface LookupInput {
  readonly requestedNip: string;
  readonly generation: number;
  readonly baseline: MappedValues;
  readonly registryBaseline: Partial<MappedValues>;
  readonly preserve: readonly MappedField[];
}

interface LookupResult extends VatRegistryLookup {
  readonly generation: number;
  readonly baseline: MappedValues;
  readonly registryBaseline: Partial<MappedValues>;
  readonly preserve: readonly MappedField[];
}

function mappedValues(values: Record<string, unknown>): MappedValues {
  return Object.fromEntries(
    MAPPED_FIELDS.map((field) => [
      field,
      typeof values[field] === 'string' && values[field] ? values[field] : null,
    ]),
  ) as MappedValues;
}

function lookupInput(
  input: Record<string, unknown>,
  record: CompanyVatRecord,
): LookupInput {
  const baseline =
    input.baseline && typeof input.baseline === 'object'
      ? mappedValues(input.baseline as Record<string, unknown>)
      : mappedValues(record);
  const registryBaseline =
    input.registryBaseline && typeof input.registryBaseline === 'object'
      ? mappedValues(input.registryBaseline as Record<string, unknown>)
      : (record.vatLookupSnapshot ?? {});
  const preserve = [
    ...new Set([
      ...(Array.isArray(input.preserve)
        ? input.preserve.filter((field): field is MappedField =>
            MAPPED_FIELDS.includes(field as MappedField),
          )
        : []),
      ...(record.vatLookupManualFields ?? []),
    ]),
  ];
  return {
    requestedNip:
      typeof input.requestedNip === 'string'
        ? normalizeNip(input.requestedNip)
        : '',
    generation:
      typeof input.generation === 'number'
        ? input.generation
        : record.vatLookupGeneration,
    baseline,
    registryBaseline,
    preserve,
  };
}

function normalizedValue(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  return JSON.stringify(value);
}

function isSameValue(left: unknown, right: unknown): boolean {
  return normalizedValue(left) === normalizedValue(right);
}

/**
 * The lookup-derived part of a company record: mapped fields that still hold
 * the last registry answer and were not edited by a person. Manual edits and
 * values owned by other sources never match the snapshot and stay untouched.
 */
function registryDerivedValues(
  record: Record<string, unknown>,
): Record<string, null> {
  const company = record as CompanyVatRecord;
  const manual = new Set(company.vatLookupManualFields ?? []);
  const snapshot = company.vatLookupSnapshot ?? {};
  const derived: Record<string, null> = {};
  for (const field of MAPPED_FIELDS) {
    if (manual.has(field) || !Object.hasOwn(snapshot, field)) continue;
    if (isSameValue(record[field], snapshot[field])) derived[field] = null;
  }
  return derived;
}

/**
 * Everything a NIP removal or change resets: registry-derived mapped values
 * plus the lookup provenance and evidence. The NIP itself is written by the
 * caller in the same transaction.
 */
export function registryClearValues(
  record: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...registryDerivedValues(record),
    vatLookupSnapshot: null,
    vatLookupDate: null,
    vatLookupCompletedAt: null,
    vatRequestId: null,
  };
}

const beginLookup = defineEffect<CompanyVatTypes>({
  name: `${COMPANY_VAT_EFFECT}.begin`,
  onSuccess: 'startLookup',
  async run({ input, record }) {
    // Echo the request parameters into the next journaled transition while
    // binding them to the generation written atomically with the request.
    return {
      ...input,
      requestedNip:
        typeof input.requestedNip === 'string'
          ? normalizeNip(input.requestedNip)
          : '',
      generation: record.vatLookupGeneration,
    };
  },
});

const fetchVatData = defineEffect<CompanyVatTypes>({
  name: COMPANY_VAT_EFFECT,
  retry: {
    attempts: 3,
    backoffMs: 2_000,
    factor: 2,
    maxMs: 10_000,
    shouldRetry: (error) => error instanceof EffectFailure && error.retry,
  },
  // The HTTP client itself times out after ten seconds. This also leaves room
  // for the process-wide rate limiter to release a queued lookup.
  timeoutMs: 30_000,
  onSuccess: 'completeLookup',
  onFailure: 'failLookup',
  async run({ input, record, services, signal }) {
    const request = lookupInput(input, record);
    if (
      !isValidPolishNip(request.requestedNip) ||
      normalizeNip(record.nip ?? '') !== request.requestedNip ||
      record.vatLookupGeneration !== request.generation
    ) {
      return {
        kind: 'stale',
        nip: request.requestedNip,
        date: '',
        completedAt: new Date().toISOString(),
        requestId: null,
        generation: request.generation,
        baseline: request.baseline,
        registryBaseline: request.registryBaseline,
        preserve: request.preserve,
      };
    }

    try {
      const result = await services.registry.lookup(
        request.requestedNip,
        signal,
      );
      return {
        ...result,
        generation: request.generation,
        baseline: request.baseline,
        registryBaseline: request.registryBaseline,
        preserve: request.preserve,
      } satisfies LookupResult;
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        'retryable' in error &&
        'date' in error &&
        'completedAt' in error
      ) {
        const failure = error as {
          code: string;
          message: string;
          retryable: boolean;
          date: string;
          completedAt: string;
          requestId?: string | null;
        };
        throw new EffectFailure(failure.code, failure.message, {
          retry: failure.retryable,
          details: {
            date: failure.date,
            completedAt: failure.completedAt,
            requestId: failure.requestId ?? null,
            generation: request.generation,
            requestedNip: request.requestedNip,
          },
        });
      }
      throw error;
    }
  },
});

export const companyVatLifecycle = defineLifecycle<CompanyVatTypes>({
  name: COMPANY_VAT_LIFECYCLE,
  key: COMPANY_VAT_LIFECYCLE,
  version: 1,
  collection: 'crmCompanies',
  definitionField: 'vatLifecycleDefinition',
  stateField: 'vatLookupStatus',
  changedAtField: 'vatLookupStatusChangedAt',
  versionField: 'vatLifecycleVersion',
  initial: 'notRequested',
  states: [
    { name: 'notRequested', title: 'Not requested', meta: { tone: 'neutral' } },
    { name: 'pending', title: 'Pending', meta: { tone: 'info' } },
    { name: 'fetching', title: 'Fetching', meta: { tone: 'info' } },
    { name: 'enriched', title: 'Enriched', meta: { tone: 'success' } },
    { name: 'notFound', title: 'Not found', meta: { tone: 'warning' } },
    { name: 'failed', title: 'Failed', meta: { tone: 'warning' } },
  ],
  create: {
    validate: (values) => {
      const nip = typeof values.nip === 'string' ? values.nip : '';
      return nip && !isValidPolishNip(nip)
        ? [{ field: 'nip', message: 'Enter a valid Polish NIP.' }]
        : [];
    },
  },
  onEnter: { pending: [beginLookup] },
  transitions: {
    requestLookup: {
      title: 'Request VAT lookup',
      from: [
        'notRequested',
        'pending',
        'fetching',
        'enriched',
        'notFound',
        'failed',
      ],
      to: 'pending',
      manual: false,
      guard: ({ record, input }) => {
        const nip =
          typeof input.requestedNip === 'string'
            ? normalizeNip(input.requestedNip)
            : '';
        return (
          (isValidPolishNip(nip) && normalizeNip(record.nip ?? '') === nip) || {
            code: 'nipChanged',
            message: 'The company NIP changed before lookup started.',
            kind: 'precondition',
          }
        );
      },
      set: ({ record, input }) => ({
        // A changed NIP belongs to a different company: drop the previous
        // company's registry-derived values before the new lookup may fill
        // them. Manual edits and other-source data are preserved.
        ...(input.clearPrevious
          ? registryClearValues(record)
          : {}),
        vatLookupGeneration: record.vatLookupGeneration + 1,
        vatLookupError: null,
      }),
    },
    clearNip: {
      title: 'Clear VAT lookup',
      from: [
        'notRequested',
        'pending',
        'fetching',
        'enriched',
        'notFound',
        'failed',
      ],
      to: 'notRequested',
      manual: false,
      guard: ({ record }) =>
        !record.nip || {
          code: 'nipStillPresent',
          message: 'The company still has a NIP.',
          kind: 'precondition',
        },
      set: ({ record }) => ({
        ...registryClearValues(record),
        vatLookupError: null,
      }),
    },
    startLookup: {
      title: 'Start VAT lookup',
      from: 'pending',
      to: 'fetching',
      manual: false,
      guard: ({ record, input }) => {
        const nip =
          typeof input.requestedNip === 'string'
            ? normalizeNip(input.requestedNip)
            : '';
        return (
          (isValidPolishNip(nip) &&
            normalizeNip(record.nip ?? '') === nip &&
            record.vatLookupGeneration === input.generation) || {
            code: 'staleLookup',
            message:
              'This VAT lookup was superseded by a newer company update.',
            kind: 'precondition',
          }
        );
      },
      set: () => ({ vatLookupError: null }),
      effects: [fetchVatData],
    },
    completeLookup: {
      title: 'Complete VAT lookup',
      from: 'fetching',
      to: ['enriched', 'notFound'],
      manual: false,
      route: ({ input }) => (input.kind === 'found' ? 'enriched' : 'notFound'),
      guard: ({ record, input }) => {
        const result = input as Record<string, unknown>;
        return (
          ((result.kind === 'found' || result.kind === 'notFound') &&
            typeof result.nip === 'string' &&
            normalizeNip(record.nip ?? '') === result.nip &&
            result.generation === record.vatLookupGeneration) || {
            code: 'staleLookup',
            message:
              'This VAT lookup was superseded by a newer company update.',
            kind: 'precondition',
          }
        );
      },
      set: ({ record, input }) => {
        const result = input as unknown as LookupResult;
        const values: Record<string, unknown> = {
          vatLookupDate: result.date,
          vatLookupCompletedAt: result.completedAt,
          vatRequestId: result.requestId,
          vatLookupError: null,
        };
        if (result.kind !== 'found' || !result.subject) return values;

        const subject = result.subject;
        const mapped: MappedValues = {
          name: subject.name,
          regon: subject.regon ?? null,
          krs: subject.krs ?? null,
          vatStatus: subject.statusVat ?? null,
          workingAddress: subject.workingAddress ?? null,
          residenceAddress: subject.residenceAddress ?? null,
        };
        for (const field of MAPPED_FIELDS) {
          const current = record[field];
          const lastRegistryValue = result.registryBaseline[field];
          const unchangedSinceLookup = isSameValue(
            current,
            result.baseline[field],
          );
          const notManuallyEdited =
            lastRegistryValue !== undefined
              ? isSameValue(current, lastRegistryValue)
              : normalizedValue(current) === null;
          if (
            mapped[field] !== null &&
            !result.preserve.includes(field) &&
            unchangedSinceLookup &&
            notManuallyEdited
          ) {
            values[field] = mapped[field];
          }
        }
        values.vatLookupSnapshot = mapped;
        return values;
      },
    },
    failLookup: {
      title: 'Fail VAT lookup',
      from: 'fetching',
      to: 'failed',
      manual: false,
      guard: ({ record, input }) => {
        const details =
          input.details && typeof input.details === 'object'
            ? (input.details as Record<string, unknown>)
            : {};
        return details.generation === record.vatLookupGeneration &&
          typeof details.requestedNip === 'string' &&
          normalizeNip(record.nip ?? '') === details.requestedNip
          ? true
          : {
              code: 'staleLookup',
              message:
                'This VAT lookup was superseded by a newer company update.',
              kind: 'precondition',
            };
      },
      set: ({ input }) => {
        const details =
          input.details && typeof input.details === 'object'
            ? (input.details as Record<string, unknown>)
            : {};
        return {
          vatLookupDate: typeof details.date === 'string' ? details.date : null,
          vatLookupCompletedAt:
            typeof details.completedAt === 'string'
              ? details.completedAt
              : new Date().toISOString(),
          ...(typeof details.requestId === 'string'
            ? { vatRequestId: details.requestId }
            : {}),
          vatLookupError:
            typeof input.errorCode === 'string'
              ? input.errorCode
              : 'VAT_REGISTRY_UNAVAILABLE',
        };
      },
    },
  },
});

export function vatLookupInput(
  nip: string,
  values: Record<string, unknown>,
  preserve: readonly string[] = [],
): JsonObject {
  const record = values as CompanyVatRecord;
  const cleanPreserve = preserve.filter((field): field is MappedField =>
    MAPPED_FIELDS.includes(field as MappedField),
  );
  return {
    requestedNip: normalizeNip(nip),
    baseline: mappedValues(values),
    registryBaseline: record.vatLookupSnapshot ?? {},
    preserve: [
      ...new Set([...cleanPreserve, ...(record.vatLookupManualFields ?? [])]),
    ],
  };
}

export function companyVatMappedFields(): readonly string[] {
  return MAPPED_FIELDS;
}
