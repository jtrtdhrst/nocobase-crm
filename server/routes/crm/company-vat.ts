import type { AuthorizationEnv } from '@nocobase/app-plugin-authorization';
import type { AuthEnv } from '@nocobase/app-plugin-authentication';
import type { Application } from '@nocobase/app-server/application';
import {
  ApiError,
  apiErrorResponses,
  apiValidator,
  dataResponse,
  describeRoute,
  executeIdempotentMutation,
} from '@nocobase/app-server/router';
import type { DatabaseConnection } from '@nocobase/db';
import type { LifecycleRuntime } from '@nocobase/lifecycle';
import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  COMPANY_VAT_LIFECYCLE,
  companyVatMappedFields,
  vatLookupInput,
} from '../../lifecycles/company-vat.js';
import {
  isValidPolishNip,
  normalizeNip,
  VatRegistryError,
  vatRegistryToken,
  type VatRegistryLookup,
} from '../../providers/vat-registry.js';
import {
  allowServerGeneratedCreateFields,
  denied,
  requirePolicies,
  signedInId,
} from './shared.js';

const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().regex(/^\d{13}\.[0-9a-f-]{36}$/i),
});

const companyCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(255),
  industry: z.string().max(128).optional(),
  website: z.string().max(255).optional(),
  phone: z.string().max(64).optional(),
  email: z.string().email().max(255).optional(),
  address: z.string().max(500).optional(),
  nip: z.string().trim().max(32).optional(),
  regon: z.string().max(20).optional(),
  krs: z.string().max(20).optional(),
  vatStatus: z.string().max(32).optional(),
  workingAddress: z.string().max(500).optional(),
  residenceAddress: z.string().max(500).optional(),
}).superRefine((input, context) => {
  if (input.nip && !isValidPolishNip(input.nip)) {
    context.addIssue({
      code: 'custom',
      message: 'Enter a valid Polish NIP.',
      path: ['nip'],
    });
  }
});
const companyUpdateSchema = z.strictObject({
  values: z.strictObject({
    name: z.string().trim().min(1).max(255).optional(),
    industry: z.string().max(128).optional(),
    website: z.string().max(255).optional(),
    phone: z.string().max(64).optional(),
    email: z.string().email().max(255).optional(),
    address: z.string().max(500).optional(),
    nip: z.string().trim().max(32).nullable().optional(),
    regon: z.string().max(20).nullable().optional(),
    krs: z.string().max(20).nullable().optional(),
    vatStatus: z.string().max(32).nullable().optional(),
    workingAddress: z.string().max(500).nullable().optional(),
    residenceAddress: z.string().max(500).nullable().optional(),
  }).refine((values) => Object.keys(values).length > 0),
}).superRefine((input, context) => {
  if (input.values.nip && !isValidPolishNip(input.values.nip)) {
    context.addIssue({
      code: 'custom',
      message: 'Enter a valid Polish NIP.',
      path: ['values', 'nip'],
    });
  }
});
const companyLookupSchema = z
  .strictObject({
    nip: z.string().trim().min(1).max(32),
    id: z.string().min(1).max(64).optional(),
  })
  .refine((input) => isValidPolishNip(input.nip), {
    message: 'Enter a valid Polish NIP.',
    path: ['nip'],
  });
const companyIdSchema = z.object({ id: z.string().min(1).max(64) });

function allowServerInternalReadFields(
  policy: unknown,
  fields: readonly string[],
): unknown {
  const value = policy as {
    read?: true | { fields?: readonly string[]; scope?: unknown };
  };
  if (!value.read) {
    throw new Error('The CRM company read policy is missing its scope.');
  }
  if (value.read === true) return policy;
  return {
    ...value,
    read: {
      ...value.read,
      fields: [...new Set([...(value.read.fields ?? []), ...fields])],
    },
  };
}

