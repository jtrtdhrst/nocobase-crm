import type { DatabaseManager } from '@nocobase/db';

import type { GoogleCalendarSyncConfig } from '../config.js';
import { GoogleCalendarSyncError, type Clock } from '../tokens.js';
import type {
  GoogleCalendarClient,
  GoogleEvent,
  GoogleEventsListResponse,
} from './google-client.js';
import { GoogleApiError } from './google-client.js';
import type { GoogleCalendarMappingService } from './mapping.js';
import type { GoogleOAuthService } from './oauth.js';
import {
  asDate,
  asNumber,
  dbId,
  parseCheckpoint,
  type AccountRow,
  type CalendarRow,
  type SyncCheckpoint,
  type SyncStateRow,
} from './rows.js';

export interface GoogleCalendarSyncEngineDeps {
  database: DatabaseManager;
  client: GoogleCalendarClient;
  oauth: GoogleOAuthService;
  mapping: GoogleCalendarMappingService;
  clock: Clock;
  config: GoogleCalendarSyncConfig;
  logger?: {
    warn(details: Record<string, unknown>, message: string): void;
    error(details: Record<string, unknown>, message: string): void;
  };
}

export interface SyncResult {
  applied: number;
  mode: 'full' | 'incremental';
  skipped?: boolean;
}

export interface ReconcileResult {
  calendars: number;
  applied: number;
  failed: number;
}

const MAX_PAGES = 10_000;
const PAGE_SIZE = 250;

/** The stored reason is a short code, never a provider message that may hold data. */
function errorCode(error: unknown): string {
  if (error instanceof GoogleApiError) {
    return `google_${error.status}_${error.reason}`.slice(0, 120);
  }
  if (error instanceof GoogleCalendarSyncError) return error.code.slice(0, 120);
  return 'SYNC_FAILED';
}

/**
 * Full and incremental pull synchronization with per-calendar checkpoints.
 * A page is committed as it is processed, so a retry resumes from the stored
 * page token and replays idempotently; the sync token is stored only after the
 * final page succeeded.
 */
export class GoogleCalendarSyncEngine {
  private readonly running = new Set<string>();

  public constructor(private readonly deps: GoogleCalendarSyncEngineDeps) {}

  private get calendars() {
    return this.deps.database.repository<CalendarRow>(
      'googleCalendarCalendars',
    );
  }

  private get accounts() {
    return this.deps.database.repository<AccountRow>(
      'googleCalendarAccounts',
    );
  }

  private get states() {
    return this.deps.database.repository<SyncStateRow>(
      'googleCalendarSyncStates',
    );
  }

  public async syncCalendar(
    calendarId: string | number,
    options: { forceFull?: boolean } = {},
  ): Promise<SyncResult> {
    const key = String(calendarId);
    if (this.running.has(key)) {
      return { applied: 0, mode: 'incremental', skipped: true };
    }
    this.running.add(key);
    try {
      return await this.runLocked(calendarId, options);
    } finally {
      this.running.delete(key);
    }
  }

  private async runLocked(
    calendarId: string | number,
    options: { forceFull?: boolean },
  ): Promise<SyncResult> {
    const now = this.deps.clock();
    const calendar = await this.calendars.findOne({
      filter: { id: dbId(calendarId) },
    });
    if (!calendar) {
      throw new GoogleCalendarSyncError(
        'CALENDAR_NOT_FOUND',
        'Calendar not found.',
      );
    }
    const account = await this.accounts.findOne({
      filter: { id: dbId(calendar.accountId) },
    });
    if (!account || account.status === 'disconnected') {
      throw new GoogleCalendarSyncError(
        'ACCOUNT_NOT_CONNECTED',
        'The Google account is not connected.',
      );
    }
    let state = await this.ensureState(calendar, now);
    // One runner per calendar across processes: a stale claim expires so a
    // crashed run cannot block the calendar forever.
    const lastAttempt = asDate(state.lastAttemptAt);
    if (
      state.status === 'syncing' &&
      lastAttempt &&
      now.getTime() - lastAttempt.getTime() < 15 * 60_000
    ) {
      return { applied: 0, mode: 'incremental', skipped: true };
    }
    state = (
      await this.states.updateOne({
        filter: { id: state.id },
        values: { status: 'syncing', lastAttemptAt: now, updatedAt: now },
      })
    ).record;

    const mode: 'full' | 'incremental' =
      options.forceFull || !state.nextSyncToken ? 'full' : 'incremental';
    try {
      const result =
        mode === 'full'
          ? await this.runFull(calendar, account, state, now)
          : await this.runIncremental(calendar, account, state, now);
      return result;
    } catch (error) {
      if (
        mode === 'incremental' &&
        error instanceof GoogleApiError &&
        error.status === 410
      ) {
        // The mirror stays as it is until a complete full pass replaces it.
        await this.states.updateOne({
          filter: { id: state.id },
          values: {
            nextSyncToken: null,
            pendingSyncToken: null,
            pageToken: null,
            checkpoint: null,
            status: 'pending',
            lastError: 'SYNC_TOKEN_EXPIRED',
            updatedAt: this.deps.clock(),
          },
        });
        const fresh = await this.states.findOne({
          filter: { id: state.id },
        });
        if (!fresh) throw error;
        return await this.runFull(
          calendar,
          account,
          fresh,
          this.deps.clock(),
        );
      }
      await this.recordFailure(state.id, error);
      throw error;
    }
  }

