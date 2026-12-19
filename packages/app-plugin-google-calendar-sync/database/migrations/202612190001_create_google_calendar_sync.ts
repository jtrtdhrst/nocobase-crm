import { defineMigration, type MigrationDefinition } from '@nocobase/db';

/**
 * Tables owned by the Google Calendar Sync plugin: connected Google accounts,
 * one-time OAuth states, selected calendars, the provider event mirror,
 * explicit event-to-domain mappings, per-calendar sync checkpoints and watch
 * channels. Provider credentials are stored encrypted; no table holds a
 * plaintext Google token.
 */
const migration: MigrationDefinition = defineMigration({
  name: '202612190001_create_google_calendar_sync',

  async up({ builder }) {
    await builder.createCollection('googleCalendarAccounts', (collection) => {
      collection.increments('id');
      collection.string('userId', { length: 64, nullable: false });
      collection.string('email', { length: 255, nullable: false });
      collection.string('googleSubject', { length: 255, nullable: true });
      collection.text('encryptedRefreshToken', { nullable: true });
      collection.text('encryptedAccessToken', { nullable: true });
      collection.datetimeTz('accessTokenExpiresAt', { nullable: true });
      collection.text('grantedScopes', { nullable: true });
      collection.string('status', { length: 32, nullable: false });
      collection.string('lastErrorCode', { length: 64, nullable: true });
      collection.datetime('createdAt', { nullable: false });
      collection.datetime('updatedAt', { nullable: false });
      collection.unique(['userId', 'email'], {
        name: 'uq_google_calendar_accounts_user_email',
      });
      collection.index('userId', {
        name: 'ix_google_calendar_accounts_user',
      });
    });

    await builder.createCollection(
      'googleCalendarOAuthStates',
      (collection) => {
        collection.increments('id');
        collection.string('stateHash', { length: 64, nullable: false });
        collection.string('userId', { length: 64, nullable: false });
        collection.string('accountId', { length: 64, nullable: true });
        collection.string('redirectUri', { length: 512, nullable: true });
        collection.datetimeTz('expiresAt', { nullable: false });
        collection.datetime('createdAt', { nullable: false });
        collection.unique(['stateHash'], {
          name: 'uq_google_calendar_oauth_states_hash',
        });
        collection.index('userId', {
          name: 'ix_google_calendar_oauth_states_user',
        });
      },
    );

    await builder.createCollection('googleCalendarCalendars', (collection) => {
      collection.increments('id');
      collection.bigInt('accountId').notNull();
      collection.string('userId', { length: 64, nullable: false });
      collection.string('providerCalendarId', { length: 255, nullable: false });
      collection.string('summary', { length: 255, nullable: true });
      collection.string('timeZone', { length: 64, nullable: true });
      collection.string('accessRole', { length: 32, nullable: false });
      collection.boolean('selected', { nullable: false });
      collection.boolean('enabled', { nullable: false });
      collection.boolean('defaultWritable', { nullable: false });
      collection.datetime('createdAt', { nullable: false });
      collection.datetime('updatedAt', { nullable: false });
      collection.foreignKey('accountId', {
        references: { collection: 'googleCalendarAccounts', fields: ['id'] },
        name: 'fk_google_calendar_calendars_account',
      });
      collection.unique(['accountId', 'providerCalendarId'], {
        name: 'uq_google_calendar_calendars_identity',
      });
      collection.index('userId', {
        name: 'ix_google_calendar_calendars_user',
      });
    });

    await builder.createCollection('googleCalendarEvents', (collection) => {
      collection.increments('id');
      collection.bigInt('accountId').notNull();
      collection.bigInt('calendarId').notNull();
      collection.string('userId', { length: 64, nullable: false });
      collection.string('providerEventId', { length: 255, nullable: false });
      collection.string('providerRecurringEventId', {
        length: 255,
        nullable: true,
      });
      collection.string('providerEtag', { length: 255, nullable: true });
      collection.string('providerStatus', { length: 32, nullable: false });
      collection.datetimeTz('providerUpdatedAt', { nullable: true });
      collection.text('summary', { nullable: true });
      collection.text('description', { nullable: true });
      collection.text('location', { nullable: true });
      collection.datetimeTz('startAt', { nullable: true });
      collection.datetimeTz('endAt', { nullable: true });
      collection.string('startDate', { length: 10, nullable: true });
      collection.string('endDate', { length: 10, nullable: true });
      collection.boolean('allDay', { nullable: false });
      collection.string('timeZone', { length: 64, nullable: true });
      collection.json('recurrence', { nullable: true });
      collection.json('attendees', { nullable: true });
      collection.string('visibility', { length: 32, nullable: true });
      collection.string('transparency', { length: 32, nullable: true });
      collection.boolean('deleted', { nullable: false });
      collection.string('lastSyncDirection', { length: 16, nullable: true });
      collection.datetimeTz('lastSyncedAt', { nullable: true });
      collection.datetime('createdAt', { nullable: false });
      collection.datetime('updatedAt', { nullable: false });
      collection.foreignKey('accountId', {
        references: { collection: 'googleCalendarAccounts', fields: ['id'] },
        name: 'fk_google_calendar_events_account',
      });
      collection.foreignKey('calendarId', {
        references: { collection: 'googleCalendarCalendars', fields: ['id'] },
        name: 'fk_google_calendar_events_calendar',
      });
      collection.unique(['accountId', 'calendarId', 'providerEventId'], {
        name: 'uq_google_calendar_events_provider_identity',
      });
      collection.index('userId', {
        name: 'ix_google_calendar_events_user',
      });
      collection.index('calendarId', {
        name: 'ix_google_calendar_events_calendar',
      });
    });

    await builder.createCollection(
      'googleCalendarEventMappings',
      (collection) => {
        collection.increments('id');
        collection.string('userId', { length: 64, nullable: false });
        collection.bigInt('eventId').notNull();
        collection.string('targetType', { length: 32, nullable: false });
        collection.string('targetId', { length: 64, nullable: false });
        collection.string('localKey', { length: 64, nullable: false });
        collection.string('providerEventId', { length: 255, nullable: true });
        collection.string('providerEtag', { length: 255, nullable: true });
        collection.string('localVersion', { length: 64, nullable: false });
        collection.string('syncDirection', { length: 16, nullable: false });
        collection.string('conflictState', { length: 32, nullable: false });
        collection.json('conflictPayload', { nullable: true });
        collection.datetime('createdAt', { nullable: false });
        collection.datetime('updatedAt', { nullable: false });
        collection.foreignKey('eventId', {
          references: { collection: 'googleCalendarEvents', fields: ['id'] },
          name: 'fk_google_calendar_mappings_event',
        });
        collection.unique(['eventId', 'targetType', 'targetId'], {
          name: 'uq_google_calendar_mappings_target',
        });
        collection.unique(['localKey'], {
          name: 'uq_google_calendar_mappings_local_key',
        });
        collection.index(['targetType', 'targetId'], {
          name: 'ix_google_calendar_mappings_target',
        });
        collection.index('userId', {
          name: 'ix_google_calendar_mappings_user',
        });
      },
    );

    await builder.createCollection('googleCalendarSyncStates', (collection) => {
      collection.increments('id');
      collection.bigInt('calendarId').notNull();
      collection.text('nextSyncToken', { nullable: true });
      collection.text('pendingSyncToken', { nullable: true });
      collection.string('pageToken', { length: 255, nullable: true });
      collection.json('checkpoint', { nullable: true });
      collection.string('status', { length: 32, nullable: false });
      collection.datetimeTz('lastFullSyncAt', { nullable: true });
      collection.datetimeTz('lastIncrementalSyncAt', { nullable: true });
      collection.datetimeTz('lastAttemptAt', { nullable: true });
      collection.string('lastError', { length: 128, nullable: true });
      collection.integer('retryCount', { nullable: false });
      collection.datetimeTz('nextRetryAt', { nullable: true });
      collection.datetime('createdAt', { nullable: false });
      collection.datetime('updatedAt', { nullable: false });
      collection.foreignKey('calendarId', {
        references: { collection: 'googleCalendarCalendars', fields: ['id'] },
        name: 'fk_google_calendar_sync_states_calendar',
      });
      collection.unique(['calendarId'], {
        name: 'uq_google_calendar_sync_states_calendar',
      });
    });

    await builder.createCollection(
      'googleCalendarWatchChannels',
      (collection) => {
        collection.increments('id');
        collection.bigInt('accountId').notNull();
        collection.bigInt('calendarId').notNull();
        collection.string('channelId', { length: 255, nullable: false });
        collection.string('resourceId', { length: 255, nullable: true });
        collection.string('channelTokenHash', { length: 64, nullable: false });
        collection.string('status', { length: 32, nullable: false });
        collection.bigInt('lastMessageNumber').nullable();
        collection.datetimeTz('lastNotifiedAt', { nullable: true });
        collection.datetimeTz('expiresAt', { nullable: false });
        collection.datetimeTz('renewedAt', { nullable: true });
        collection.datetime('createdAt', { nullable: false });
        collection.datetime('updatedAt', { nullable: false });
        collection.foreignKey('accountId', {
          references: { collection: 'googleCalendarAccounts', fields: ['id'] },
          name: 'fk_google_calendar_watch_account',
        });
        collection.foreignKey('calendarId', {
          references: { collection: 'googleCalendarCalendars', fields: ['id'] },
          name: 'fk_google_calendar_watch_calendar',
        });
        collection.unique(['channelId'], {
          name: 'uq_google_calendar_watch_channel',
        });
        collection.index('calendarId', {
          name: 'ix_google_calendar_watch_calendar',
        });
      },
    );
  },

  async down({ builder }) {
    await builder.dropCollection('googleCalendarWatchChannels');
    await builder.dropCollection('googleCalendarSyncStates');
    await builder.dropCollection('googleCalendarEventMappings');
    await builder.dropCollection('googleCalendarEvents');
    await builder.dropCollection('googleCalendarCalendars');
    await builder.dropCollection('googleCalendarOAuthStates');
    await builder.dropCollection('googleCalendarAccounts');
  },
});

export default migration;