const INTERNAL_COMPANY_CREATE_FIELDS = [
  'id',
  'ownerId',
  'vatLifecycleDefinition',
  'vatLookupStatus',
  'vatLookupStatusChangedAt',
  'vatLifecycleVersion',
  'vatLookupGeneration',
  'vatLookupSnapshot',
  'vatLookupManualFields',
] as const;
const PRIVATE_COMPANY_FIELDS = [
  'vatLookupSnapshot',
  'vatLookupManualFields',
] as const;

function normalizedCompanyValues<T extends Record<string, unknown>>(
  values: T,
): T {
  if (!Object.hasOwn(values, 'nip')) return values;
  const nip = typeof values.nip === 'string' ? normalizeNip(values.nip) : '';
  return {
    ...values,
    nip: nip || null,
  };
}

function companyManualFields(
  current: Record<string, unknown>,
  values: Record<string, unknown>,
  existing: readonly string[] | null | undefined,
): string[] {
  const fields = new Set(
    (existing ?? []).filter((field) =>
      companyVatMappedFields().includes(field),
    ),
  );
  for (const field of companyVatMappedFields()) {
    if (
      Object.hasOwn(values, field) &&
      String((current[field] as string) ?? '') !== String((values[field] as string) ?? '')
    ) {
      fields.add(field);
    }
  }
  return [...fields];
}

function vatRegistryApiError(error: unknown): unknown {
  if (!(error instanceof VatRegistryError)) return error;
  const status =
    error.code === 'INVALID_NIP' ||
    error.code.endsWith('_HTTP_400')
      ? 'INVALID_ARGUMENT'
      : error.code.endsWith('_HTTP_429')
        ? 'RESOURCE_EXHAUSTED'
        : error.code === 'VAT_REGISTRY_TIMEOUT' ||
            error.code.endsWith('_HTTP_408')
          ? 'DEADLINE_EXCEEDED'
          : 'UNAVAILABLE';
  return new ApiError({
    status,
    reason: error.code,
    domain: 'crm',
    message: error.message,
  });
}

function companyLookupData(result: VatRegistryLookup): Record<string, unknown> {
  const subject = result.subject;
  return {
    kind: result.kind,
    nip: result.nip,
    date: result.date,
    completedAt: result.completedAt,
    requestId: result.requestId,
    subject: subject
      ? {
          name: subject.name,
          regon: subject.regon ?? null,
          krs: subject.krs ?? null,
          vatStatus: subject.statusVat ?? null,
          workingAddress: subject.workingAddress ?? null,
          residenceAddress: subject.residenceAddress ?? null,
        }
      : null,
  };
}

