import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

import type { DatabaseManager } from '@nocobase/db';

import type { GoogleCalendarSyncConfig } from '../config.js';
import {
  GoogleCalendarSyncError,
  type Clock,
  type WebhookHeaders,
} from '../tokens.js';
import type { GoogleCalendarClient } from './google-client.js';
import type { GoogleOAuthService } from './oauth.js';
import {
  asDate,
  asNumber,
  dbId,
  type AccountRow,
  type CalendarRow,
  type WatchRow,
} from './rows.js';

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

export interface GoogleCalendarWatchServiceDeps {
  database: DatabaseManager;
  client: GoogleCalendarClient;
  oauth: GoogleOAuthService;
  clock: Clock;
  config: GoogleCalendarSyncConfig;
  markPending(calendarId: string | number): Promise<void>;
}

/**
 * Owns `events.watch` channels: one per enabled calendar, validated webhook
 * intake (the notification is only a pull signal), renewal and stop.
 */
export class GoogleCalendarWatchService {
  public constructor(private readonly deps: GoogleCalendarWatchServiceDeps) {}

  private get watches() {
    return this.deps.database.repository<WatchRow>(
      'googleCalendarWatchChannels',
    );
  }

  private get calendars() {
    return this.deps.database.repository<CalendarRow>(
      'googleCalendarCalendars',
    );
  }

  private get accounts() {
    return this.deps.database.repository<AccountRow>('googleCalendarAccounts');
  }

  /** Renews channels close to expiry and stops the ones that already expired. */
  public async renewDue(): Promise<void> {
    const now = this.deps.clock();
    const active = await this.watches.findMany({
      filter: { status: 'active' },
      limit: 500,
    });
    const watched = new Set(active.map((watch) => String(watch.calendarId)));
    for (const watch of active) {
      const expiresAt = asDate(watch.expiresAt);
      if (!expiresAt) continue;
      if (expiresAt.getTime() <= now.getTime()) {
        await this.watches.updateOne({
          filter: { id: dbId(watch.id) },
          values: { status: 'expired', updatedAt: now },
        });
        await this.deps.markPending(watch.calendarId);
        watched.delete(String(watch.calendarId));
        continue;
      }
      if (
        expiresAt.getTime() - now.getTime() <=
        this.deps.config.watchRenewBeforeMs
      ) {
        try {
          await this.ensureWatch(watch.calendarId, now);
        } catch {
          // A calendar that cannot renew retries on the next tick; sync still works.
        }
      }
    }
    // Enabled calendars without a live channel get one on the same tick.
    const calendars = await this.calendars.findMany({
      filter: { enabled: true },
      limit: 500,
    });
    for (const calendar of calendars) {
      if (watched.has(String(calendar.id))) continue;
      try {
        await this.ensureWatch(calendar.id, now);
      } catch {
        // Webhook creation is best effort; the periodic pull still converges.
      }
    }
  }

