import type { DatabaseManager } from '@nocobase/db';

import type { GoogleCalendarSyncConfig } from '../config.js';
import {
  GoogleCalendarSyncError,
  type Clock,
  type CreateEventInput,
  type CreateMappingInput,
  type GoogleCalendarAccountView,
  type GoogleCalendarEventView,
  type GoogleCalendarMappingView,
  type GoogleCalendarStatusView,
  type GoogleCalendarSyncService,
  type GoogleCalendarView,
  type ListEventsInput,
  type MappingConflictResolution,
  type UpdateCalendarInput,
  type UpdateEventInput,
  type WebhookHeaders,
} from '../tokens.js';
import type { GoogleCalendarClient } from './google-client.js';
import { GoogleCalendarMappingService } from './mapping.js';
import { GoogleOAuthService } from './oauth.js';
import {
  asDate,
  dbId,
  iso,
  type AccountRow,
  type CalendarRow,
  type EventRow,
  type SyncStateRow,
  type WatchRow,
} from './rows.js';
import { GoogleCalendarSyncEngine } from './sync.js';
import { CrmTaskMappingAdapter } from './task-adapter.js';
import { GoogleCalendarWatchService } from './watch.js';
import { toAccountView, toCalendarView, toEventView } from './views.js';

export interface DefaultGoogleCalendarSyncServiceDeps {
  database: DatabaseManager;
  client: GoogleCalendarClient;
  config: GoogleCalendarSyncConfig;
  clock: Clock;
  cipher: {
    ready: boolean;
    seal(plaintext: string): string;
    open(sealed: string): string;
  };
  logger?: {
    warn(details: Record<string, unknown>, message: string): void;
    error(details: Record<string, unknown>, message: string): void;
  };
}

/** Composes OAuth custody, the sync engine, watch channels and mappings. */
export class DefaultGoogleCalendarSyncService implements GoogleCalendarSyncService {
  private readonly oauth: GoogleOAuthService;
  private readonly mapping: GoogleCalendarMappingService;
  private readonly engine: GoogleCalendarSyncEngine;
  private readonly watch: GoogleCalendarWatchService;

  public constructor(
    private readonly deps: DefaultGoogleCalendarSyncServiceDeps,
  ) {
    this.oauth = new GoogleOAuthService({
      database: deps.database,
      client: deps.client,
      cipher: deps.cipher,
      config: deps.config,
      clock: deps.clock,
    });
    this.mapping = new GoogleCalendarMappingService({
      database: deps.database,
      client: deps.client,
      oauth: this.oauth,
      clock: deps.clock,
    });
    this.mapping.registerAdapter(new CrmTaskMappingAdapter(deps.database));
    this.engine = new GoogleCalendarSyncEngine({
      database: deps.database,
      client: deps.client,
      oauth: this.oauth,
      mapping: this.mapping,
      clock: deps.clock,
      config: deps.config,
      ...(deps.logger ? { logger: deps.logger } : {}),
    });
    this.watch = new GoogleCalendarWatchService({
      database: deps.database,
      client: deps.client,
      oauth: this.oauth,
      clock: deps.clock,
      config: deps.config,
      markPending: (calendarId) => this.engine.markPending(calendarId),
    });
  }

  private get accounts() {
    return this.deps.database.repository<AccountRow>('googleCalendarAccounts');
  }

  private get calendars() {
    return this.deps.database.repository<CalendarRow>(
      'googleCalendarCalendars',
    );
  }

  private get events() {
    return this.deps.database.repository<EventRow>('googleCalendarEvents');
  }

  private get states() {
    return this.deps.database.repository<SyncStateRow>(
      'googleCalendarSyncStates',
    );
  }

  private get watches() {
    return this.deps.database.repository<WatchRow>(
      'googleCalendarWatchChannels',
    );
  }

