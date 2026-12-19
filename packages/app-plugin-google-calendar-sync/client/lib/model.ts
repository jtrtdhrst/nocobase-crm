/** Client-side shapes of the Google Calendar API views. */
import { createUuid, type ApiClient } from '@nocobase/app-client';

export type RequestApi = Pick<ApiClient, 'request'>;

export interface AccountView {
  readonly id: string;
  readonly email: string;
  readonly status: string;
  readonly grantedScopes: string[];
  readonly lastErrorCode: string | null;
  readonly calendarCount: number;
}

export interface CalendarView {
  readonly id: string;
  readonly accountId: string;
  readonly accountEmail: string;
  readonly summary: string | null;
  readonly timeZone: string | null;
  readonly accessRole: string;
  readonly selected: boolean;
  readonly enabled: boolean;
  readonly defaultWritable: boolean;
  readonly syncStatus: string;
  readonly lastSyncAt: string | null;
  readonly lastError: string | null;
  readonly watchExpiresAt: string | null;
  readonly retryCount: number;
  readonly nextRetryAt: string | null;
}

export interface MappingView {
  readonly id: string;
  readonly eventId: string;
  readonly targetType: 'crmTask' | 'scheduleBlock';
  readonly targetId: string;
  readonly targetLabel: string | null;
  readonly syncDirection: string;
  readonly conflictState: string;
  readonly conflictPayload: Record<string, unknown> | null;
  readonly localVersion: string;
  readonly providerEtag: string | null;
}

export interface EventView {
  readonly id: string;
  readonly calendarId: string;
  readonly providerEventId: string;
  readonly providerStatus: string;
  readonly summary: string | null;
  readonly description: string | null;
  readonly location: string | null;
  readonly start: string | null;
  readonly end: string | null;
  readonly allDay: boolean;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string | null;
  readonly deleted: boolean;
  readonly visibility: string | null;
  readonly transparency: string | null;
  readonly mappings: MappingView[];
}

export interface StatusView {
  readonly configured: boolean;
  readonly accounts: number;
  readonly calendars: number;
  readonly enabledCalendars: number;
  readonly pendingCalendars: number;
  readonly errorCalendars: number;
  readonly activeWatches: number;
  readonly lastSyncAt: string | null;
}

export interface TaskOption {
  readonly id: string;
  readonly subject: string;
}

interface Envelope<T> {
  data?: T;
}
export async function loadStatus(api: RequestApi): Promise<StatusView> {
  const body = await api.request<Envelope<StatusView>>({
    path: '/googleCalendarSync/status',
    method: 'GET',
  });
  if (!body.data) throw new Error('The status response was incomplete.');
  return body.data;
}

export async function loadAccounts(api: RequestApi): Promise<AccountView[]> {
  const body = await api.request<Envelope<AccountView[]>>({
    path: '/googleCalendarSync/accounts',
    method: 'GET',
  });
  return body.data ?? [];
}

export async function loadCalendars(api: RequestApi): Promise<CalendarView[]> {
  const body = await api.request<Envelope<CalendarView[]>>({
    path: '/googleCalendarSync/calendars',
    method: 'GET',
  });
  return body.data ?? [];
}

export async function startOAuth(
  api: RequestApi,
  accountId?: string,
): Promise<string> {
  const query = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
  const body = await api.request<Envelope<{ authorizationUrl: string }>>({
    path: `/googleCalendarSync/oauth/start${query}`,
    method: 'POST',
  });
  const url = body.data?.authorizationUrl;
  if (!url) throw new Error('The authorization response was incomplete.');
  return url;
}

export async function disconnectAccount(
  api: RequestApi,
  accountId: string,
): Promise<void> {
  await api.request({
    path: `/googleCalendarSync/accounts/${encodeURIComponent(accountId)}/disconnect`,
    method: 'POST',
  });
}

