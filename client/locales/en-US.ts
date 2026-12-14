import fileUi from '../extensions/nocobase-file-component-ui/locales/en-US.js';
import type { LocaleResource } from '@nocobase/i18n';

import systemEnUS from './system/en-US.js';

const enUS = {
  // The template's own copy: the shell, the sign-in pages, shared components and the homepage. Keep it in
  // `./system/` so a template upgrade can replace it without touching the application's copy below.
  ...systemEnUS,
  ...fileUi,
  // The application's copy goes here, one group per feature. A shared group such as `navigation` is extended by
  // spreading the system one first, `navigation: { ...systemEnUS.navigation, orders: 'Orders' }`, since a group
  // written here replaces the system group of the same name rather than merging with it.
  navigation: {
    ...systemEnUS.navigation,
    crmCompanies: 'Companies',
    crmContacts: 'Contacts',
    crmOpportunities: 'Opportunities',
    crmTasks: 'Tasks',
  },
  'status.saving': 'Saving…',
  crm: {
    actions: 'Actions',
    actionsFor: 'Actions for {{subject}}',
    required: 'This field is required.',
    cancel: 'Cancel',
    create: 'Create',
    view: 'View',
    edit: 'Edit',
    save: 'Save',
    failed: 'The request failed. Please try again.',
    companies: {
      title: 'Companies',
      new: 'New company',
      name: 'Name',
      industry: 'Industry',
      email: 'Email',
      phone: 'Phone',
      website: 'Website',
      address: 'Address',
    },
    contacts: {
      title: 'Contacts',
      new: 'New contact',
      name: 'Name',
      firstName: 'First name',
      lastName: 'Last name',
      email: 'Email',
      phone: 'Phone',
      jobTitle: 'Job title',
      company: 'Company',
    },
    opportunities: {
      title: 'Opportunities',
      description:
        'Track active deals and move them through the sales pipeline.',
      new: 'New opportunity',
      dealTitle: 'Title',
      amount: 'Amount',
      currency: 'Currency',
      company: 'Company',
      contact: 'Contact',
      stage: 'Stage',
      owner: 'Owner',
      advance: 'Advance',
      lose: 'Lose',
      viewList: 'List',
      viewKanban: 'Kanban',
      kanbanEmpty: 'No opportunities in this stage',
      preview: 'Opportunity preview',
      previewGone: 'This opportunity is no longer available.',
      previewDenied: 'Your role cannot view this opportunity.',
      previewExpired: 'Your session has expired. Sign in again.',
      previewFailed: 'Unable to load this opportunity.',
      retry: 'Retry',
      loading: 'Loading opportunity…',
      overview: 'Overview',
      activities: 'Activities',
      activitiesDenied:
        'Your role cannot view activities for this opportunity.',
      activitiesFailed: 'Unable to load activities.',
      activitiesEmpty: 'No activities have been added yet.',
      focus: 'Focus',
      focusEmpty: 'No scheduled activities.',
      activityHistory: 'Activity: {{subject}}',
      activityScheduledFor: 'Scheduled for {{date}}',
      activityScheduleDate: 'Date',
      activityScheduleTime: 'Time',
      activityChooseDate: 'Choose a date',
      activityClearDate: 'Clear date',
      activityScheduleIncomplete: 'Choose both a date and a time.',
      history: 'History',
      historyEmpty: 'No history is available.',
      historyCreated: 'Opportunity opened in {{stage}}.',
      historyChanged: 'Moved from {{from}} to {{to}}.',
      advanceTo: 'Advance to {{stage}}',
      stageAdvanced: 'Opportunity advanced to {{stage}}.',
      stageAdvanceFailed:
        'Unable to advance this opportunity. Refresh and try again.',
      saving: 'Saving…',
      activitySubject: 'Activity',
      activityDescription: 'Description',
      addActivity: 'Add activity',
      activityCreated: 'Activity added.',
      activityUncertain:
        'The result is uncertain. Retry with the same activity details.',
      activityDenied: 'Your role cannot add activities to this opportunity.',
      activitySubjectTooLong: 'Use 255 characters or fewer.',
      activityDescriptionTooLong: 'Use 5,000 characters or fewer.',
      stageMoveBlocked:
        'This opportunity cannot move to that stage. Opportunities only move forward through the pipeline, or to Lost.',
    },
    permissions: {
      companies: {
        view: 'Read companies available to CRM tasks.',
      },
      opportunities: {
        view: 'Read opportunities available to CRM tasks.',
      },
      tasks: {
        view: 'Read tasks within the selected scope.',
        create: 'Create tasks and choose related companies and opportunities.',
        edit: 'Edit task details and move tasks between statuses.',
        delete: 'Delete tasks within the selected scope.',
        trackTime: 'Record time entries for tasks within the selected scope.',
      },
    },
    tasks: {
      title: 'Tasks',
      new: 'New task',
      subject: 'Subject',
      description: 'Description',
      dueAt: 'Due date',
      status: 'Status',
      company: 'Company',
      opportunity: 'Opportunity',
      viewList: 'List',
      viewKanban: 'Kanban',
      kanbanEmpty: 'No tasks in this status',
      trackedTime: 'Tracked time',
      statusUpdateFailed: 'Task status could not be updated.',
      addTime: 'Add time',
      timeEntryTitle: 'Log time',
      timeEntryDescription: 'Record time spent on this task.',
      timeOnTask: 'Time on this task',
      trackedTimeTotal: 'Tracked time total',
      recordedBy: 'Recorded by',
      currentUser: 'Current user',
      otherUser: 'Another team member',
      duration: 'Duration',
      durationPlaceholder: 'Enter time (e.g. 3h 20m) or start timer',
      invalidDuration: 'Enter a duration such as 3h 20m.',
      invalidRange: 'The end time must be after the start time.',
      startTimer: 'Start timer',
      stopTimer: 'Stop timer',
      timeElapsed: '{{duration}} elapsed',
      date: 'Date',
      startTime: 'Start',
      endTime: 'End',
      note: 'Notes',
      notePlaceholder: 'Add a note',
      tags: 'Tags',
      tagsPlaceholder: 'Add tags, separated by commas',
      timeEntries: 'Recent time entries',
      noTimeEntries: 'No time entries yet',
      noNote: 'No note',
      endsNextDay: 'Ends on {{date}}',
      saveTimeEntry: 'Save time',
      timeEntrySaveFailed:
        'Time could not be saved. Your entry is still here; try again.',
      timeEntryUnavailable: 'Time tracking is not available for this task.',
      timeEntriesLoadFailed: 'Time entries could not be loaded.',
      retry: 'Try again',
      hourShort: '{{count}}h',
      minuteShort: '{{count}}m',
      secondShort: '{{count}}s',
    },
    stage: {
      new: 'New',
      qualified: 'Qualified',
      proposal: 'Proposal',
      negotiation: 'Negotiation',
      won: 'Won',
      lost: 'Lost',
    },
    status: {
      open: 'Open',
      in_progress: 'In progress',
      done: 'Done',
      completed: 'Completed',
      cancelled: 'Cancelled',
    },
  },
};

/**
 * The shape every locale of this application follows, derived from the English wording above.
 *
 * Anything a plugin does not translate falls back to this namespace, so a term defined here is reused everywhere
 * without each plugin repeating it.
 */
export type AppResource = LocaleResource<typeof enUS>;

export default enUS;