  public async status(userId: string): Promise<GoogleCalendarStatusView> {
    const [accounts, calendars, watches] = await Promise.all([
      this.accounts.findMany({ filter: { userId }, limit: 100 }),
      this.calendars.findMany({ filter: { userId }, limit: 200 }),
      this.watches.findMany({ filter: { status: 'active' }, limit: 500 }),
    ]);
    const calendarIds = new Set(
      calendars.map((calendar) => String(calendar.id)),
    );
    let states: SyncStateRow[] = [];
    if (calendarIds.size > 0) {
      states = (await this.states.findMany({ limit: 500 })).filter((state) =>
        calendarIds.has(String(state.calendarId)),
      );
    }
    const lastSync =
      states
        .flatMap((state) => [
          asDate(state.lastIncrementalSyncAt),
          asDate(state.lastFullSyncAt),
        ])
        .filter((date): date is Date => date !== null)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      configured: this.oauth.configured(),
      accounts: accounts.filter((account) => account.status !== 'disconnected')
        .length,
      calendars: calendars.length,
      enabledCalendars: calendars.filter((calendar) => calendar.enabled).length,
      pendingCalendars: states.filter((state) => state.status === 'pending')
        .length,
      errorCalendars: states.filter((state) => state.lastError).length,
      activeWatches: watches.filter((watch) =>
        calendarIds.has(String(watch.calendarId)),
      ).length,
      lastSyncAt: iso(lastSync),
    };
  }

  public async listAccounts(
    userId: string,
  ): Promise<GoogleCalendarAccountView[]> {
    const accounts = await this.accounts.findMany({
      filter: { userId },
      limit: 100,
    });
    const calendars = await this.calendars.findMany({
      filter: { userId },
      limit: 200,
    });
    return accounts.map((account) =>
      toAccountView(
        account,
        calendars.filter(
          (calendar) => String(calendar.accountId) === String(account.id),
        ).length,
      ),
    );
  }

  public async listCalendars(userId: string): Promise<GoogleCalendarView[]> {
    const calendars = await this.calendars.findMany({
      filter: { userId },
      limit: 200,
    });
    const views: GoogleCalendarView[] = [];
    for (const calendar of calendars) {
      const account = await this.accounts.findOne({
        filter: { id: dbId(calendar.accountId) },
      });
      if (!account) continue;
      const state = await this.states.findOne({
        filter: { calendarId: dbId(calendar.id) },
      });
      const watch = await this.watches.findOne({
        filter: { calendarId: dbId(calendar.id), status: 'active' },
      });
      views.push(
        toCalendarView({
          calendar,
          account,
          ...(state ? { state } : {}),
          ...(watch ? { watch } : {}),
        }),
      );
    }
    return views;
  }

  public async updateCalendar(
    userId: string,
    calendarId: string,
    input: UpdateCalendarInput,
  ): Promise<GoogleCalendarView> {
    const calendar = await this.loadOwnedCalendar(userId, calendarId);
    const writable =
      calendar.accessRole === 'owner' || calendar.accessRole === 'writer';
    if (input.defaultWritable && !writable) {
      throw new GoogleCalendarSyncError(
        'READ_ONLY_CALENDAR',
        'A read-only calendar cannot be the default writable calendar.',
      );
    }
    const now = this.deps.clock();
    if (input.defaultWritable) {
      const others = await this.calendars.findMany({
        filter: { userId, defaultWritable: true },
        limit: 50,
      });
      for (const other of others) {
        if (String(other.id) === String(calendar.id)) continue;
        await this.calendars.updateOne({
          filter: { id: dbId(other.id) },
          values: { defaultWritable: false, updatedAt: now },
        });
      }
    }
    const enabled = input.enabled ?? calendar.enabled;
    const selected = enabled
      ? (input.selected ?? calendar.selected ?? true)
      : false;
    const updated = await this.calendars.updateOne({
      filter: { id: calendar.id },
      values: {
        ...(input.selected !== undefined ? { selected } : {}),
        ...(input.enabled !== undefined
          ? { enabled, ...(enabled ? { selected: true } : { selected: false }) }
          : input.selected !== undefined
            ? { selected }
            : {}),
        ...(input.defaultWritable !== undefined
          ? { defaultWritable: input.defaultWritable }
          : {}),
        updatedAt: now,
      },
    });
    const account = await this.accounts.findOne({
      filter: { id: dbId(calendar.accountId) },
    });
    if (!account) {
      throw new GoogleCalendarSyncError(
        'ACCOUNT_NOT_FOUND',
        'Google account not found.',
      );
    }
    const state = await this.states.findOne({
      filter: { calendarId: dbId(calendar.id) },
    });
    const watch = await this.watches.findOne({
      filter: { calendarId: dbId(calendar.id), status: 'active' },
    });
    if (enabled && !calendar.enabled) {
      await this.engine.markPending(calendar.id);
    }
    if (!enabled && calendar.enabled) {
      await this.watch.stopWatchesForCalendar(calendar.id);
    }
    return toCalendarView({
      calendar: updated.record,
      account,
      ...(state ? { state } : {}),
      ...(watch ? { watch } : {}),
    });
  }

  public startAuthorization(input: {
    userId: string;
    accountId?: string;
  }): Promise<{ authorizationUrl: string; state: string }> {
    return this.oauth.startAuthorization(input);
  }

  public completeAuthorization(input: {
    state: string;
    code: string;
  }): Promise<{
    accountId: string;
    email: string;
    redirectPath: string;
  }> {
    return this.oauth.completeAuthorization(input);
  }

  public async disconnect(userId: string, accountId: string): Promise<void> {
    await this.oauth.findOwnedAccount(userId, accountId);
    await this.watch.stopWatchesForAccount(accountId);
    await this.oauth.disconnect(userId, accountId);
  }

  public async listEvents(
    userId: string,
    input: ListEventsInput,
  ): Promise<GoogleCalendarEventView[]> {
    const calendars = await this.calendars.findMany({
      filter: { userId, selected: true },
      limit: 200,
    });
    if (calendars.length === 0) return [];
    const calendarIds = new Set(
      calendars.map((calendar) => String(calendar.id)),
    );
    const rows = (
      await this.events.findMany({
        filter: {
          userId,
          ...(input.includeDeleted ? {} : { deleted: false }),
        },
        limit: Math.min(input.limit ?? 200, 500),
        sort: (sort) => sort.field('startAt').asc(),
      })
    ).filter((row) => calendarIds.has(String(row.calendarId)));
    const from = input.from ? new Date(input.from) : null;
    const to = input.to ? new Date(input.to) : null;
    const views: GoogleCalendarEventView[] = [];
    for (const row of rows) {
      const start = asDate(row.startAt);
      if (from && start && start.getTime() < from.getTime()) continue;
      if (to && start && start.getTime() > to.getTime()) continue;
      views.push(
        toEventView(row, await this.mapping.mappingViewsForEvent(row.id)),
      );
    }
    return views;
  }

  public async createEvent(
    userId: string,
    input: CreateEventInput,
    idempotencyKey?: string,
  ): Promise<GoogleCalendarEventView> {
    const row = await this.mapping.createEvent(userId, input, idempotencyKey);
    return toEventView(row, await this.mapping.mappingViewsForEvent(row.id));
  }

  public async updateEvent(
    userId: string,
    eventId: string,
    input: UpdateEventInput,
  ): Promise<GoogleCalendarEventView> {
    const row = await this.mapping.updateEvent(userId, eventId, input);
    return toEventView(row, await this.mapping.mappingViewsForEvent(row.id));
  }

  public deleteEvent(userId: string, eventId: string): Promise<void> {
    return this.mapping.deleteEvent(userId, eventId);
  }

  public createMapping(
    userId: string,
    input: CreateMappingInput,
  ): Promise<GoogleCalendarMappingView> {
    return this.mapping.createMapping(userId, input);
  }

  public deleteMapping(userId: string, mappingId: string): Promise<void> {
    return this.mapping.deleteMapping(userId, mappingId);
  }

  public resolveMappingConflict(
    userId: string,
    mappingId: string,
    resolution: MappingConflictResolution,
  ): Promise<GoogleCalendarMappingView> {
    return this.mapping.resolveMappingConflict(userId, mappingId, resolution);
  }

  public pushMapping(
    userId: string,
    mappingId: string,
  ): Promise<GoogleCalendarMappingView> {
    return this.mapping.pushMapping(userId, mappingId);
  }

  public publishTask(
    userId: string,
    taskId: string,
  ): Promise<GoogleCalendarMappingView> {
    return this.mapping.publishTask(userId, taskId);
  }

  public async syncCalendar(
    userId: string,
    calendarId: string,
    options: { forceFull?: boolean } = {},
  ): Promise<{ applied: number; mode: 'full' | 'incremental' }> {
    await this.loadOwnedCalendar(userId, calendarId);
    const result = await this.engine.syncCalendar(calendarId, options);
    return { applied: result.applied, mode: result.mode };
  }

  public reconcile(): Promise<{
    calendars: number;
    applied: number;
    failed: number;
  }> {
    return this.engine.reconcile();
  }

  public async tick(): Promise<void> {
    await this.watch.renewDue();
    await this.engine.reconcile();
  }

  public handleWebhook(
    headers: WebhookHeaders,
  ): Promise<{ calendarId: string; duplicate: boolean }> {
    return this.watch.handleWebhook(headers);
  }

  private async loadOwnedCalendar(
    userId: string,
    calendarId: string,
  ): Promise<CalendarRow> {
    const calendar = await this.calendars.findOne({
      filter: { id: dbId(calendarId) },
    });
    if (!calendar || calendar.userId !== userId) {
      throw new GoogleCalendarSyncError(
        'CALENDAR_NOT_FOUND',
        'Calendar not found.',
      );
    }
    return calendar;
  }
}
