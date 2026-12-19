import path from 'node:path';

import type { DatabaseManager, MigrationSource } from '@nocobase/db';

import {
  loadGoogleCalendarSyncConfig,
  type GoogleCalendarSyncConfig,
} from '../../server/config.js';
import { DefaultGoogleCalendarSyncService } from '../../server/services/google-calendar-sync.js';
import type { AccountRow, CalendarRow } from '../../server/services/rows.js';
import { FakeGoogleClient } from './fake-google.js';

/** This plugin's migrations, plus the CRM migration that owns crmTasks. */
export const migrationSources: readonly MigrationSource[] = [
  {
    packageName: 'nocobase-crm',
    directory: path.resolve(
      import.meta.dirname,
      '../../../../database/main/migrations',
    ),
  },
  {
    packageName: '@nocobase/app-plugin-google-calendar-sync',
    directory: path.resolve(
      import.meta.dirname,
      '../../database/migrations',
    ),
  },
];

export interface TestClock {
  now: Date;
  advance(milliseconds: number): void;
}

export interface Harness {
  readonly service: DefaultGoogleCalendarSyncService;
  readonly google: FakeGoogleClient;
  readonly clock: TestClock;
  readonly config: GoogleCalendarSyncConfig;
  readonly database: DatabaseManager;
  readonly cipher: {
    ready: boolean;
    seal(plaintext: string): string;
    open(sealed: string): string;
  };
}

export function testConfig(
  overrides: Partial<GoogleCalendarSyncConfig> = {},
): GoogleCalendarSyncConfig {
  return {
    ...loadGoogleCalendarSyncConfig({
      GOOGLE_CALENDAR_CLIENT_ID: 'test-client',
      GOOGLE_CALENDAR_CLIENT_SECRET: 'test-secret',
      GOOGLE_CALENDAR_REDIRECT_URI:
        'https://app.example.test/api/googleCalendarSync/oauth/callback',
      GOOGLE_CALENDAR_WEBHOOK_BASE_URL: 'https://app.example.test',
      GOOGLE_CALENDAR_SYNC_INTERVAL_MS: '60000',
      GOOGLE_CALENDAR_WATCH_RENEW_BEFORE_MS: '3600000',
      GOOGLE_CALENDAR_RETRY_BASE_MS: '1000',
      GOOGLE_CALENDAR_RETRY_MAX_MS: '8000',
      GOOGLE_CALENDAR_WEBHOOK_DEBOUNCE_MS: '5000',
    }),
    ...overrides,
  };
}

/** A reversible test cipher: only test values pass through it, never a real credential. */
export function testCipher(): Harness['cipher'] {
  return {
    ready: true,
    seal: (plaintext) => `sealed:${plaintext}`,
    open: (sealed) => {
      if (!sealed.startsWith('sealed:')) throw new Error('not sealed');
      return sealed.slice('sealed:'.length);
    },
  };
}

export function createHarness(
  database: DatabaseManager,
  options: { config?: Partial<GoogleCalendarSyncConfig> } = {},
): Harness {
  const google = new FakeGoogleClient();
  const clock: TestClock = {
    now: new Date('2026-12-19T10:00:00.000Z'),
    advance(milliseconds) {
      this.now = new Date(this.now.getTime() + milliseconds);
    },
  };
  const config = testConfig(options.config);
  const cipher = testCipher();
  const service = new DefaultGoogleCalendarSyncService({
    database,
    client: google,
    config,
    clock: () => clock.now,
    cipher,
  });
  return { service, google, clock, config, database, cipher };
}

export async function createAccount(
  harness: Harness,
  overrides: { userId?: string; email?: string } = {},
): Promise<AccountRow> {
  const { database, cipher, clock } = harness;
  const now = clock.now;
  const account = await database
    .repository<AccountRow>('googleCalendarAccounts')
    .createOne({
      values: {
        userId: overrides.userId ?? 'user-1',
        email: overrides.email ?? 'primary@example.test',
        googleSubject: null,
        encryptedRefreshToken: cipher.seal('refresh-token'),
        encryptedAccessToken: cipher.seal('access-token'),
        accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
        grantedScopes:
          'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        status: 'connected',
        lastErrorCode: null,
        createdAt: now,
        updatedAt: now,
      },
    });
  return account.record;
}

export async function createCalendar(
  harness: Harness,
  account: AccountRow,
  overrides: Partial<CalendarRow> = {},
): Promise<CalendarRow> {
  const { database, clock } = harness;
  const now = clock.now;
  const calendar = await database
    .repository<CalendarRow>('googleCalendarCalendars')
    .createOne({
      values: {
        accountId: account.id,
        userId: account.userId,
        providerCalendarId: 'primary@example.test',
        summary: 'Primary',
        timeZone: 'Europe/Warsaw',
        accessRole: 'owner',
        selected: true,
        enabled: true,
        defaultWritable: true,
        createdAt: now,
        updatedAt: now,
        ...overrides,
      },
    });
  return calendar.record;
}

export function googleEvent(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    etag: `etag-${id}-1`,
    status: 'confirmed',
    updated: '2026-12-19T09:00:00.000Z',
    summary: `Event ${id}`,
    description: `Description ${id}`,
    location: 'Warsaw',
    start: { dateTime: '2026-12-20T09:00:00+01:00', timeZone: 'Europe/Warsaw' },
    end: { dateTime: '2026-12-20T10:00:00+01:00', timeZone: 'Europe/Warsaw' },
    ...overrides,
  };
}
