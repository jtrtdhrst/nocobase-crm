import type { PermissionWorkspaceSelection } from '@nocobase/app-plugin-authorization/client/settings';

/**
 * Configure this selection whenever the app adds a business feature. Give each action a localized description,
 * map each page's primary and related objects, and name additional scope slots with registered collection titles.
 * The authorization plugin reads it through its `workspace` option in `client/plugins.ts`; see
 * .agents/skills/nocobase-app-development/references/authorization.md for the role editor example.
 */
export const permissionWorkspaceSelection: PermissionWorkspaceSelection = {
  business: [
    {
      type: 'composite',
      id: 'crm.companies',
      actions: ['view'],
      actionDescriptions: {
        view: { key: 'crm.permissions.companies.view' },
      },
    },
    {
      type: 'composite',
      id: 'crm.contacts',
      actions: ['view'],
      actionDescriptions: {
        view: { key: 'crm.permissions.contacts.view' },
      },
      scopeTitles: {
        crmContacts: { key: 'crm.contacts.title' },
      },
    },
    {
      type: 'composite',
      id: 'crm.opportunities',
      actions: ['view', 'create'],
      actionDescriptions: {
        view: { key: 'crm.permissions.opportunities.view' },
        create: { key: 'crm.permissions.opportunities.create' },
      },
      scopeTitles: {
        crmOpportunities: { key: 'crm.opportunities.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmClientRelationships: { key: 'crm.clientRelationships.title' },
      },
      hiddenActionScopes: {
        create: ['opportunities'],
      },
    },
    {
      type: 'composite',
      id: 'crm.projects',
      actions: ['view', 'create', 'edit'],
      actionDescriptions: {
        view: { key: 'crm.permissions.projects.view' },
        create: { key: 'crm.permissions.projects.create' },
        edit: { key: 'crm.permissions.projects.edit' },
      },
      scopeTitles: {
        crmProjects: { key: 'crm.projects.title' },
        crmOpportunities: { key: 'crm.opportunities.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmTasks: { key: 'crm.tasks.title' },
      },
      hiddenActionScopes: {
        create: ['projects'],
      },
    },
    {
      type: 'composite',
      id: 'crm.leads',
      actions: [
        'view',
        'viewRelated',
        'create',
        'edit',
        'convert',
        'linkTask',
        'linkMatter',
      ],
      actionDescriptions: {
        view: { key: 'crm.permissions.leads.view' },
        viewRelated: { key: 'crm.permissions.leads.viewRelated' },
        create: { key: 'crm.permissions.leads.create' },
        edit: { key: 'crm.permissions.leads.edit' },
        convert: { key: 'crm.permissions.leads.convert' },
        linkTask: { key: 'crm.permissions.leads.linkTask' },
        linkMatter: { key: 'crm.permissions.leads.linkMatter' },
      },
      scopeTitles: {
        crmLeads: { key: 'crm.leads.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmClientRelationships: { key: 'crm.clientRelationships.title' },
        crmMatters: { key: 'crm.matters.title' },
        crmTasks: { key: 'crm.tasks.title' },
      },
      hiddenActionScopes: {
        create: ['leads'],
        linkTask: ['leads'],
        linkMatter: ['leads'],
      },
    },
    {
      type: 'composite',
      id: 'crm.tasks',
      actions: ['view', 'create', 'edit', 'delete', 'trackTime', 'schedule'],
      actionDescriptions: {
        view: { key: 'crm.permissions.tasks.view' },
        create: { key: 'crm.permissions.tasks.create' },
        edit: { key: 'crm.permissions.tasks.edit' },
        delete: { key: 'crm.permissions.tasks.delete' },
        trackTime: { key: 'crm.permissions.tasks.trackTime' },
        schedule: { key: 'crm.permissions.tasks.schedule' },
      },
      scopeTitles: {
        crmTasks: { key: 'crm.tasks.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmOpportunities: { key: 'crm.opportunities.title' },
        crmProjects: { key: 'crm.projects.title' },
        crmTaskTimeEntries: { key: 'crm.tasks.timeEntries' },
        crmTaskScheduleBlocks: { key: 'crm.planner.scheduleBlocks' },
      },
      hiddenActionScopes: {
        create: ['tasks'],
        trackTime: ['timeEntries'],
        schedule: ['scheduleBlocks'],
      },
    },
    {
      type: 'composite',
      id: 'crm.customers',
      actions: ['view', 'create', 'edit', 'delete'],
      actionDescriptions: {
        view: { key: 'crm.permissions.customers.view' },
        create: { key: 'crm.permissions.customers.create' },
        edit: { key: 'crm.permissions.customers.edit' },
        delete: { key: 'crm.permissions.customers.delete' },
      },
      scopeTitles: {
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmOpportunities: { key: 'crm.opportunities.title' },
        crmLeads: { key: 'crm.leads.title' },
        crmTasks: { key: 'crm.tasks.title' },
        crmTaskTimeEntries: { key: 'crm.tasks.timeEntries' },
        crmNotes: { key: 'crm.customers.notesAndDecisions' },
        crmMatters: { key: 'crm.customers.matters' },
        crmAttachments: { key: 'crm.customers.attachments' },
        lifecycleTransitions: { key: 'crm.customers.stageHistory' },
      },
    },
    {
      type: 'composite',
      id: 'crm.legalDeadlines',
      actions: ['view', 'create', 'edit', 'delete'],
      actionDescriptions: {
        view: { key: 'crm.permissions.legalDeadlines.view' },
        create: { key: 'crm.permissions.legalDeadlines.create' },
        edit: { key: 'crm.permissions.legalDeadlines.edit' },
        delete: { key: 'crm.permissions.legalDeadlines.delete' },
      },
      scopeTitles: {
        crmLegalDeadlines: { key: 'crm.legalDeadlines.title' },
        crmLegalCases: { key: 'crm.legalDeadlines.case' },
        crmLegalDeadlineEvents: { key: 'crm.legalDeadlines.history' },
      },
      hiddenActionScopes: {
        create: ['deadlines'],
      },
    },
    {
      type: 'composite',
      id: 'crm.clientRelationships',
      actions: ['view', 'create', 'edit', 'delete'],
      actionDescriptions: {
        view: { key: 'crm.permissions.clientRelationships.view' },
        create: { key: 'crm.permissions.clientRelationships.create' },
        edit: { key: 'crm.permissions.clientRelationships.edit' },
        delete: { key: 'crm.permissions.clientRelationships.delete' },
      },
      scopeTitles: {
        crmClientRelationships: { key: 'crm.clientRelationships.title' },
        crmLeads: { key: 'crm.leads.title' },
        crmOpportunities: { key: 'crm.opportunities.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
      },
      hiddenActionScopes: {
        create: ['clientRelationships'],
      },
    },
    {
      type: 'composite',
      id: 'crm.companyEmailMigration',
      actions: ['view', 'resolve'],
      actionDescriptions: {
        view: { key: 'crm.permissions.companyEmailMigration.view' },
        resolve: { key: 'crm.permissions.companyEmailMigration.resolve' },
      },
      scopeTitles: {
        crmCompanyEmailMigrationReview: {
          key: 'crm.companyEmailMigration.title',
        },
        crmContacts: { key: 'crm.contacts.title' },
      },
    },
    {
      type: 'composite',
      id: 'crm.matters',
      actions: ['view', 'create', 'edit', 'delete'],
      actionDescriptions: {
        view: { key: 'crm.permissions.matters.view' },
        create: { key: 'crm.permissions.matters.create' },
        edit: { key: 'crm.permissions.matters.edit' },
        delete: { key: 'crm.permissions.matters.delete' },
      },
      scopeTitles: {
        crmMatters: { key: 'crm.matters.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmLeads: { key: 'crm.leads.title' },
        crmOpportunities: { key: 'crm.opportunities.title' },
      },
      hiddenActionScopes: {
        create: ['matters'],
        edit: ['matters'],
      },
    },
  ],
  pages: {
    crmLeads: {
      primary: ['crm.leads'],
      related: [
        'crm.companies',
        'crm.contacts',
        'crm.tasks',
        'crm.clientRelationships',
        'crm.matters',
      ],
    },
    crmMatters: {
      primary: ['crm.matters'],
      related: [
        'crm.companies',
        'crm.contacts',
        'crm.leads',
        'crm.opportunities',
      ],
    },
    crmOpportunities: {
      primary: ['crm.opportunities'],
      related: [
        'crm.companies',
        'crm.contacts',
        'crm.tasks',
        'crm.clientRelationships',
        'crm.matters',
      ],
    },
    crmTasks: {
      primary: ['crm.tasks'],
      related: ['crm.companies', 'crm.opportunities', 'crm.projects'],
    },
    crmProjects: {
      primary: ['crm.projects'],
      related: ['crm.opportunities', 'crm.tasks'],
    },
  },
};
