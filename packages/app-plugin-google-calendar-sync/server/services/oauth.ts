import { createHash, randomBytes } from 'node:crypto';

import type { DatabaseManager } from '@nocobase/db';

import type { GoogleCalendarSyncConfig } from '../config.js';
import { isGoogleCalendarConfigured } from '../config.js';
import {
  GoogleCalendarSyncError,
  type Clock,
  type SecretCipher,
} from '../tokens.js';
import type {
  GoogleCalendarClient,
  GoogleCalendarListEntry,
  GoogleTokenResponse,
} from './google-client.js';
import {
  asDate,
  dbId,
  type AccountRow,
  type CalendarRow,
  type OAuthStateRow,
} from './rows.js';

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

export interface GoogleOAuthServiceDeps {
  database: DatabaseManager;
  client: GoogleCalendarClient;
  cipher: SecretCipher;
  config: GoogleCalendarSyncConfig;
  clock: Clock;
}

/**
 * Server-side OAuth code flow and token custody. Tokens are sealed before they
 * reach the database and are never part of a return value that a route can
 * serialize.
 */
export class GoogleOAuthService {
  public constructor(private readonly deps: GoogleOAuthServiceDeps) {}

  private get accounts() {
    return this.deps.database.repository<AccountRow>('googleCalendarAccounts');
  }

  private get states() {
    return this.deps.database.repository<OAuthStateRow>(
      'googleCalendarOAuthStates',
    );
  }

  private get calendars() {
    return this.deps.database.repository<CalendarRow>(
      'googleCalendarCalendars',
    );
  }

  public configured(): boolean {
    return isGoogleCalendarConfigured(this.deps.config);
  }

  public requireConfigured(): void {
    if (!this.configured()) {
      throw new GoogleCalendarSyncError(
        'NOT_CONFIGURED',
        'Google Calendar connection is not configured on this server.',
      );
    }
    if (!this.deps.cipher.ready) {
      throw new GoogleCalendarSyncError(
        'ENCRYPTION_UNAVAILABLE',
        'The server secret key is not configured, so Google credentials cannot be stored.',
      );
    }
  }

  /** Creates a one-time state row and returns Google's consent URL. */
  public async startAuthorization(input: {
    userId: string;
    accountId?: string;
  }): Promise<{ authorizationUrl: string; state: string }> {
    this.requireConfigured();
    if (input.accountId) {
      await this.findOwnedAccount(input.userId, input.accountId);
    }
    const now = this.deps.clock();
    const state = randomBytes(32).toString('base64url');
    await this.states.createOne({
      values: {
        stateHash: sha256(state),
        userId: input.userId,
        accountId: input.accountId ?? null,
        redirectUri: this.deps.config.redirectUri,
        expiresAt: new Date(now.getTime() + this.deps.config.stateTtlMs),
        createdAt: now,
      },
    });
    const authorizationUrl = this.deps.client.buildAuthorizationUrl({
      state,
      scopes: this.deps.config.scopes,
      redirectUri: this.deps.config.redirectUri,
      // Consent is forced so Google always returns a refresh token, including on reconnect.
      prompt: 'consent',
    });
    return { authorizationUrl, state };
  }

