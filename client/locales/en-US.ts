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
  crm: {
    actions: 'Actions',
    actionsFor: 'Actions for {{name}}',
    cancel: 'Cancel',
    create: 'Create',
    view: 'View',
    edit: 'Edit',
    save: 'Save',
    failed: 'The request failed. Please try again.',
    validation: {
      required: 'This field is required.',
    },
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
      new: 'New opportunity',
      dealTitle: 'Title',
      amount: 'Amount',
      currency: 'Currency',
      company: 'Company',
      contact: 'Contact',
      stage: 'Stage',
      advance: 'Advance',
      lose: 'Lose',
      viewList: 'List',
      viewKanban: 'Kanban',
      kanbanEmpty: 'No opportunities in this stage',
      stageMoveBlocked:
        'This opportunity cannot move to that stage. Opportunities only move forward through the pipeline, or to Lost.',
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
