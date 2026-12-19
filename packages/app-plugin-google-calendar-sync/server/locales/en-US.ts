import type { LocaleResource } from '@nocobase/i18n';

const enUS = {
  'error.notConfigured':
    'Google Calendar connection is not configured on this server.',
  'error.reauthRequired': 'Reconnect the Google account.',
  'error.conflict':
    'The Google event and its mapped record both changed. Resolve the conflict first.',
};

export type GoogleCalendarSyncResource = LocaleResource<typeof enUS>;

export default enUS;
