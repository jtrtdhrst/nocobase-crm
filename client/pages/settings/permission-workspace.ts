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
      id: 'crm.leads',
      actions: ['view', 'viewRelated', 'create', 'edit', 'convert', 'linkTask'],
      actionDescriptions: {
        view: { key: 'crm.permissions.leads.view' },
        viewRelated: { key: 'crm.permissions.leads.viewRelated' },
        create: { key: 'crm.permissions.leads.create' },
        edit: { key: 'crm.permissions.leads.edit' },
        convert: { key: 'crm.permissions.leads.convert' },
        linkTask: { key: 'crm.permissions.leads.linkTask' },
      },
      scopeTitles: {
        crmLeads: { key: 'crm.leads.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmClientRelationships: { key: 'crm.clientRelationships.title' },
        crmTasks: { key: 'crm.tasks.title' },
      },
      hiddenActionScopes: {
        create: ['leads'],
        linkTask: ['leads'],
      },
    },
    {
      type: 'composite',
      id: 'crm.tasks',
      actions: ['view', 'create', 'edit', 'delete', 'trackTime'],
      actionDescriptions: {
        view: { key: 'crm.permissions.tasks.view' },
        create: { key: 'crm.permissions.tasks.create' },
        edit: { key: 'crm.permissions.tasks.edit' },
        delete: { key: 'crm.permissions.tasks.delete' },
        trackTime: { key: 'crm.permissions.tasks.trackTime' },
      },
      scopeTitles: {
        crmTasks: { key: 'crm.tasks.title' },
        crmCompanies: { key: 'crm.companies.title' },
        crmContacts: { key: 'crm.contacts.title' },
        crmOpportunities: { key: 'crm.opportunities.title' },
        crmTaskTimeEntries: { key: 'crm.tasks.timeEntries' },
      },
      hiddenActionScopes: {
        create: ['tasks'],
        trackTime: ['timeEntries'],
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
  ],
  pages: {
    crmOpportunities: {
      primary: ['crm.opportunities', 'crm.leads'],
      related: [
        'crm.companies',
        'crm.contacts',
        'crm.tasks',
        'crm.clientRelationships',
      ],
    },
    crmTasks: {
      primary: ['crm.tasks'],
      related: ['crm.companies', 'crm.opportunities'],
    },
  },
};