  private async runFull(
    calendar: CalendarRow,
    account: AccountRow,
    state: SyncStateRow,
    now: Date,
  ): Promise<SyncResult> {
    const token = await this.deps.oauth.accessToken(account);
    const checkpoint = parseCheckpoint(state.checkpoint);
    const resumable =
      checkpoint?.mode === 'full' && Boolean(checkpoint.generation);
    const generation = resumable
      ? checkpoint!.generation!
      : now.toISOString();
    const generationDate = new Date(generation);
    let pageToken = resumable
      ? (checkpoint!.pageToken ?? undefined)
      : undefined;
    let nextSyncToken: string | null = null;
    let applied = 0;
    let pages = 0;
    do {
      const page: GoogleEventsListResponse =
        await this.deps.client.listEvents(
          token,
          calendar.providerCalendarId,
          {
            // Same query parameters on every full and incremental request:
            // Google rejects a sync token reused with different parameters.
            showDeleted: true,
            singleEvents: false,
            pageToken,
            maxResults: PAGE_SIZE,
          },
        );
      for (const item of page.items ?? []) {
        if (!item.id) continue;
        const stored = await this.deps.mapping.storeProviderEvent(
          calendar,
          item as GoogleEvent & { id: string },
          'pull',
          generationDate,
        );
        await this.deps.mapping.applyProviderEvent(stored);
        applied += 1;
      }
      pageToken = page.nextPageToken;
      if (page.nextSyncToken) nextSyncToken = page.nextSyncToken;
      const checkpointValue: SyncCheckpoint = {
        mode: 'full',
        generation,
        pageToken: pageToken ?? null,
        startedAt: checkpoint?.startedAt ?? now.toISOString(),
      };
      await this.states.updateOne({
        filter: { id: state.id },
        values: {
          pageToken: pageToken ?? null,
          pendingSyncToken: nextSyncToken,
          checkpoint: checkpointValue as unknown as Record<string, unknown>,
          lastAttemptAt: now,
          updatedAt: now,
        },
      });
      pages += 1;
      if (pages > MAX_PAGES) {
        throw new GoogleCalendarSyncError(
          'SYNC_FAILED',
          'The calendar returned too many pages.',
        );
      }
    } while (pageToken);

    if (!nextSyncToken) {
      throw new GoogleCalendarSyncError(
        'SYNC_FAILED',
        'Google did not return a sync token; the calendar is not marked synchronized.',
      );
    }
    // Commit the new baseline atomically: events absent from the complete pass
    // become tombstones, then the new token replaces the old one.
    await this.deps.database.transaction(async (tx) => {
      await tx.repository('googleCalendarEvents').updateMany({
        filter: (filter) =>
          filter.and([
            filter.number('calendarId').eq(Number(calendar.id)),
            filter.date('lastSyncedAt').before(generationDate),
          ]),
        values: { deleted: true, updatedAt: now },
      });
      await tx.repository('googleCalendarSyncStates').updateOne({
        filter: { id: state.id },
        values: {
          nextSyncToken,
          pendingSyncToken: null,
          pageToken: null,
          checkpoint: null,
          status: 'idle',
          lastFullSyncAt: now,
          lastError: null,
          retryCount: 0,
          nextRetryAt: null,
          updatedAt: now,
        },
      });
    });
    return { applied, mode: 'full' };
  }

