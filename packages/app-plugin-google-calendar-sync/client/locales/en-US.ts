import type { LocaleResource } from '@nocobase/i18n';

const enUS = {
  googleCalendar: {
    settings: {
      title: 'Google Calendar',
      description:
        'Connect Google accounts, choose the calendars the Planner shows, and follow synchronization.',
    },
    calendar: {
      title: 'Calendar',
      description:
        'Google events and CRM tasks in one place. Google events are read-only unless they are mapped to a task you own.',
    },
    accounts: 'Connected accounts',
    noAccounts: 'No Google account is connected yet.',
    connect: 'Connect Google account',
    reconnect: 'Reconnect',
    disconnect: 'Disconnect',
    disconnectConfirm:
      'Disconnect this Google account? Its calendars stop syncing and its stored credentials are removed. Google events and CRM tasks are kept.',
    calendars: 'Calendars',
    noCalendars: 'Connect an account to list its calendars.',
    showInPlanner: 'Show in Planner',
    syncNow: 'Sync now',
    defaultWritable: 'Default for new events',
    readOnly: 'Read-only',
    writable: 'Writable',
    status: 'Synchronization',
    lastSync: 'Last sync',
    never: 'Never',
    watchUntil: 'Push channel until',
    retryAt: 'Next retry',
    pending: 'Pending',
    syncStarted: 'Synchronized {{count}} events.',
    notConfigured:
      'Google Calendar is not configured on this server. An administrator must set GOOGLE_CALENDAR_CLIENT_ID, GOOGLE_CALENDAR_CLIENT_SECRET and GOOGLE_CALENDAR_REDIRECT_URI.',
    connectedNotice: 'The Google account was connected.',
    connectFailed: 'The Google connection did not complete: {{reason}}',
    loadFailed: 'Unable to load Google Calendar settings.',
    busy: 'Working…',
    accessRole: 'Access',
    accountStatus: 'Status',
    scopes: 'Granted access',
    events: 'Google events',
    noEvents: 'No Google events in this range.',
    newEvent: 'New event',
    createEvent: 'Create event',
    cancel: 'Cancel',
    summary: 'Title',
    start: 'Starts',
    end: 'Ends',
    location: 'Location',
    description: 'Description',
    linkTask: 'Link a CRM task (optional)',
    noTaskLink: 'Do not link a task',
    allDay: 'All day',
    mappedTask: 'Linked task',
    unmapped: 'No task linked',
    unmap: 'Unlink',
    pushTask: 'Push task to Google',
    mapToTask: 'Link task',
    taskPushed: 'The task was pushed to Google.',
    eventCreated: 'The event was created.',
    eventDeleted:
      'The event was deleted in Google. The linked CRM task was kept.',
    deleteEvent: 'Delete in Google',
    deleteConfirm:
      'Delete this event in Google? The linked CRM task is not deleted.',
    range: 'Showing the next 30 days',
    loadEventsFailed: 'Unable to load calendar events.',
    noWritableCalendar:
      'Choose a writable calendar in Google Calendar settings first.',
    conflict: 'This event has an unresolved conflict.',
    acceptGoogle: 'Accept Google version',
    keepMine: 'Keep mine',
    providerDeleted: 'This Google event was deleted; its CRM task was kept.',
  },
};

export type GoogleCalendarSyncClientResource = LocaleResource<typeof enUS>;

export default enUS;
