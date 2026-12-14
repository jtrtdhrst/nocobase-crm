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
      id: 'crm.opportunities',
      actions: ['view'],
      actionDescriptions: {
        view: { key: 'crm.permissions.opportunities.view' },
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
        crmOpportunities: { key: 'crm.opportunities.title' },
        crmTaskTimeEntries: { key: 'crm.tasks.timeEntries' },
      },
      hiddenActionScopes: {
        create: ['tasks'],
        trackTime: ['timeEntries'],
      },
    },
  ],
  pages: {
    crmTasks: {
      primary: ['crm.tasks'],
      related: ['crm.companies', 'crm.opportunities'],
    },
  },
};
