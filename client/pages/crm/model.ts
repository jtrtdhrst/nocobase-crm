import { ApiClientError, createUuid, useApiClient } from '@nocobase/app-client';
import { useCallback, useEffect, useState } from 'react';

export interface CrmCompany {
  readonly id: string;
  readonly name: string;
  readonly industry?: string | null;
  readonly website?: string | null;
  readonly phone?: string | null;
  readonly address?: string | null;
  readonly nip?: string | null;
  readonly regon?: string | null;
  readonly krs?: string | null;
  readonly legalForm?: string | null;
  readonly legalName?: string | null;
  readonly tradingName?: string | null;
  readonly businessStatus?: string | null;
  readonly businessStartDate?: string | null;
  readonly businessEndDate?: string | null;
  readonly primaryPkdCode?: string | null;
  readonly pkdCodes?: readonly string[] | null;
  readonly activityAddresses?: readonly string[] | null;
  readonly vatStatus?: string | null;
  readonly workingAddress?: string | null;
  readonly residenceAddress?: string | null;
  readonly vatLookupStatus?: string | null;
  readonly vatLookupDate?: string | null;
  readonly vatLookupCompletedAt?: string | null;
  readonly vatRequestId?: string | null;
}

export interface CrmContact {
  readonly id: string;
  readonly companyId?: string | null;
  readonly firstName: string;
  readonly lastName: string;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly title?: string | null;
}

export interface CrmOpportunity {
  readonly id: string;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly title: string;
  readonly amountCents?: number | null;
  readonly expectedCloseDate?: string | null;
  readonly currency?: string | null;
  readonly stage: string;
  readonly lifecycleVersion: number;
  readonly ownerId: string;
}

export const LEAD_INTAKE_SOURCES = [
  'manual',
  'email',
  'phone',
  'website',
  'referral',
  'other',
] as const;

export type LeadIntakeSource = (typeof LEAD_INTAKE_SOURCES)[number];

export const LEAD_PROSPECT_STATUSES = [
  'new',
  'contacted',
  'qualified',
  'converted',
  'disqualified',
] as const;

export type LeadProspectStatus = (typeof LEAD_PROSPECT_STATUSES)[number];

export interface CrmLead {
  readonly id: string;
  readonly title: string;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly labels: readonly string[] | null;
  readonly ownerId: string;
  readonly convertedOpportunityId?: string | null;
  readonly convertedAt?: string | null;
  readonly sourceMailAccountId?: string | null;
  readonly sourceMailMessageId?: string | null;
  readonly sourceMailSender?: string | null;
  readonly sourceMailReceivedAt?: string | null;
  readonly rejectedAt?: string | null;
  readonly intakeSource?: string | null;
  readonly intakeSummary?: string | null;
  readonly requestedOutcome?: string | null;
  readonly prospectStatus?: string | null;
}

export const CLIENT_PARTY_ROLES = [
  'client',
  'other_party',
  'representative',
] as const;

export type ClientPartyRole = (typeof CLIENT_PARTY_ROLES)[number];

export interface CrmClientRelationship {
  readonly id: string;
  readonly leadId?: string | null;
  readonly opportunityId?: string | null;
  readonly contactId?: string | null;
  readonly companyId?: string | null;
  readonly partyRole: string;
  readonly ownerId: string;
}

export interface CrmLeadOptions {
  readonly companies: readonly Pick<CrmCompany, 'id' | 'name'>[];
  readonly contacts: readonly Pick<
    CrmContact,
    'id' | 'companyId' | 'firstName' | 'lastName'
  >[];
}

export const CRM_TASK_ACTIVITY_TYPES = [
  'call',
  'meeting',
  'email',
  'follow_up',
  'task',
] as const;

export type CrmTaskActivityType = (typeof CRM_TASK_ACTIVITY_TYPES)[number];

export interface CrmTask {
  readonly id: string;
  readonly subject: string;
  /** A known activity type, or any legacy value the API still returns. */
  readonly activityType?: string;
  readonly description?: string | null;
  readonly dueAt?: string | null;
  readonly status: string;
  readonly statusChangedAt?: string | null;
  readonly ownerId?: string | null;
  readonly companyId?: string | null;
  readonly opportunityId?: string | null;
  readonly contactId?: string | null;
  readonly leadId?: string | null;
  readonly projectId?: string | null;
}

