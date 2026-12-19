import { createUuid } from '@nocobase/app-client';
import type { CrmApiClient } from './model.js';

/** A won opportunity of one company, with the project it already produced. */
export interface CompanyWonOpportunity {
  readonly id: string;
  readonly title: string;
  readonly amountCents?: number | null;
  readonly currency?: string | null;
  readonly statusChangedAt?: string | null;
  readonly projectId?: string | null;
  readonly projectStatus?: string | null;
}

export interface CrmProject {
  readonly id: string;
  readonly title: string;
  readonly description?: string | null;
  readonly sourceOpportunityId: string;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly ownerId: string;
  readonly status: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const PROJECT_STATUSES = [
  'planned',
  'in_progress',
  'on_hold',
  'completed',
  'cancelled',
] as const;

function unwrap<T>(body: unknown): T {
  return (body as { data?: T } | null)?.data as T;
}

/** Won opportunities of a company that the signed-in person may see. */
export async function getCompanyWonOpportunities(
  api: CrmApiClient,
  companyId: string,
): Promise<readonly CompanyWonOpportunity[]> {
  const body = await api.request<unknown>({
    path: `/crmCompanies/${encodeURIComponent(companyId)}/wonOpportunities`,
    method: 'GET',
  });
  const data = unwrap<unknown>(body);
  return Array.isArray(data) ? (data as CompanyWonOpportunity[]) : [];
}

/**
 * Creates the project of one won opportunity, or returns the existing one.
 * The server re-checks the won stage; the browser never decides it.
 */
export async function createProjectFromOpportunity(
  api: CrmApiClient,
  opportunityId: string,
): Promise<{ id: string; created: boolean }> {
  const body = await api.request<unknown>({
    path: `/crmOpportunities/${encodeURIComponent(opportunityId)}/project`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `${Date.now()}.${createUuid()}`,
    },
    body: JSON.stringify({}),
  });
  const data = unwrap<{ id?: unknown; created?: unknown }>(body);
  if (typeof data?.id !== 'string') {
    throw new Error('The project response was incomplete.');
  }
  return { id: data.id, created: Boolean(data.created) };
}

export async function getCrmProject(
  api: CrmApiClient,
  projectId: string,
): Promise<CrmProject> {
  const body = await api.request<unknown>({
    path: `/crmProjects/${encodeURIComponent(projectId)}`,
    method: 'GET',
  });
  const data = unwrap<CrmProject>(body);
  if (!data?.id) throw new Error('The project response was incomplete.');
  return data;
}
