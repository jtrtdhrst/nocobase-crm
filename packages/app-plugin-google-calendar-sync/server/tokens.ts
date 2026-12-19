import {
  createServiceToken,
  type ServiceToken,
} from '@nocobase/service-provider';

import type { GoogleCalendarSyncConfig } from './config.js';
import type { GoogleCalendarClient } from './services/google-client.js';

/** Safe account projection: never contains a token or a token fragment. */
export interface GoogleCalendarAccountView {
  readonly id: string;
  readonly email: string;
  readonly status: string;
  readonly grantedScopes: string[];
  readonly lastErrorCode: string | null;
  readonly calendarCount: number;
}

export interface GoogleCalendarView {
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

export interface GoogleCalendarEventView {
  readonly id: string;
  readonly calendarId: string;
  readonly providerEventId: string;
  readonly providerStatus: string;
  readonly providerEtag: string | null;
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
  readonly updatedAt: string | null;
  readonly mappings: GoogleCalendarMappingView[];
}

export interface GoogleCalendarMappingView {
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

/** How a person settles a mapping whose two sides changed. */
export type MappingConflictResolution = 'acceptProvider' | 'dismiss';

export interface GoogleCalendarStatusView {
  readonly configured: boolean;
  readonly accounts: number;
  readonly calendars: number;
  readonly enabledCalendars: number;
  readonly pendingCalendars: number;
  readonly errorCalendars: number;
  readonly activeWatches: number;
  readonly lastSyncAt: string | null;
}

export interface UpdateCalendarInput {
  readonly selected?: boolean;
  readonly enabled?: boolean;
  readonly defaultWritable?: boolean;
}

export interface CreateEventInput {
  readonly calendarId: string;
  readonly summary: string;
  readonly description?: string | null;
  readonly location?: string | null;
  readonly start: string;
  readonly end: string;
  readonly timeZone?: string | null;
  readonly attendees?: string[];
  readonly visibility?: 'default' | 'public' | 'private';
  readonly transparency?: 'opaque' | 'transparent';
  readonly taskId?: string | null;
}

export interface UpdateEventInput {
  readonly summary?: string;
  readonly description?: string | null;
  readonly location?: string | null;
  readonly start?: string;
  readonly end?: string;
  readonly timeZone?: string | null;
}

export interface ListEventsInput {
  readonly from?: string;
  readonly to?: string;
  readonly includeDeleted?: boolean;
  readonly limit?: number;
}

export interface CreateMappingInput {
  readonly eventId: string;
  readonly targetType: 'crmTask' | 'scheduleBlock';
  readonly targetId: string;
}

export interface WebhookHeaders {
  readonly channelId?: string;
  readonly resourceId?: string;
  readonly channelToken?: string;
  readonly resourceState?: string;
  readonly messageNumber?: string;
}

/**
 * What a Planner adapter must provide for a local domain object to be mapped
 * to a Google event. This branch has no Planner schedule-block model, so the
 * plugin registers only the CRM task adapter; a Planner branch implements the
 * same contract without changing the sync engine.
 */
export interface CalendarMappingTargetAdapter {
  readonly targetType: 'crmTask' | 'scheduleBlock';
  exists(targetId: string): Promise<boolean>;
  ownedBy(targetId: string, userId: string): Promise<boolean>;
  label(targetId: string): Promise<string | null>;
  /** The domain object's mapped fields, as a provider event. */
  toProviderEvent(targetId: string): Promise<{
    summary: string;
    description: string | null;
    startAt: Date;
    endAt: Date;
  } | null>;
  /** Fields the mapping contract lets a Google event update. */
  applyProviderEvent(
    targetId: string,
    event: {
      summary: string | null;
      description: string | null;
      startAt: Date | null;
      endAt: Date | null;
    },
  ): Promise<void>;
  /** Current version of the mapped fields, used to detect concurrent edits. */
  version(targetId: string): Promise<string>;
}

export interface GoogleCalendarSyncService {
  status(userId: string): Promise<GoogleCalendarStatusView>;
  listAccounts(userId: string): Promise<GoogleCalendarAccountView[]>;
  listCalendars(userId: string): Promise<GoogleCalendarView[]>;
  updateCalendar(
    userId: string,
    calendarId: string,
    input: UpdateCalendarInput,
  ): Promise<GoogleCalendarView>;
  startAuthorization(input: {
    userId: string;
    accountId?: string;
  }): Promise<{ authorizationUrl: string; state: string }>;
  completeAuthorization(input: {
    state: string;
    code: string;
  }): Promise<{ accountId: string; email: string; redirectPath: string }>;
  disconnect(userId: string, accountId: string): Promise<void>;
  listEvents(
    userId: string,
    input: ListEventsInput,
  ): Promise<GoogleCalendarEventView[]>;
  createEvent(
    userId: string,
    input: CreateEventInput,
    idempotencyKey?: string,
  ): Promise<GoogleCalendarEventView>;
  updateEvent(
    userId: string,
    eventId: string,
    input: UpdateEventInput,
  ): Promise<GoogleCalendarEventView>;
  deleteEvent(userId: string, eventId: string): Promise<void>;
  createMapping(
    userId: string,
    input: CreateMappingInput,
  ): Promise<GoogleCalendarMappingView>;
  deleteMapping(userId: string, mappingId: string): Promise<void>;
  /** Settles a pending conflict by taking Google's version or keeping the local one. */
  resolveMappingConflict(
    userId: string,
    mappingId: string,
    resolution: MappingConflictResolution,
  ): Promise<GoogleCalendarMappingView>;
  /** Pushes the mapped CRM task into its Google event. */
  pushMapping(
    userId: string,
    mappingId: string,
  ): Promise<GoogleCalendarMappingView>;
  /** Creates or updates the Google event that mirrors a CRM task. */
  publishTask(
    userId: string,
    taskId: string,
  ): Promise<GoogleCalendarMappingView>;
  /** Pulls one calendar now; returns the number of upserted provider events. */
  syncCalendar(
    userId: string,
    calendarId: string,
    options?: { forceFull?: boolean },
  ): Promise<{ applied: number; mode: 'full' | 'incremental' }>;
  /** Runs the due-calendar reconciliation the scheduled job also runs. */
  reconcile(): Promise<{ calendars: number; applied: number; failed: number }>;
  /** One scheduled pass: renew watch channels, then reconcile due calendars. */
  tick(): Promise<void>;
  /** Validates and records a Google push notification, returning the calendar. */
  handleWebhook(
    headers: WebhookHeaders,
  ): Promise<{ calendarId: string; duplicate: boolean }>;
}

export class GoogleCalendarSyncError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
    public readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'GoogleCalendarSyncError';
  }
}