  /**
   * Consumes the state exactly once, exchanges the code and stores the account.
   * The state row is the CSRF boundary: the callback trusts its userId, not a
   * browser-supplied one.
   */
  public async completeAuthorization(input: {
    state: string;
    code: string;
  }): Promise<{ accountId: string; email: string; redirectPath: string }> {
    this.requireConfigured();
    const now = this.deps.clock();
    const stateRow = await this.states.findOne({
      filter: { stateHash: sha256(input.state) },
    });
    const expiresAt = asDate(stateRow?.expiresAt);
    if (!stateRow || !expiresAt || expiresAt.getTime() <= now.getTime()) {
      throw new GoogleCalendarSyncError(
        'OAUTH_STATE_INVALID',
        'This Google connection request is invalid, expired or already used. Start again.',
      );
    }
    // Deleting the one-time row is the atomic consume: a replay finds nothing.
    let consumed: { deleted?: boolean };
    try {
      consumed = await this.states.deleteOne({
        filter: { id: dbId(stateRow.id) },
      });
    } catch {
      consumed = {};
    }
    if (!consumed.deleted) {
      throw new GoogleCalendarSyncError(
        'OAUTH_STATE_INVALID',
        'This Google connection request was already used. Start again.',
      );
    }

    const redirectUri = stateRow.redirectUri ?? this.deps.config.redirectUri;
    const token = await this.deps.client.exchangeAuthorizationCode(
      input.code,
      redirectUri,
    );
    const calendarEntries = await this.deps.client.listCalendars(
      token.access_token,
    );
    const primary =
      calendarEntries.find((entry) => entry.primary) ?? calendarEntries[0];
    const email = primary?.id ?? 'google-account';

    const account = await this.upsertAccount({
      userId: stateRow.userId,
      accountId: stateRow.accountId,
      email,
      token,
      now,
    });
    await this.upsertCalendars(account, calendarEntries, now);
    return {
      accountId: String(account.id),
      email: account.email,
      redirectPath: this.deps.config.settingsPath,
    };
  }

  public async disconnect(userId: string, accountId: string): Promise<void> {
    const account = await this.findOwnedAccount(userId, accountId);
    const refreshToken = account.encryptedRefreshToken
      ? this.deps.cipher.open(account.encryptedRefreshToken)
      : null;
    if (refreshToken) {
      // Best effort: a token Google already forgot must not block disconnect.
      try {
        await this.deps.client.revokeToken(refreshToken);
      } catch {
        // The stored credential is neutralized below regardless.
      }
    }
    const now = this.deps.clock();
    await this.accounts.updateOne({
      filter: { id: dbId(account.id) },
      values: {
        encryptedRefreshToken: null,
        encryptedAccessToken: null,
        accessTokenExpiresAt: null,
        status: 'disconnected',
        lastErrorCode: null,
        updatedAt: now,
      },
    });
    await this.calendars.updateMany({
      filter: { accountId: dbId(account.id) },
      values: { enabled: false, selected: false, updatedAt: now },
    });
  }

  /** Returns a live access token, refreshing and re-sealing it when needed. */
  public async accessToken(account: AccountRow): Promise<string> {
    this.requireConfigured();
    const now = this.deps.clock();
    const expiresAt = asDate(account.accessTokenExpiresAt);
    if (
      account.encryptedAccessToken &&
      expiresAt &&
      expiresAt.getTime() > now.getTime() + 60_000
    ) {
      return this.deps.cipher.open(account.encryptedAccessToken);
    }
    if (!account.encryptedRefreshToken) {
      throw new GoogleCalendarSyncError(
        'REAUTH_REQUIRED',
        'The Google account must be reconnected.',
      );
    }
    const refreshToken = this.deps.cipher.open(account.encryptedRefreshToken);
    let token: GoogleTokenResponse;
    try {
      token = await this.deps.client.refreshAccessToken(refreshToken);
    } catch {
      await this.markAccountError(account, 'REFRESH_FAILED');
      throw new GoogleCalendarSyncError(
        'REAUTH_REQUIRED',
        'Google refused the stored credential; reconnect the account.',
      );
    }
    await this.accounts.updateOne({
      filter: { id: dbId(account.id) },
      values: {
        encryptedAccessToken: this.deps.cipher.seal(token.access_token),
        accessTokenExpiresAt: new Date(
          now.getTime() + (token.expires_in ?? 3600) * 1000,
        ),
        // Google may rotate the refresh token; keep the newest one.
        ...(token.refresh_token
          ? {
              encryptedRefreshToken: this.deps.cipher.seal(token.refresh_token),
            }
          : {}),
        status: 'connected',
        lastErrorCode: null,
        updatedAt: now,
      },
    });
    return token.access_token;
  }