/** A delivery project; one per won opportunity. */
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

export const CRM_PROJECT_STATUSES = [
  'planned',
  'in_progress',
  'on_hold',
  'completed',
  'cancelled',
] as const;

export type CrmProjectStatus = (typeof CRM_PROJECT_STATUSES)[number];

/** One project with the records its page shows around it. */
export interface CrmProjectView {
  readonly project: CrmProject;
  readonly opportunity: Pick<
    CrmOpportunity,
    | 'id'
    | 'title'
    | 'stage'
    | 'amountCents'
    | 'currency'
    | 'companyId'
    | 'contactId'
    | 'ownerId'
  > | null;
  readonly company: Pick<CrmCompany, 'id' | 'name'> | null;
  readonly contact: Pick<CrmContact, 'id' | 'firstName' | 'lastName'> | null;
  readonly tasks: readonly CrmTask[];
}

export interface CrmLegalCase {
  readonly id: string;
  readonly caseNumber: string;
  readonly title: string;
  readonly status: string;
  readonly ownerId: string;
}

export interface CrmLegalDeadline {
  readonly id: string;
  readonly title: string;
  readonly type: string;
  readonly dueAt: string;
  readonly caseId: string;
  readonly source?: string | null;
  readonly calculationBasis?: string | null;
  readonly responsibleId: string;
  readonly verificationStatus: string;
  readonly fulfillmentStatus: string;
  readonly notes?: string | null;
  readonly isCritical: boolean;
  readonly confirmedById?: string | null;
  readonly confirmedAt?: string | null;
  readonly confirmationOutcome?: string | null;
  readonly confirmationNote?: string | null;
  readonly ownerId: string;
  readonly createdAt: string;
  /** Derived by the server on every read; absent on records from older responses. */
  readonly risk?: CrmLegalDeadlineRisk;
}

/** The risk conditions a deadline can carry, from most to least urgent. */
export type CrmLegalRiskFlag =
  | 'overdue'
  | 'approaching'
  | 'unfulfilled'
  | 'missingVerification'
  | 'missingResponsible';

export type CrmLegalRiskLevel = 'none' | 'attention' | 'warning' | 'critical';

export interface CrmLegalDeadlineRisk {
  readonly level: CrmLegalRiskLevel;
  readonly flags: readonly CrmLegalRiskFlag[];
  /** Whole hours until the due time; negative when overdue; null for an invalid date. */
  readonly hoursUntilDue: number | null;
}

export interface CrmLegalRiskSummary {
  readonly total: number;
  readonly atRisk: number;
  readonly critical: number;
  readonly warning: number;
  readonly attention: number;
  readonly fulfilled: number;
  readonly flags: Readonly<Record<CrmLegalRiskFlag, number>>;
  readonly byLevel: Readonly<Record<CrmLegalRiskLevel, number>>;
  readonly byFulfillmentStatus: Readonly<Record<string, number>>;
}

/** One recorded status change of a legal deadline. */
export interface CrmLegalDeadlineEvent {
  readonly id: string;
  readonly deadlineId: string;
  readonly field: string;
  readonly fromValue?: string | null;
  readonly toValue: string;
  readonly changedById: string;
  readonly changedAt: string;
}

/** One recorded second-person confirmation of a critical legal deadline. */
export interface CrmLegalConfirmationInput {
  readonly outcome: 'confirmed' | 'rejected';
  readonly note?: string;
}

export interface CrmMatter {
  readonly id: string;
  readonly matterNumber: string;
  readonly title: string;
  readonly description?: string | null;
  readonly status: string;
  readonly clientCompanyId?: string | null;
  readonly clientContactId?: string | null;
  readonly leadId?: string | null;
  readonly opportunityId?: string | null;
  readonly ownerId: string;
  readonly openedAt: string;
  readonly closedAt?: string | null;
}

export const MATTER_STATUSES = ['open', 'pending', 'closed'] as const;

export type MatterStatus = (typeof MATTER_STATUSES)[number];

