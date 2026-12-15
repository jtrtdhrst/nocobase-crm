import { createUuid, useApiClient } from '@nocobase/app-client';
import { useCallback, useEffect, useState } from 'react';

export interface CrmCompany {
  readonly id: string;
  readonly name: string;
  readonly industry?: string | null;
  readonly website?: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly address?: string | null;
}

export interface CrmContact {
  readonly id: string;
  readonly companyId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly title?: string | null;
}

export interface CrmOpportunity {
  readonly id: string;
  readonly companyId: string;
  readonly contactId?: string | null;
  readonly title: string;
  readonly amountCents?: number | null;
  readonly expectedCloseDate?: string | null;
  readonly currency?: string | null;
  readonly stage: string;
  readonly lifecycleVersion: number;
  readonly ownerId: string;
}

export interface CrmTask {
  readonly id: string;
  readonly subject: string;
  readonly description?: string | null;
  readonly dueAt?: string | null;
  readonly status: string;
  readonly statusChangedAt?: string | null;
  readonly ownerId?: string | null;
  readonly companyId?: string | null;
  readonly opportunityId?: string | null;
  readonly contactId?: string | null;
}

export type CrmRepository =
  'crmCompanies' | 'crmContacts' | 'crmOpportunities' | 'crmTasks';

type ApiClient = ReturnType<typeof useApiClient>;

function unwrapRows<T>(body: unknown): T[] {
  if (Array.isArray(body)) {
    return body as T[];
  }
  const data = (body as { data?: unknown } | null)?.data;
  if (Array.isArray(data)) {
    return data as T[];
  }
  const nested = (data as { data?: unknown } | null)?.data;
  return Array.isArray(nested) ? (nested as T[]) : [];
}

/** Reads one CRM repository through its server-side Repository endpoint (`POST /{repository}/findMany`). */
export function useCrmRows<T>(repository: CrmRepository) {
  const api = useApiClient();
  const [rows, setRows] = useState<readonly T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const body = await api.request<unknown>({
        path: `/${repository}/findMany`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      setRows(unwrapRows<T>(body));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [api, repository]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; reload toggles the loading flag.
    void reload();
  }, [reload]);

  return { api, rows, loading, error, reload };
}

/** Creates one record through the application's own create endpoint. Empty optional fields are omitted. */
export async function createCrmRecord(
  api: ApiClient,
  repository: CrmRepository,
  values: Record<string, unknown>,
): Promise<void> {
  const data = Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== '' && value !== undefined,
    ),
  );
  await api.request({
    path: `/${repository}/create`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

/**
 * Updates one record through the generated repository endpoint. Standard writes require an
 * operation key (`<millisecond timestamp>.<UUID>`) per the submission protection rules.
 */
export async function updateCrmRecord(
  api: ApiClient,
  repository: CrmRepository,
  id: string,
  values: Record<string, unknown>,
): Promise<void> {
  const data = Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== '' && value !== undefined,
    ),
  );
  await api.request({
    path: `/${repository}/updateOne`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `${Date.now()}.${createUuid()}`,
    },
    body: JSON.stringify({ filter: { id }, values: data }),
  });
}

function versionFromFireBody(body: unknown): number | undefined {
  // The fire route answers with the lifecycle view: the new version travels as
  // `version` next to `state` and the record, not as a flat `lifecycleVersion`.
  const data = (body as { data?: unknown } | null)?.data as
    | {
        lifecycleVersion?: unknown;
        version?: unknown;
        record?: { lifecycleVersion?: unknown; version?: unknown };
      }
    | undefined;
  const direct = (body as { lifecycleVersion?: unknown } | null)
    ?.lifecycleVersion;
  const version =
    data?.version ??
    data?.record?.lifecycleVersion ??
    data?.record?.version ??
    data?.lifecycleVersion ??
    direct;
  return typeof version === 'number' ? version : undefined;
}

/** Fires one manual lifecycle transition, pinned to the version the page last read. Returns the new version when the server sends it back. */
export async function fireOpportunity(
  api: ApiClient,
  opportunity: CrmOpportunity,
  transition: string,
): Promise<number | undefined> {
  const body = await api.request<unknown>({
    path: `/crmOpportunities/${opportunity.id}/fire`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transition,
      expectVersion: opportunity.lifecycleVersion,
    }),
  });
  return versionFromFireBody(body);
}

/** The one manual transition that moves each non-final pipeline stage forward. */
export const NEXT_TRANSITION: Readonly<Record<string, string>> = {
  new: 'qualify',
  qualified: 'propose',
  proposal: 'negotiate',
  negotiation: 'win',
};

export const FINAL_STAGES: ReadonlySet<string> = new Set(['won', 'lost']);

/** All opportunity stages in pipeline order, for the kanban columns. */
export const OPPORTUNITY_STAGES = [
  'new',
  'qualified',
  'proposal',
  'negotiation',
  'won',
  'lost',
] as const;

export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];

const PIPELINE_STAGES: readonly OpportunityStage[] = [
  'new',
  'qualified',
  'proposal',
  'negotiation',
  'won',
];

/** The transition that leaves each pipeline stage toward the next one. */
const STAGE_TRANSITION: Readonly<Record<string, string>> = {
  new: 'qualify',
  qualified: 'propose',
  proposal: 'negotiate',
  negotiation: 'win',
};

/**
 * The lifecycle transitions a kanban drop needs, or `null` when the lifecycle
 * has no such move (backward, or out of a final stage). Dropping on `lost`
 * fires `lose`; dropping further forward fires each step in between.
 */
export function transitionsForStageMove(
  from: string,
  to: string,
): string[] | null {
  if (from === to) {
    return [];
  }
  if (
    FINAL_STAGES.has(from) ||
    !OPPORTUNITY_STAGES.includes(from as OpportunityStage)
  ) {
    return null;
  }
  if (!OPPORTUNITY_STAGES.includes(to as OpportunityStage)) {
    return null;
  }
  if (to === 'lost') {
    return ['lose'];
  }
  const fromIndex = PIPELINE_STAGES.indexOf(from as OpportunityStage);
  const toIndex = PIPELINE_STAGES.indexOf(to as OpportunityStage);
  if (fromIndex < 0 || toIndex <= fromIndex) {
    return null;
  }
  const transitions: string[] = [];
  for (let index = fromIndex; index < toIndex; index += 1) {
    transitions.push(STAGE_TRANSITION[PIPELINE_STAGES[index]]);
  }
  return transitions;
}

/** Moves an opportunity to `targetStage` by firing its lifecycle transitions in order. */
export async function moveOpportunityToStage(
  api: ApiClient,
  opportunity: CrmOpportunity,
  targetStage: string,
): Promise<void> {
  const transitions = transitionsForStageMove(opportunity.stage, targetStage);
  if (transitions === null) {
    throw new Error(
      `Cannot move an opportunity from ${opportunity.stage} to ${targetStage}.`,
    );
  }
  let current = opportunity;
  for (const transition of transitions) {
    const version = await fireOpportunity(api, current, transition);
    current = {
      ...current,
      lifecycleVersion: version ?? current.lifecycleVersion,
    };
  }
}
