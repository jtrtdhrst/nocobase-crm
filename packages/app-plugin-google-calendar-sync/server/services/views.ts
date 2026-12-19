import type {
  GoogleCalendarAccountView,
  GoogleCalendarEventView,
  GoogleCalendarMappingView,
  GoogleCalendarView,
} from '../tokens.js';
import {
  asDate,
  asNumber,
  asRecord,
  iso,
  parseScopes,
  type AccountRow,
  type CalendarRow,
  type EventRow,
  type MappingRow,
  type SyncStateRow,
  type WatchRow,
} from './rows.js';

export function toAccountView(
  account: AccountRow,
  calendarCount: number,
): GoogleCalendarAccountView {
  return {
    id: String(account.id),
    email: account.email,
    status: account.status,
    grantedScopes: parseScopes(account.grantedScopes),
    lastErrorCode: account.lastErrorCode,
    calendarCount,
  };
}

export function toCalendarView(input: {
  calendar: CalendarRow;
  account: AccountRow;
  state?: SyncStateRow;
  watch?: WatchRow;
}): GoogleCalendarView {
  const { calendar, account, state, watch } = input;
  const lastSync =
    asDate(state?.lastIncrementalSyncAt) ?? asDate(state?.lastFullSyncAt);
  const watchExpiry = asDate(watch?.expiresAt);
  return {
    id: String(calendar.id),
    accountId: String(calendar.accountId),
    accountEmail: account.email,
    summary: calendar.summary,
    timeZone: calendar.timeZone,
    accessRole: calendar.accessRole,
    selected: Boolean(calendar.selected),
    enabled: Boolean(calendar.enabled),
    defaultWritable: Boolean(calendar.defaultWritable),
    syncStatus:
      state?.status === 'pending'
        ? 'pending'
        : state?.lastError
          ? 'error'
          : watch && (!watchExpiry || watchExpiry.getTime() > Date.now())
            ? 'watching'
            : 'idle',
    lastSyncAt: iso(lastSync),
    lastError: state?.lastError ?? null,
    watchExpiresAt: iso(watchExpiry),
    retryCount: asNumber(state?.retryCount ?? 0),
    nextRetryAt: iso(state?.nextRetryAt),
  };
}

export function toMappingView(
  mapping: MappingRow,
  targetLabel: string | null,
): GoogleCalendarMappingView {
  return {
    id: String(mapping.id),
    eventId: String(mapping.eventId),
    targetType: mapping.targetType as 'crmTask' | 'scheduleBlock',
    targetId: mapping.targetId,
    targetLabel,
    syncDirection: mapping.syncDirection,
    conflictState: mapping.conflictState,
    conflictPayload: asRecord(mapping.conflictPayload),
    localVersion: mapping.localVersion,
    providerEtag: mapping.providerEtag,
  };
}

export function toEventView(
  event: EventRow,
  mappings: GoogleCalendarMappingView[],
): GoogleCalendarEventView {
  return {
    id: String(event.id),
    calendarId: String(event.calendarId),
    providerEventId: event.providerEventId,
    providerStatus: event.providerStatus,
    providerEtag: event.providerEtag,
    summary: event.summary,
    description: event.description,
    location: event.location,
    start: iso(event.startAt),
    end: iso(event.endAt),
    allDay: Boolean(event.allDay),
    startDate: event.startDate,
    endDate: event.endDate,
    timeZone: event.timeZone,
    deleted: Boolean(event.deleted),
    visibility: event.visibility,
    transparency: event.transparency,
    updatedAt: iso(event.updatedAt),
    mappings,
  };
}