export function parseDateOnly(
  value: string | null | undefined,
): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  return date.getFullYear() === year &&
    date.getMonth() === month &&
    date.getDate() === day
    ? date
    : undefined;
}

export function dateToDateOnly(date: Date | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export const CRM_TASK_STATUSES = [
  'open',
  'in_progress',
  'done',
  'cancelled',
] as const;

export type CrmRepository =
  | 'crmCompanies'
  | 'crmContacts'
  | 'crmOpportunities'
  | 'crmLeads'
  | 'crmMatters'
  | 'crmTasks'
  | 'crmLegalDeadlines'
  | 'crmClientRelationships';

export type CrmApiClient = ReturnType<typeof useApiClient>;
type ApiClient = CrmApiClient;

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
export function useCrmRows<T>(
  repository: CrmRepository,
  options?: { readonly limit?: number; readonly all?: boolean },
) {
  const api = useApiClient();
  const [rows, setRows] = useState<readonly T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCause, setErrorCause] = useState<unknown>();
  const [errorStatus, setErrorStatus] = useState<number | undefined>();
  const limit = options?.limit;
  const all = options?.all ?? false;

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const nextRows = all
        ? await listAllCrmRows<T>(api, repository, { limit })
        : unwrapRows<T>(
            await api.request<unknown>({
              path: `/${repository}/findMany`,
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(limit === undefined ? {} : { limit }),
            }),
          );
      setRows(nextRows);
      setError(null);
      setErrorCause(undefined);
      setErrorStatus(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
      // The original error keeps its status class, so a list can hand it to
      // `resolveListState` and show the shared forbidden/failed feedback.
      setErrorCause(cause);
      setErrorStatus(
        cause instanceof ApiClientError ? cause.status : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [all, api, limit, repository]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; reload toggles the loading flag.
    void reload();
  }, [reload]);

  return { api, rows, loading, error, errorCause, errorStatus, reload };
}

/** Reads every permitted row in bounded requests; repository endpoints cap a single page at 100. */
export async function listAllCrmRows<T>(
  api: ApiClient,
  repository: CrmRepository,
  options?: {
    readonly filter?: Readonly<Record<string, unknown>>;
    readonly limit?: number;
  },
): Promise<T[]> {
  const limit = Math.min(Math.max(options?.limit ?? 100, 1), 100);
  const rows: T[] = [];
  let offset = 0;
  for (;;) {
    const body = await api.request<unknown>({
      path: `/${repository}/findMany`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(options?.filter ? { filter: options.filter } : {}),
        limit,
        offset,
      }),
    });
    const page = unwrapRows<T>(body);
    rows.push(...page);
    if (page.length < limit) return rows;
    offset += page.length;
  }
}