export function registerCompanyVatRoutes(
  router: Hono<AuthEnv & AuthorizationEnv>,
  dependencies: {
    app: Application;
    connection: DatabaseConnection;
    runtime: LifecycleRuntime;
  },
): void {
  const { app, connection, runtime } = dependencies;
  const vatRegistry = app.container.resolve(vatRegistryToken);

  router.post(
    '/crmCompanies/lookupVat',
    describeRoute({
      tags: ['CRM'],
      summary: 'Preview Polish VAT registry details for a company NIP',
      operationId: 'crmLookupCompanyVat',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      responses: {
        200: dataResponse(z.unknown()),
        ...apiErrorResponses,
      },
    }),
    apiValidator('json', companyLookupSchema),
    async (c) => {
      const { id, nip } = c.req.valid('json');
      if (id) {
        const { decision, policies } = await requirePolicies(
          c.get('authz'),
          'crm.companies',
          'edit',
          ['crmCompanies'],
        );
        const company = await connection
          .repository('crmCompanies')
          .withPolicy(policies.crmCompanies)
          .findOne({
            filter: { id },
            select: (select) => select.fields('id'),
          });
        if (!company) throw denied(decision);
      } else {
        await requirePolicies(
          c.get('authz'),
          'crm.companies',
          'create',
          ['crmCompanies'],
        );
      }
      try {
        return c.json({
          data: companyLookupData(
            await vatRegistry.lookup(normalizeNip(nip)),
          ),
        });
      } catch (error) {
        throw vatRegistryApiError(error);
      }
    },
  );

  router.post(
    '/crmCompanies/create',
    describeRoute({
      tags: ['CRM'],
      summary: 'Create a CRM company and start its VAT lookup lifecycle',
      operationId: 'crmCreateCompany',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: { type: 'string', pattern: '^\\d{13}\\.[\\da-f-]{36}$' },
        },
      ],
      responses: {
        200: dataResponse(z.unknown()),
        ...apiErrorResponses,
      },
    }),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', companyCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const key = c.req.valid('header')['idempotency-key'];
      const input = c.req.valid('json');
      const values = normalizedCompanyValues(input);
      const manualFields = companyVatMappedFields().filter((field) =>
        Object.hasOwn(values, field),
      );
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: 'crm.companies.create',
        input: values,
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.companies', 'create', [
            'crmCompanies',
          ]);
        },
        authorizeReplay: async (result) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'view',
            ['crmCompanies'],
          );
          const visible = await connection
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id: result.id },
              select: (select) => select.fields('id'),
            });
          if (!visible) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'create',
            ['crmCompanies'],
          );
          const id = randomUUID();
          const createValues = {
            ...values,
            ...(values.nip ? { nip: normalizeNip(String(values.nip)) } : {}),
            id,
            ownerId: actor.id,
            vatLookupManualFields: manualFields,
          };
          const repository = tx
            .repository('crmCompanies')
            .withPolicy(
              allowServerGeneratedCreateFields(
                policies.crmCompanies,
                INTERNAL_COMPANY_CREATE_FIELDS,
              ) as never,
            );
          const validation = await repository.validateMutation({
            operation: 'createOne',
            values: createValues as never,
          });
          if (!validation.valid) throw denied(decision);

          const created = await runtime.create(
            COMPANY_VAT_LIFECYCLE,
            createValues,
            { actor, transaction: tx },
          );
          if (values.nip) {
            await runtime.fire(
              COMPANY_VAT_LIFECYCLE,
              String(created.record.id),
              'requestLookup',
              {
                actor,
                manual: false,
                input: vatLookupInput(
                  String(values.nip),
                  createValues,
                  manualFields,
                ),
                requestId: crypto.randomUUID(),
                transaction: tx,
              },
            );
          }
          return { id };
        },
      });
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.companies',
        'view',
        ['crmCompanies'],
      );
      const record = await connection
        .repository('crmCompanies')
        .withPolicy(policies.crmCompanies)
        .findOne({ filter: { id: run.data.id } });
      if (!record) throw denied(decision);
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: record });
    },
  );

  router.patch(
    '/crmCompanies/:id',
    describeRoute({
      tags: ['CRM'],
      summary: 'Update a CRM company and refresh VAT data after a NIP change',
      operationId: 'crmUpdateCompany',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: { type: 'string', pattern: '^\\d{13}\\.[\\da-f-]{36}$' },
        },
      ],
      responses: {
        200: dataResponse(z.unknown()),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', companyIdSchema),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', companyUpdateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const key = c.req.valid('header')['idempotency-key'];
      const values = normalizedCompanyValues(c.req.valid('json').values);
      const nipSupplied = Object.hasOwn(values, 'nip');
      const nextNip = nipSupplied ? String(values.nip ?? '') : undefined;
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: `crm.companies.update:${id}`,
        input: { id, values },
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.companies', 'edit', [
            'crmCompanies',
          ]);
        },
        authorizeReplay: async (result) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'view',
            ['crmCompanies'],
          );
          const visible = await connection
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id: result.id },
              select: (select) => select.fields('id'),
            });
          if (!visible) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'edit',
            ['crmCompanies'],
          );
          const repository = tx
            .repository('crmCompanies')
            .withPolicy(
              allowServerInternalReadFields(
                policies.crmCompanies,
                PRIVATE_COMPANY_FIELDS,
              ) as never,
            );
          const current = await repository.findOne({
            filter: { id },
            select: (select) =>
              select.fields(
                'id',
                'nip',
                ...companyVatMappedFields(),
                ...PRIVATE_COMPANY_FIELDS,
              ),
          });
          if (!current) throw denied(decision);

          const previousNip = normalizeNip(String((current.nip as string) ?? ''));
          const normalizedNextNip =
            nextNip === undefined ? previousNip : normalizeNip(nextNip);
          const updateValues = {
            ...values,
            ...(nipSupplied ? { nip: normalizedNextNip || null } : {}),
          };
          const manualFields = companyManualFields(
            current,
            updateValues,
            (current as Record<string, unknown>)
              .vatLookupManualFields as string[] | undefined,
          );
          await repository.updateOne({
            filter: { id },
            values: {
              ...updateValues,
              vatLookupManualFields: manualFields,
            } as never,
          });

          if (previousNip !== normalizedNextNip) {
            if (normalizedNextNip) {
              const nextRecord = {
                ...(current as Record<string, unknown>),
                ...updateValues,
                vatLookupManualFields: manualFields,
              };
              await runtime.fire(
                COMPANY_VAT_LIFECYCLE,
                id,
                'requestLookup',
                {
                  actor,
                  manual: false,
                  input: vatLookupInput(
                    normalizedNextNip,
                    nextRecord,
                    manualFields,
                  ),
                  requestId: crypto.randomUUID(),
                  transaction: tx,
                },
              );
            } else {
              await runtime.fire(COMPANY_VAT_LIFECYCLE, id, 'clearNip', {
                actor,
                manual: false,
                input: {},
                requestId: crypto.randomUUID(),
                transaction: tx,
              });
            }
          }
          return { id };
        },
      });
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.companies',
        'view',
        ['crmCompanies'],
      );
      const record = await connection
        .repository('crmCompanies')
        .withPolicy(policies.crmCompanies)
        .findOne({ filter: { id: run.data.id } });
      if (!record) throw denied(decision);
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: record });
    },
  );

  router.post(
    '/crmCompanies/:id/refreshVat',
    describeRoute({
      tags: ['CRM'],
      summary: 'Request a native VAT registry refresh for a CRM company',
      operationId: 'crmRefreshCompanyVat',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: { type: 'string', pattern: '^\\d{13}\\.[\\da-f-]{36}$' },
        },
      ],
      responses: {
        200: dataResponse(z.object({ id: z.string(), state: z.string() })),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', companyIdSchema),
    apiValidator('header', idempotencyHeaderSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const key = c.req.valid('header')['idempotency-key'];
      const run = await executeIdempotentMutation<{
        id: string;
        state: string;
      }>({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: `crm.companies.refreshVat:${id}`,
        input: { id },
        authorize: async () => {
          await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'refreshVat',
            ['crmCompanies'],
          );
        },
        authorizeReplay: async () => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'refreshVat',
            ['crmCompanies'],
          );
          const visible = await connection
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id },
              select: (select) => select.fields('id'),
            });
          if (!visible) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'refreshVat',
            ['crmCompanies'],
          );
          const company = await tx
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id },
              select: (select) =>
                select.fields(
                  'id',
                  'nip',
                  ...companyVatMappedFields(),
                  ...PRIVATE_COMPANY_FIELDS,
                ),
            });
          if (!company) throw denied(decision);
          const nip = normalizeNip(String((company.nip as string) ?? ''));
          if (!isValidPolishNip(nip)) {
            throw new ApiError({
              status: 'FAILED_PRECONDITION',
              reason: 'COMPANY_NIP_REQUIRED',
              domain: 'crm',
              message: 'A valid NIP is required before refreshing VAT data.',
            });
          }
          await runtime.fire(COMPANY_VAT_LIFECYCLE, id, 'requestLookup', {
            actor,
            manual: false,
            input: vatLookupInput(
              nip,
              company,
              (company as Record<string, unknown>)
                .vatLookupManualFields as string[] | undefined,
            ),
            requestId: crypto.randomUUID(),
            transaction: tx,
          });
          return { id, state: 'pending' };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );
}
