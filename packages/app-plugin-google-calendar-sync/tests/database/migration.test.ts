import { fileURLToPath } from 'node:url';

import { describeMigration } from '@nocobase/app-testing/server';

import packageMetadata from '../../package.json' with { type: 'json' };

describeMigration('202612190001_create_google_calendar_sync', {
  sources: [
    {
      packageName: packageMetadata.name,
      directory: fileURLToPath(
        new URL('../../database/migrations', import.meta.url),
      ),
    },
  ],
  up: async ({ expectCollection }) => {
    await expectCollection('googleCalendarAccounts').toHaveField('userId', {
      type: 'string',
      nullable: false,
      length: 64,
    });
    await expectCollection('googleCalendarAccounts').toHaveField(
      'encryptedRefreshToken',
      { type: 'text', nullable: true },
    );
    await expectCollection('googleCalendarAccounts').toHaveIndex(
      ['userId', 'email'],
      { unique: true },
    );

    await expectCollection('googleCalendarOAuthStates').toHaveIndex(
      ['stateHash'],
      { unique: true },
    );

    await expectCollection('googleCalendarCalendars').toHaveIndex(
      ['accountId', 'providerCalendarId'],
      { unique: true },
    );
    await expectCollection('googleCalendarCalendars').toHaveForeignKey(
      ['accountId'],
      'googleCalendarAccounts',
    );

    await expectCollection('googleCalendarEvents').toHaveField(
      'providerEventId',
      { type: 'string', nullable: false, length: 255 },
    );
    await expectCollection('googleCalendarEvents').toHaveIndex(
      ['accountId', 'calendarId', 'providerEventId'],
      { unique: true },
    );

    await expectCollection('googleCalendarEventMappings').toHaveIndex(
      ['eventId', 'targetType', 'targetId'],
      { unique: true },
    );
    await expectCollection('googleCalendarEventMappings').toHaveForeignKey(
      ['eventId'],
      'googleCalendarEvents',
    );

    await expectCollection('googleCalendarSyncStates').toHaveField(
      'nextSyncToken',
      { type: 'text', nullable: true },
    );
    await expectCollection('googleCalendarSyncStates').toHaveIndex(
      ['calendarId'],
      { unique: true },
    );

    await expectCollection('googleCalendarWatchChannels').toHaveIndex(
      ['channelId'],
      { unique: true },
    );
  },
  down: async ({ expectCollection }) => {
    for (const collection of [
      'googleCalendarWatchChannels',
      'googleCalendarSyncStates',
      'googleCalendarEventMappings',
      'googleCalendarEvents',
      'googleCalendarCalendars',
      'googleCalendarOAuthStates',
      'googleCalendarAccounts',
    ]) {
      await expectCollection(collection).not.toExist();
    }
  },
});