export async function createCrmLead(
  api: ApiClient,
  values: {
    readonly title: string;
    readonly companyId?: string;
    readonly contactId?: string;
    readonly labels: readonly string[];
    readonly intakeSource?: LeadIntakeSource;
    readonly intakeSummary?: string;
    readonly requestedOutcome?: string;
  },
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<void> {
  await api.request({
    path: '/crmLeads/create',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(values),
    signal,
  });
}

export async function getCrmLeadOptions(
  api: ApiClient,
  purpose: 'viewRelated' | 'create' | 'edit',
): Promise<CrmLeadOptions> {
  const body = await api.request<unknown>({
    path: `/crmLeads/options?purpose=${purpose}`,
    method: 'GET',
  });
  const data = (body as { data?: unknown } | null)?.data as
    { companies?: unknown; contacts?: unknown } | undefined;
  return {
    companies: Array.isArray(data?.companies)
      ? (data.companies as CrmLeadOptions['companies'])
      : [],
    contacts: Array.isArray(data?.contacts)
      ? (data.contacts as CrmLeadOptions['contacts'])
      : [],
  };
}

export async function updateCrmLead(
  api: ApiClient,
  leadId: string,
  values: {
    readonly labels: readonly string[];
    readonly companyId?: string | null;
    readonly contactId?: string | null;
    readonly intakeSource?: LeadIntakeSource | null;
    readonly intakeSummary?: string | null;
    readonly requestedOutcome?: string | null;
    readonly prospectStatus?: Exclude<LeadProspectStatus, 'converted'>;
  },
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<void> {
  await api.request({
    path: `/crmLeads/${encodeURIComponent(leadId)}/update`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(values),
    signal,
  });
}

export async function getCrmLeadTasks(
  api: ApiClient,
  leadId: string,
): Promise<CrmTask[]> {
  const body = await api.request<unknown>({
    path: `/crmLeads/${encodeURIComponent(leadId)}/tasks`,
    method: 'GET',
  });
  return unwrapRows<CrmTask>(body);
}

export async function getCrmLinkableTasks(api: ApiClient): Promise<CrmTask[]> {
  const body = await api.request<unknown>({
    path: '/crmLeads/linkableTasks',
    method: 'GET',
  });
  return unwrapRows<CrmTask>(body);
}

export async function createCrmLeadTask(
  api: ApiClient,
  leadId: string,
  values: { readonly subject: string; readonly description?: string },
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<void> {
  await api.request({
    path: `/crmLeads/${encodeURIComponent(leadId)}/createTask`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(values),
    signal,
  });
}

export async function linkCrmTaskToLead(
  api: ApiClient,
  leadId: string,
  taskId: string,
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<void> {
  await api.request({
    path: `/crmLeads/${encodeURIComponent(leadId)}/linkTask`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ taskId }),
    signal,
  });
}

export async function convertCrmLead(
  api: ApiClient,
  leadId: string,
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<{ readonly leadId: string; readonly opportunityId: string }> {
  const body = await api.request<unknown>({
    path: `/crmLeads/${encodeURIComponent(leadId)}/convert`,
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    signal,
  });
  const data = (body as { data?: unknown } | null)?.data as
    { leadId?: unknown; opportunityId?: unknown } | undefined;
  if (
    typeof data?.leadId !== 'string' ||
    typeof data.opportunityId !== 'string'
  ) {
    throw new Error('The lead conversion response was incomplete.');
  }
  return { leadId: data.leadId, opportunityId: data.opportunityId };
}

export async function rejectCrmLead(
  api: ApiClient,
  leadId: string,
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<void> {
  await api.request({
    path: `/crmLeads/${encodeURIComponent(leadId)}/reject`,
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    signal,
  });
}

/** Lists all client and other-party relationships recorded for a company. */
export async function getCompanyClientRelationships(
  api: ApiClient,
  companyId: string,
  contactIds: readonly string[] = [],
): Promise<CrmClientRelationship[]> {
  const filters = await Promise.all([
    listAllCrmRows<CrmClientRelationship>(api, 'crmClientRelationships', {
      filter: { companyId },
    }),
    ...[...new Set(contactIds)].map((contactId) =>
      listAllCrmRows<CrmClientRelationship>(api, 'crmClientRelationships', {
        filter: { contactId },
      }),
    ),
  ]);
  const byId = new Map<string, CrmClientRelationship>();
  for (const relationship of filters.flat()) {
    byId.set(relationship.id, relationship);
  }
  return [...byId.values()];
}

/** Registers the client or another party for a lead or opportunity; repeats return the existing row. */
export async function createCrmClientRelationship(
  api: ApiClient,
  values: {
    readonly partyRole: ClientPartyRole;
    readonly leadId?: string;
    readonly opportunityId?: string;
    readonly contactId?: string;
    readonly companyId?: string;
  },
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<{ readonly id: string }> {
  const body = await api.request<unknown>({
    path: '/crmClientRelationships/create',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(values),
    signal,
  });
  const data = (body as { data?: unknown } | null)?.data as
    { id?: unknown } | undefined;
  if (typeof data?.id !== 'string') {
    throw new Error('The client relationship response was incomplete.');
  }
  return { id: data.id };
}

/** Lists the legal matters linked to one lead. */
export async function getLeadMatters(
  api: ApiClient,
  leadId: string,
): Promise<CrmMatter[]> {
  const body = await api.request<unknown>({
    path: `/crmLeads/${encodeURIComponent(leadId)}/matters`,
    method: 'GET',
  });
  return unwrapRows<CrmMatter>(body);
}

/** Creates a legal matter, optionally linked to a client, lead or opportunity. */
export async function createMatter(
  api: ApiClient,
  values: {
    readonly matterNumber?: string;
    readonly title: string;
    readonly description?: string;
    readonly status?: MatterStatus;
    readonly clientCompanyId?: string;
    readonly clientContactId?: string;
    readonly leadId?: string;
    readonly opportunityId?: string;
  },
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<{ readonly id: string }> {
  const body = await api.request<unknown>({
    path: '/crmMatters/create',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(values),
    signal,
  });
  const data = (body as { data?: unknown } | null)?.data as
    { id?: unknown } | undefined;
  if (typeof data?.id !== 'string') {
    throw new Error('The legal matter response was incomplete.');
  }
  return { id: data.id };
}

/** Links an existing legal matter to a lead and inherits its client when unset. */
export async function linkMatterToLead(
  api: ApiClient,
  leadId: string,
  matterId: string,
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<void> {
  await api.request({
    path: `/crmLeads/${encodeURIComponent(leadId)}/linkMatter`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ matterId }),
    signal,
  });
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

/**
 * Creates one company through its own route. The route is a standard
 * mutation, so it requires an operation key even though the form has no
 * submission wrapper of its own.
 */
export async function createCrmCompany(
  api: ApiClient,
  values: Record<string, unknown>,
): Promise<void> {
  await api.request({
    path: '/crmCompanies/create',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `${Date.now()}.${createUuid()}`,
    },
    body: JSON.stringify(values),
  });
}

/**
 * Updates one company through its own PATCH route, which validates the NIP,
 * clears lookup-derived data on a NIP change and starts the registry lookup.
 * The generic `/crmCompanies/updateOne` repository action is not registered.
 */
export async function updateCrmCompany(
  api: ApiClient,
  id: string,
  values: Record<string, unknown>,
): Promise<void> {
  await api.request({
    path: `/crmCompanies/${encodeURIComponent(id)}`,
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `${Date.now()}.${createUuid()}`,
    },
    body: JSON.stringify({ values }),
  });
}

export interface CrmLegalRegister {
  readonly deadlines: readonly CrmLegalDeadline[];
  readonly cases: readonly CrmLegalCase[];
  readonly risk?: CrmLegalRiskSummary;
}

/** Reads the deadline register, the cases it may be filed under and its risk counts. */
export async function getCrmLegalRegister(
  api: ApiClient,
): Promise<CrmLegalRegister> {
  const body = await api.request<unknown>({
    path: '/crmLegalDeadlines/list',
    method: 'GET',
  });
  const data = (
    body as {
      data?: {
        deadlines?: unknown;
        cases?: unknown;
        risk?: unknown;
      };
    } | null
  )?.data;
  return {
    deadlines: Array.isArray(data?.deadlines)
      ? (data.deadlines as CrmLegalDeadline[])
      : [],
    cases: Array.isArray(data?.cases) ? (data.cases as CrmLegalCase[]) : [],
    ...(data?.risk && typeof data.risk === 'object'
      ? { risk: data.risk as CrmLegalRiskSummary }
      : {}),
  };
}

/** Reads the recorded status changes of one legal deadline. */
export async function getCrmLegalDeadlineHistory(
  api: ApiClient,
  id: string,
): Promise<CrmLegalDeadlineEvent[]> {
  const body = await api.request<unknown>({
    path: `/crmLegalDeadlines/${encodeURIComponent(id)}/history`,
    method: 'GET',
  });
  const data = (body as { data?: { events?: unknown } } | null)?.data;
  return Array.isArray(data?.events)
    ? (data.events as CrmLegalDeadlineEvent[])
    : [];
}

/** Updates one legal deadline through the register's own endpoint. */
export async function updateCrmLegalDeadline(
  api: ApiClient,
  id: string,
  values: Record<string, unknown>,
): Promise<void> {
  await api.request({
    path: `/crmLegalDeadlines/${encodeURIComponent(id)}/update`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  });
}

/** Deletes one legal deadline through the register's own endpoint. */
export async function deleteCrmLegalDeadline(
  api: ApiClient,
  id: string,
): Promise<void> {
  await api.request({
    path: `/crmLegalDeadlines/${encodeURIComponent(id)}/delete`,
    method: 'POST',
  });
}

/**
 * Records the signed-in person's second-person confirmation of a critical
 * legal deadline; the server refuses it for the responsible person.
 */
export async function confirmCrmLegalDeadline(
  api: ApiClient,
  id: string,
  values: CrmLegalConfirmationInput,
): Promise<void> {
  await api.request({
    path: `/crmLegalDeadlines/${encodeURIComponent(id)}/confirm`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
}

/** Creates a legal case through the application's own endpoint and returns its id. */
export async function createCrmLegalCase(
  api: ApiClient,
  values: { readonly caseNumber: string; readonly title: string },
): Promise<string> {
  const body = await api.request<unknown>({
    path: '/crmLegalCases/create',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
  const data = (
    body as { data?: { record?: { id?: unknown }; id?: unknown } } | null
  )?.data;
  const id = data?.record?.id ?? data?.id;
  if (typeof id !== 'string') {
    throw new Error('The legal case response was incomplete.');
  }
  return id;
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

/** Deletes an opportunity through its dedicated, policy-checked CRM endpoint. */
export async function deleteCrmOpportunity(
  api: ApiClient,
  id: string,
): Promise<void> {
  await api.request({
    path: `/crmOpportunities/${encodeURIComponent(id)}/delete`,
    method: 'POST',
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

/** Active opportunity stages only. Won and Lost are outcomes, never columns. */
export const OPPORTUNITY_STAGES = [
  'new',
  'qualified',
  'proposal',
  'negotiation',
] as const;

export const OPPORTUNITY_OUTCOMES = ['won', 'lost'] as const;

export type OpportunityStage =
  (typeof OPPORTUNITY_STAGES)[number] | (typeof OPPORTUNITY_OUTCOMES)[number];

const PIPELINE_STAGES: readonly OpportunityStage[] = OPPORTUNITY_STAGES;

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
    !OPPORTUNITY_STAGES.includes(from as (typeof OPPORTUNITY_STAGES)[number])
  ) {
    return null;
  }
  if (to === 'lost') {
    return ['lose'];
  }
  if (to === 'won') {
    return from === 'negotiation' ? ['win'] : null;
  }
  if (!OPPORTUNITY_STAGES.includes(to as (typeof OPPORTUNITY_STAGES)[number])) {
    return null;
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

/** The project list with the names its rows show. */
export interface CrmProjectList {
  readonly projects: readonly CrmProject[];
  readonly opportunities: readonly Pick<CrmOpportunity, 'id' | 'title'>[];
  readonly companies: readonly Pick<CrmCompany, 'id' | 'name'>[];
}

/** Updates one project through its own route. */
export async function updateCrmProject(
  api: ApiClient,
  id: string,
  values: {
    readonly title?: string;
    readonly description?: string | null;
    readonly status?: string;
  },
): Promise<void> {
  await api.request({
    path: `/crmProjects/${encodeURIComponent(id)}/update`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `${Date.now()}.${createUuid()}`,
    },
    body: JSON.stringify({ values }),
  });
}

/**
 * Opens the delivery project of a won opportunity. The server refuses an
 * opportunity that is not won and returns the project that already exists for
 * a repeat, so the button never creates a second one.
 */
export async function createProjectFromOpportunity(
  api: ApiClient,
  opportunityId: string,
  idempotencyKey: string,
  signal: AbortSignal,
): Promise<{ readonly projectId: string; readonly created: boolean }> {
  const body = await api.request<unknown>({
    path: `/crmOpportunities/${encodeURIComponent(opportunityId)}/create-project`,
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    signal,
  });
  const data = (body as { data?: unknown } | null)?.data as
    { projectId?: unknown; created?: unknown } | undefined;
  if (typeof data?.projectId !== 'string') {
    throw new Error('The project response was incomplete.');
  }
  return { projectId: data.projectId, created: data.created === true };
}

/** The project already opened for an opportunity, if any. */
export async function getOpportunityProject(
  api: ApiClient,
  opportunityId: string,
): Promise<CrmProject | null> {
  const body = await api.request<unknown>({
    path: `/crmOpportunities/${encodeURIComponent(opportunityId)}/project`,
    method: 'GET',
  });
  const data = (body as { data?: { project?: unknown } } | null)?.data;
  return data?.project && typeof data.project === 'object'
    ? (data.project as CrmProject)
    : null;
}