export async function patchCalendar(
  api: RequestApi,
  calendarId: string,
  values: {
    selected?: boolean;
    enabled?: boolean;
    defaultWritable?: boolean;
  },
): Promise<CalendarView> {
  const body = await api.request<Envelope<CalendarView>>({
    path: `/googleCalendarSync/calendars/${encodeURIComponent(calendarId)}`,
    method: 'PATCH',
    json: values,
  });
  if (!body.data) throw new Error('The calendar response was incomplete.');
  return body.data;
}

export async function syncCalendar(
  api: RequestApi,
  calendarId: string,
): Promise<{ applied: number; mode: string }> {
  const body = await api.request<Envelope<{ applied: number; mode: string }>>({
    path: `/googleCalendarSync/calendars/${encodeURIComponent(calendarId)}/sync`,
    method: 'POST',
  });
  return body.data ?? { applied: 0, mode: 'unknown' };
}

export async function loadEvents(
  api: RequestApi,
  range: { from: string; to: string },
  signal?: AbortSignal,
): Promise<EventView[]> {
  const query = new URLSearchParams({
    from: range.from,
    to: range.to,
  });
  const body = await api.request<Envelope<EventView[]>>({
    path: `/googleCalendarSync/events?${query.toString()}`,
    method: 'GET',
    ...(signal ? { signal } : {}),
  });
  return body.data ?? [];
}

export async function loadTaskOptions(
  api: RequestApi,
  signal?: AbortSignal,
): Promise<TaskOption[]> {
  const body = await api.request<{
    data?: Array<{ id?: unknown; subject?: unknown }>;
  }>({
    path: '/crmTasks/findMany',
    method: 'POST',
    json: { limit: 100 },
    ...(signal ? { signal } : {}),
  });
  return (body.data ?? [])
    .filter(
      (row): row is { id: string; subject: string } =>
        typeof row.id === 'string' && typeof row.subject === 'string',
    )
    .map((row) => ({ id: row.id, subject: row.subject }));
}

export async function createEvent(
  api: RequestApi,
  input: {
    calendarId: string;
    summary: string;
    start: string;
    end: string;
    description?: string;
    location?: string;
    taskId?: string;
  },
): Promise<EventView> {
  const body = await api.request<Envelope<EventView>>({
    path: '/googleCalendarSync/events',
    method: 'POST',
    headers: { 'Idempotency-Key': `${Date.now()}.${createUuid()}` },
    json: input,
  });
  if (!body.data) throw new Error('The event response was incomplete.');
  return body.data;
}

export async function deleteEvent(
  api: RequestApi,
  eventId: string,
): Promise<void> {
  await api.request({
    path: `/googleCalendarSync/events/${encodeURIComponent(eventId)}`,
    method: 'DELETE',
  });
}

export async function createMapping(
  api: RequestApi,
  input: { eventId: string; targetType: 'crmTask'; targetId: string },
): Promise<MappingView> {
  const body = await api.request<Envelope<MappingView>>({
    path: '/googleCalendarSync/mappings',
    method: 'POST',
    json: input,
  });
  if (!body.data) throw new Error('The mapping response was incomplete.');
  return body.data;
}

export async function deleteMapping(
  api: RequestApi,
  mappingId: string,
): Promise<void> {
  await api.request({
    path: `/googleCalendarSync/mappings/${encodeURIComponent(mappingId)}`,
    method: 'DELETE',
  });
}

export async function resolveMappingConflict(
  api: RequestApi,
  mappingId: string,
  resolution: 'acceptProvider' | 'dismiss',
): Promise<MappingView> {
  const body = await api.request<Envelope<MappingView>>({
    path: `/googleCalendarSync/mappings/${encodeURIComponent(mappingId)}/resolve`,
    method: 'POST',
    json: { resolution },
  });
  if (!body.data) throw new Error('The mapping response was incomplete.');
  return body.data;
}

export async function pushTask(api: RequestApi, taskId: string): Promise<void> {
  await api.request({
    path: `/googleCalendarSync/tasks/${encodeURIComponent(taskId)}/publish`,
    method: 'POST',
  });
}
