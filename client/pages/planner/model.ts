import {
  ApiClientError,
  createUuid,
  type useApiClient,
} from '@nocobase/app-client';

export const TASK_PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const PRIORITY_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  urgent: 'warning',
  high: 'warning',
  normal: 'info',
  low: 'neutral',
};

export interface PlannerTask {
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
  readonly leadId?: string | null;
  readonly priority: string;
  readonly timeEstimateMinutes?: number | null;
  readonly assigneeId?: string | null;
}

export interface PlannerBlock {
  readonly id: string;
  readonly taskId: string;
  readonly userId: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly timezone: string;
  readonly version: number;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface PlannerBoard {
  readonly tasks: readonly PlannerTask[];
  readonly blocks: readonly PlannerBlock[];
  readonly serverTime: string;
}

export interface PlannerBlockResult {
  readonly block: PlannerBlock;
  readonly overlaps: readonly PlannerBlock[];
}

export interface PlannerTaskInput {
  readonly subject: string;
  readonly description?: string;
  readonly dueAt?: string;
  readonly priority?: TaskPriority;
  readonly timeEstimateMinutes?: number;
  readonly assigneeId?: string;
  readonly companyId?: string;
  readonly opportunityId?: string;
  readonly contactId?: string;
  readonly block?: {
    readonly startAt: string;
    readonly endAt: string;
    readonly timezone: string;
  };
}

export type PlannerApiClient = ReturnType<typeof useApiClient>;

const operationKey = (): string => `${Date.now()}.${createUuid()}`;

async function request<T>(
  api: PlannerApiClient,
  options: {
    readonly path: string;
    readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    readonly body?: unknown;
    readonly idempotent?: boolean;
  },
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  // A JSON body without its content type is not parsed by the server, which
  // then reports every required field as missing.
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotent) headers['Idempotency-Key'] = operationKey();
  const response = await api.request<{ data: T }>({
    path: options.path,
    method: options.method,
    headers,
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
  return response.data;
}

export interface PlannerOptions {
  readonly companies: readonly { id: string; name: string }[];
  readonly opportunities: readonly { id: string; name: string }[];
  readonly contacts: readonly { id: string; name: string }[];
}

export function getPlannerOptions(
  api: PlannerApiClient,
): Promise<PlannerOptions> {
  return request<PlannerOptions>(api, {
    path: '/planner/options',
    method: 'GET',
  });
}

export function getPlannerBoard(
  api: PlannerApiClient,
  from: string,
  to: string,
): Promise<PlannerBoard> {
  const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  return request<PlannerBoard>(api, {
    path: `/planner/board?${query}`,
    method: 'GET',
  });
}

export function createPlannerTask(
  api: PlannerApiClient,
  input: PlannerTaskInput,
): Promise<{ task: PlannerTask; block: PlannerBlock | null }> {
  return request(api, {
    path: '/planner/tasks',
    method: 'POST',
    body: input,
    idempotent: true,
  });
}

export function schedulePlannerTask(
  api: PlannerApiClient,
  input: {
    readonly taskId: string;
    readonly startAt: string;
    readonly endAt: string;
    readonly timezone: string;
  },
): Promise<PlannerBlockResult> {
  return request(api, {
    path: '/planner/scheduleBlocks',
    method: 'POST',
    body: input,
    idempotent: true,
  });
}

export function movePlannerBlock(
  api: PlannerApiClient,
  id: string,
  values: {
    readonly startAt?: string;
    readonly endAt?: string;
    readonly timezone?: string;
    readonly version: number;
  },
): Promise<PlannerBlockResult> {
  return request(api, {
    path: `/planner/scheduleBlocks/${encodeURIComponent(id)}`,
    method: 'PATCH',
    body: values,
  });
}

export function deletePlannerBlock(
  api: PlannerApiClient,
  id: string,
): Promise<{ id: string }> {
  return request(api, {
    path: `/planner/scheduleBlocks/${encodeURIComponent(id)}`,
    method: 'DELETE',
  });
}

export function isVersionConflict(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.reason === 'CRM_SCHEDULE_VERSION_CONFLICT' || error.status === 409)
  );
}

export function isPermissionError(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.status === 401 || error.status === 403)
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    const payload = error.payload as
      | {
          error?: {
            message?: string;
            fieldViolations?: Array<{ description?: string }>;
          };
        }
      | undefined;
    return (
      payload?.error?.fieldViolations?.[0]?.description ??
      payload?.error?.message ??
      error.message
    );
  }
  return error instanceof Error ? error.message : '';
}