  private async runIncremental(
    calendar: CalendarRow,
    account: AccountRow,
    state: SyncStateRow,
    now: Date,
  ): Promise<SyncResult> {
    if (!state.nextSyncToken) {
      return this.runFull(calendar, account, state, now);
    }
    const token = await this.deps.oauth.accessToken(account);
    const checkpoint = parseCheckpoint(state.checkpoint);
    let pageToken =
      checkpoint?.mode === 'incremental'
        ? (checkpoint.pageToken ?? undefined)
        : undefined;
    let nextSyncToken: string | null = null;
    let applied = 0;
    let pages = 0;
    do {
      const page = await this.deps.client.listEvents(
        token,
        calendar.providerCalendarId,
        {
          syncToken: state.nextSyncToken,
          showDeleted: true,
          singleEvents: false,
          pageToken,
          maxResults: PAGE_SIZE,
        },
      );
      for (const item of page.items ?? []) {
        if (!item.id) continue;
        const stored = await this.deps.mapping.storeProviderEvent(
          calendar,
          item as GoogleEvent & { id: string },
          'pull',
          now,
        );
        await this.deps.mapping.applyProviderEvent(stored);
        applied += 1;
      }
      pageToken = page.nextPageToken;
      if (page.nextSyncToken) nextSyncToken = page.nextSyncToken;
      const checkpointValue: SyncCheckpoint = {
        mode: 'incremental',
        pageToken: pageToken ?? null,
        startedAt: checkpoint?.startedAt ?? now.toISOString(),
      };
      await this.states.updateOne({
        filter: { id: state.id },
        values: {
          pageToken: pageToken ?? null,
          pendingSyncToken: nextSyncToken,
          checkpoint: checkpointValue as unknown as Record<string, unknown>,
          lastAttemptAt: now,
          updatedAt: now,
        },
      });
      pages += 1;
      if (pages > MAX_PAGES) {
        throw new GoogleCalendarSyncError(
          'SYNC_FAILED',
          'The calendar returned too many pages.',
        );
      }
    } while (pageToken);
    if (!nextSyncToken) {
      throw new GoogleCalendarSyncError(
        'SYNC_FAILED',
        'Google did not return a replacement sync token.',
      );
    }
    await this.states.updateOne({
      filter: { id: state.id },
      values: {
        nextSyncToken,
        pendingSyncToken: null,
        pageToken: null,
        checkpoint: null,
        status: 'idle',
        lastIncrementalSyncAt: now,
        lastError: null,
        retryCount: 0,
        nextRetryAt: null,
        updatedAt: now,
      },
    });
    return { applied, mode: 'incremental' };
  }

  /** Runs every due calendar once. Failures stay on their calendar. */
  public async reconcile(): Promise<ReconcileResult> {
    const now = this.deps.clock();
    const calendars = await this.calendars.findMany({
      filter: { enabled: true },
      limit: 500,
    });
    let applied = 0;
    let failed = 0;
    for (const calendar of calendars) {
      const account = await this.accounts.findOne({
        filter: { id: dbId(calendar.accountId) },
      });
      if (!account || account.status === 'disconnected') continue;
      const state = await this.ensureState(calendar, now);
      if (!this.isDue(state, now)) continue;
      try {
        const result = await this.syncCalendar(calendar.id);
        applied += result.applied;
      } catch (error) {
        failed += 1;
        this.deps.logger?.warn(
          { calendarId: String(calendar.id), error: errorCode(error) },
          'Google Calendar sync failed',
        );
      }
    }
    return { calendars: calendars.length, applied, failed };
  }

  public isDue(state: SyncStateRow, now: Date): boolean {
    if (state.status === 'pending') return true;
    const retryAt = asDate(state.nextRetryAt);
    if (retryAt) return retryAt.getTime() <= now.getTime();
    const last = asDate(state.lastIncrementalSyncAt) ??
      asDate(state.lastFullSyncAt);
    return (
      !last ||
      now.getTime() - last.getTime() >= this.deps.config.syncIntervalMs
    );
  }

  /** Marks a calendar for the next reconciliation, from a webhook or a user. */
  public async markPending(calendarId: string | number): Promise<void> {
    const now = this.deps.clock();
    const calendar = await this.calendars.findOne({
      filter: { id: dbId(calendarId) },
    });
    if (!calendar) return;
    const state = await this.ensureState(calendar, now);
    await this.states.updateOne({
      filter: { id: state.id },
      values: { status: 'pending', updatedAt: now },
    });
  }

  public async ensureState(
    calendar: CalendarRow,
    now: Date,
  ): Promise<SyncStateRow> {
    const existing = await this.states.findOne({
      filter: { calendarId: dbId(calendar.id) },
    });
    if (existing) return existing;
    const created = await this.states.createOne({
      values: {
        calendarId: dbId(calendar.id),
        nextSyncToken: null,
        pendingSyncToken: null,
        pageToken: null,
        checkpoint: null,
        status: 'pending',
        lastFullSyncAt: null,
        lastIncrementalSyncAt: null,
        lastAttemptAt: null,
        lastError: null,
        retryCount: 0,
        nextRetryAt: null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return created.record;
  }

  private async recordFailure(
    stateId: number | string,
    error: unknown,
  ): Promise<void> {
    const now = this.deps.clock();
    const state = await this.states.findOne({ filter: { id: dbId(stateId) } });
    if (!state) return;
    const retryCount = asNumber(state.retryCount) + 1;
    const delay = Math.min(
      this.deps.config.retryBaseMs * 2 ** Math.min(retryCount - 1, 10),
      this.deps.config.retryMaxMs,
    );
    await this.states.updateOne({
      filter: { id: dbId(stateId) },
      values: {
        status: retryCount >= this.deps.config.maxRetries ? 'error' : 'retry',
        retryCount,
        nextRetryAt: new Date(now.getTime() + delay),
        lastError: errorCode(error),
        updatedAt: now,
      },
    });
  }
}