/** Host-owned configuration for this plugin. */
export const googleCalendarConfigToken: ServiceToken<GoogleCalendarSyncConfig> =
  createServiceToken<GoogleCalendarSyncConfig>(
    '@nocobase/app-plugin-google-calendar-sync/config',
  );

/** The Google HTTP client, replaceable in tests with a deterministic double. */
export const googleCalendarClientToken: ServiceToken<GoogleCalendarClient> =
  createServiceToken<GoogleCalendarClient>(
    '@nocobase/app-plugin-google-calendar-sync/google-client',
  );

/** Encryption of provider credentials through the host's secrets facility. */
export interface SecretCipher {
  readonly ready: boolean;
  seal(plaintext: string): string;
  open(sealed: string): string;
}

export const googleCalendarSecretCipherToken: ServiceToken<SecretCipher> =
  createServiceToken<SecretCipher>(
    '@nocobase/app-plugin-google-calendar-sync/secret-cipher',
  );

/** The sync engine's internal clock, replaceable in tests. */
export type Clock = () => Date;

export const googleCalendarClockToken: ServiceToken<Clock> =
  createServiceToken<Clock>('@nocobase/app-plugin-google-calendar-sync/clock');

export const googleCalendarSyncServiceToken: ServiceToken<GoogleCalendarSyncService> =
  createServiceToken<GoogleCalendarSyncService>(
    '@nocobase/app-plugin-google-calendar-sync/service',
  );