  public async findOwnedAccount(
    userId: string,
    accountId: string,
  ): Promise<AccountRow> {
    const account = await this.accounts.findOne({
      filter: { id: dbId(accountId) },
    });
    if (!account || account.userId !== userId) {
      throw new GoogleCalendarSyncError(
        'ACCOUNT_NOT_FOUND',
        'Google account not found.',
      );
    }
    return account;
  }

  public async markAccountError(
    account: AccountRow,
    code: string,
  ): Promise<void> {
    await this.accounts.updateOne({
      filter: { id: dbId(account.id) },
      values: {
        lastErrorCode: code,
        status: 'error',
        updatedAt: this.deps.clock(),
      },
    });
  }

  private async upsertAccount(input: {
    userId: string;
    accountId: string | null;
    email: string;
    token: GoogleTokenResponse;
    now: Date;
  }): Promise<AccountRow> {
    const { userId, accountId, email, token, now } = input;
    const existing = accountId
      ? await this.accounts.findOne({ filter: { id: dbId(accountId) } })
      : await this.accounts.findOne({ filter: { userId, email } });
    if (existing && existing.userId !== userId) {
      throw new GoogleCalendarSyncError(
        'ACCOUNT_NOT_FOUND',
        'Google account not found.',
      );
    }
    if (!token.refresh_token && !existing?.encryptedRefreshToken) {
      throw new GoogleCalendarSyncError(
        'REAUTH_REQUIRED',
        'Google did not return an offline credential. Start the connection again.',
      );
    }
    const values = {
      email,
      encryptedAccessToken: this.deps.cipher.seal(token.access_token),
      accessTokenExpiresAt: new Date(
        now.getTime() + (token.expires_in ?? 3600) * 1000,
      ),
      encryptedRefreshToken: token.refresh_token
        ? this.deps.cipher.seal(token.refresh_token)
        : (existing?.encryptedRefreshToken ?? null),
      grantedScopes: token.scope ?? this.deps.config.scopes.join(' '),
      status: 'connected',
      lastErrorCode: null,
      updatedAt: now,
    };
    if (existing) {
      const updated = await this.accounts.updateOne({
        filter: { id: dbId(existing.id) },
        values,
      });
      return updated.record;
    }
    const created = await this.accounts.createOne({
      values: { userId, ...values, createdAt: now },
    });
    return created.record;
  }

  private async upsertCalendars(
    account: AccountRow,
    entries: GoogleCalendarListEntry[],
    now: Date,
  ): Promise<void> {
    const existing = await this.calendars.findMany({
      filter: { accountId: dbId(account.id) },
      limit: 1000,
    });
    const byProviderId = new Map(
      existing.map((calendar) => [calendar.providerCalendarId, calendar]),
    );
    let hasSelected = existing.some((calendar) => calendar.selected);
    for (const entry of entries) {
      if (entry.deleted) continue;
      const current = byProviderId.get(entry.id);
      const writable =
        entry.accessRole === 'owner' || entry.accessRole === 'writer';
      if (current) {
        await this.calendars.updateOne({
          filter: { id: dbId(current.id) },
          values: {
            summary: entry.summary ?? null,
            timeZone: entry.timeZone ?? null,
            accessRole: entry.accessRole,
            // A calendar that became read-only cannot stay the writable default.
            defaultWritable: writable ? current.defaultWritable : false,
            updatedAt: now,
          },
        });
        continue;
      }
      const selectByDefault = entry.primary === true || !hasSelected;
      if (selectByDefault) hasSelected = true;
      await this.calendars.createOne({
        values: {
          accountId: dbId(account.id),
          userId: account.userId,
          providerCalendarId: entry.id,
          summary: entry.summary ?? null,
          timeZone: entry.timeZone ?? null,
          accessRole: entry.accessRole,
          selected: selectByDefault,
          enabled: selectByDefault,
          defaultWritable: writable && entry.primary === true,
          createdAt: now,
          updatedAt: now,
        },
      });
    }
  }
}
