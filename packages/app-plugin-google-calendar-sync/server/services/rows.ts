/** Row shapes of the plugin's own tables, and value normalizers for them. */

export type DateValue = Date | string | number | null | undefined;

export interface AccountRow {
  id: number | string;
  userId: string;
  email: string;
  googleSubject: string | null;
  encryptedRefreshToken: string | null;
  encryptedAccessToken: string | null;
  accessTokenExpiresAt: DateValue;
  grantedScopes: string | null;
  status: string;
  lastErrorCode: string | null;
  createdAt: DateValue;
  updatedAt: DateValue;
}

export interface OAuthStateRow {
  id: number | string;
  stateHash: string;
  userId: string;
  accountId: string | null;
  redirectUri: string | null;
  expiresAt: DateValue;
  consumedAt: DateValue;
  createdAt: DateValue;
}

export interface CalendarRow {
  id: number | string;
  accountId: number | string;
  userId: string;
  providerCalendarId: string;
  summary: string | null;
  timeZone: string | null;
  accessRole: string;
  selected: boolean;
  enabled: boolean;
  defaultWritable: boolean;
  createdAt: DateValue;
  updatedAt: DateValue;
}

export interface EventRow {
  id: number | string;
  accountId: number | string;
  calendarId: number | string;
  userId: string;
  providerEventId: string;
  providerRecurringEventId: string | null;
  providerEtag: string | null;
  providerStatus: string;
  providerUpdatedAt: DateValue;
  summary: string | null;
  description: string | null;
  location: string | null;
  startAt: DateValue;
  endAt: DateValue;
  startDate: string | null;
  endDate: string | null;
  allDay: boolean;
  timeZone: string | null;
  recurrence: unknown;
  attendees: unknown;
  visibility: string | null;
  transparency: string | null;
  deleted: boolean;
  lastSyncDirection: string | null;
  lastSyncedAt: DateValue;
  createdAt: DateValue;
  updatedAt: DateValue;
}

export interface MappingRow {
  id: number | string;
  userId: string;
  eventId: number | string;
  targetType: string;
  targetId: string;
  localKey: string;
  providerEventId: string | null;
  providerEtag: string | null;
  localVersion: string;
  syncDirection: string;
  conflictState: string;
  conflictPayload: unknown;
  createdAt: DateValue;
  updatedAt: DateValue;
}

export interface SyncStateRow {
  id: number | string;
  calendarId: number | string;
  nextSyncToken: string | null;
  pendingSyncToken: string | null;
  pageToken: string | null;
  checkpoint: unknown;
  status: string;
  lastFullSyncAt: DateValue;
  lastIncrementalSyncAt: DateValue;
  lastAttemptAt: DateValue;
  lastError: string | null;
  retryCount: number;
  nextRetryAt: DateValue;
  createdAt: DateValue;
  updatedAt: DateValue;
}

export interface WatchRow {
  id: number | string;
  accountId: number | string;
  calendarId: number | string;
  channelId: string;
  resourceId: string | null;
  channelTokenHash: string;
  status: string;
  lastMessageNumber: number | string | null;
  lastNotifiedAt: DateValue;
  expiresAt: DateValue;
  renewedAt: DateValue;
  createdAt: DateValue;
  updatedAt: DateValue;
}

/** A checkpoint written page by page so a retry resumes instead of restarting. */
export interface SyncCheckpoint {
  mode: 'full' | 'incremental';
  /** Full-sync generation: events not touched in it are tombstoned after success. */
  generation?: string;
  pageToken?: string | null;
  startedAt: string;
}

export function asDate(value: DateValue): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function iso(value: DateValue): string | null {
  return asDate(value)?.toISOString() ?? null;
}

export function asNumber(value: number | string | null): number {
  if (value === null) return 0;
  return typeof value === 'number' ? value : Number(value);
}

/** Plugin-owned tables use auto-increment integer keys; HTTP ids arrive as strings. */
export function dbId(value: string | number): number {
  const id = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid database id: ${String(value)}`);
  }
  return id;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parseCheckpoint(value: unknown): SyncCheckpoint | null {
  const record = asRecord(value);
  if (!record) return null;
  if (record.mode !== 'full' && record.mode !== 'incremental') return null;
  return record as unknown as SyncCheckpoint;
}

export function parseScopes(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}