  public async ensureWatch(
    calendarId: string | number,
    now: Date = this.deps.clock(),
  ): Promise<void> {
    if (!this.deps.config.webhookBaseUrl) {
      throw new GoogleCalendarSyncError(
        'NOT_CONFIGURED',
        'GOOGLE_CALENDAR_WEBHOOK_BASE_URL is not configured.',
      );
    }
    const calendar = await this.calendars.findOne({
      filter: { id: dbId(calendarId) },
    });
    if (!calendar || !calendar.enabled) return;
    const account = await this.accounts.findOne({
      filter: { id: dbId(calendar.accountId) },
    });
    if (!account || account.status === 'disconnected') return;
    const existing = await this.watches.findOne({
      filter: { calendarId: dbId(calendar.id), status: 'active' },
    });
    const existingExpiry = asDate(existing?.expiresAt);
    if (
      existing &&
      existingExpiry &&
      existingExpiry.getTime() - now.getTime() >
        this.deps.config.watchRenewBeforeMs
    ) {
      return;
    }
    const accessToken = await this.deps.oauth.accessToken(account);
    if (existing) {
      await this.stopWatchRow(existing, accessToken, now, 'replaced');
    }
    const channelId = randomUUID();
    const channelToken = randomBytes(32).toString('base64url');
    const response = await this.deps.client.watchEvents(
      accessToken,
      calendar.providerCalendarId,
      {
        id: channelId,
        type: 'web_hook',
        address: `${this.deps.config.webhookBaseUrl}/api/googleCalendarSync/webhook`,
        token: channelToken,
      },
    );
    const expiresAt = response.expiration
      ? new Date(Number(response.expiration))
      : new Date(now.getTime() + 6 * 24 * 60 * 60_000);
    await this.watches.createOne({
      values: {
        accountId: dbId(account.id),
        calendarId: dbId(calendar.id),
        channelId,
        resourceId: response.resourceId ?? null,
        channelTokenHash: sha256(channelToken),
        status: 'active',
        lastMessageNumber: null,
        lastNotifiedAt: null,
        expiresAt,
        renewedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    });
  }

  public async stopWatchesForAccount(
    accountId: string | number,
  ): Promise<void> {
    const rows = await this.watches.findMany({
      filter: { accountId: dbId(accountId), status: 'active' },
      limit: 500,
    });
    await this.stopWatches(rows);
  }

  public async stopWatchesForCalendar(
    calendarId: string | number,
  ): Promise<void> {
    const rows = await this.watches.findMany({
      filter: { calendarId: dbId(calendarId), status: 'active' },
      limit: 500,
    });
    await this.stopWatches(rows);
  }

  private async stopWatches(rows: WatchRow[]): Promise<void> {
    if (rows.length === 0) return;
    const now = this.deps.clock();
    const account = await this.accounts.findOne({
      filter: { id: dbId(rows[0].accountId) },
    });
    if (!account || account.status === 'disconnected') {
      for (const row of rows) {
        await this.watches.updateOne({
          filter: { id: dbId(row.id) },
          values: { status: 'stopped', updatedAt: now },
        });
      }
      return;
    }
    let accessToken: string | null;
    try {
      accessToken = await this.deps.oauth.accessToken(account);
    } catch {
      accessToken = null;
    }
    for (const row of rows) {
      if (accessToken && row.resourceId) {
        try {
          await this.deps.client.stopChannel(accessToken, {
            id: row.channelId,
            resourceId: row.resourceId,
          });
        } catch {
          // The channel may already be gone; the row is still closed below.
        }
      }
      await this.watches.updateOne({
        filter: { id: dbId(row.id) },
        values: { status: 'stopped', updatedAt: now },
      });
    }
  }

  private async stopWatchRow(
    row: WatchRow,
    accessToken: string,
    now: Date,
    status: string,
  ): Promise<void> {
    if (row.resourceId) {
      try {
        await this.deps.client.stopChannel(accessToken, {
          id: row.channelId,
          resourceId: row.resourceId,
        });
      } catch {
        // Replacing the channel does not depend on the old one answering.
      }
    }
    await this.watches.updateOne({
      filter: { id: dbId(row.id) },
      values: { status, updatedAt: now },
    });
  }

  /**
   * Validates a push notification against the persisted channel. The payload's
   * calendar/user identity is never trusted; the channel row decides which
   * calendar is pulled.
   */
  public async handleWebhook(
    headers: WebhookHeaders,
  ): Promise<{ calendarId: string; duplicate: boolean }> {
    const { channelId, resourceId, channelToken, resourceState } = headers;
    if (!channelId || !channelToken) {
      throw new GoogleCalendarSyncError(
        'WEBHOOK_INVALID',
        'Missing channel credentials.',
      );
    }
    const watch = await this.watches.findOne({
      filter: { channelId },
    });
    if (!watch || watch.status !== 'active') {
      throw new GoogleCalendarSyncError(
        'WEBHOOK_INVALID',
        'Unknown or inactive channel.',
      );
    }
    const expected = Buffer.from(watch.channelTokenHash, 'hex');
    const actual = Buffer.from(sha256(channelToken), 'hex');
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      throw new GoogleCalendarSyncError(
        'WEBHOOK_INVALID',
        'Invalid channel token.',
      );
    }
    if (resourceId && watch.resourceId && resourceId !== watch.resourceId) {
      throw new GoogleCalendarSyncError(
        'WEBHOOK_INVALID',
        'Invalid channel resource.',
      );
    }
    const now = this.deps.clock();
    if (resourceState === 'sync') {
      // Initial handshake: the channel is valid, nothing changed yet.
      await this.watches.updateOne({
        filter: { id: dbId(watch.id) },
        values: { updatedAt: now },
      });
      return { calendarId: String(watch.calendarId), duplicate: false };
    }
    if (resourceState !== 'exists' && resourceState !== 'not_exists') {
      return { calendarId: String(watch.calendarId), duplicate: true };
    }
    const messageNumber = Number(headers.messageNumber ?? 0);
    const lastMessageNumber = asNumber(watch.lastMessageNumber);
    if (
      Number.isFinite(messageNumber) &&
      messageNumber > 0 &&
      lastMessageNumber > 0 &&
      messageNumber <= lastMessageNumber
    ) {
      return { calendarId: String(watch.calendarId), duplicate: true };
    }
    const lastNotifiedAt = asDate(watch.lastNotifiedAt);
    const debounced =
      lastNotifiedAt !== null &&
      now.getTime() - lastNotifiedAt.getTime() <
        this.deps.config.webhookDebounceMs;
    await this.watches.updateOne({
      filter: { id: dbId(watch.id) },
      values: {
        lastMessageNumber:
          Number.isFinite(messageNumber) && messageNumber > 0
            ? messageNumber
            : lastMessageNumber,
        lastNotifiedAt: now,
        ...(resourceState === 'not_exists' ? { status: 'expired' } : {}),
        updatedAt: now,
      },
    });
    if (!debounced) {
      // The notification is a pull signal only; the sync token decides what changed.
      await this.deps.markPending(watch.calendarId);
    }
    return { calendarId: String(watch.calendarId), duplicate: debounced };
  }
}
