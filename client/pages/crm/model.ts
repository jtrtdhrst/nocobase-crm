import { useApiClient } from '@nocobase/app-client';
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
  readonly currency?: string | null;
  readonly stage: string;
  readonly lifecycleVersion: number;
}

export interface CrmTask {
  readonly id: string;
  readonly subject: string;
  readonly description?: string | null;
  readonly dueAt?: string | null;
  readonly status: string;
  readonly companyId?: string | null;
  readonly opportunityId?: string | null;
  readonly contactId?: string | null;
}

export type CrmRepository =
  | 'crmCompanies'
  | 'crmContacts'
  | 'crmOpportunities'
  | 'crmTasks';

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
    Object.entries(values).filter(([, value]) => value !== '' && value !== undefined),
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
    Object.entries(values).filter(([, value]) => value !== '' && value !== undefined),
  );
  await api.request({
    path: `/${repository}/updateOne`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `${Date.now()}.${crypto.randomUUID()}`,
    },
    body: JSON.stringify({ filter: { id }, values: data }),
  });
}

/** Fires one manual lifecycle transition on an opportunity, pinned to the version the page last read. */
export async function fireOpportunity(
  api: ApiClient,
  opportunity: CrmOpportunity,
  transition: string,
): Promise<void> {
  await api.request({
    path: `/crmOpportunities/${opportunity.id}/fire`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transition, expectVersion: opportunity.lifecycleVersion }),
  });
}

/** The one manual transition that moves each non-final pipeline stage forward. */
export const NEXT_TRANSITION: Readonly<Record<string, string>> = {
  new: 'qualify',
  qualified: 'propose',
  proposal: 'negotiate',
  negotiation: 'win',
};

export const FINAL_STAGES: ReadonlySet<string> = new Set(['won', 'lost']);
