import databaseExplorerRoutes from './pages/settings/database-explorer/routes.js';
import {
  Building2,
  Brain,
  ShieldCheck,
  Home,
  Inbox,
  ListTodo,
  Scale,
  Target,
  Users,
} from 'lucide-react';
import personalSettingsRoutes from './pages/me/routes.js';
import workflowSettingsRoutes from './pages/settings/workflows/routes.js';
import settingsShellRoutes from './pages/settings/shell-routes.js';
import {
  defineAppRoutes,
  type AppClientRouteContribution,
} from '@nocobase/app-client/plugins';

const appRoutes: AppClientRouteContribution = defineAppRoutes([
  {
    // Every signed-in user reaches the landing page. `authz: 'skip'` takes it out of page authorization entirely, so
    // no permission change can leave a user signed in with nowhere to land.
    authz: 'skip',
    auth: 'required',
    componentLoader: () => import('./pages/home/index.js'),
    name: 'home',
    navigation: { title: 'navigation.home', icon: Home },
    path: '/',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/login.js'),
    name: 'login',
    path: '/login',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/register.js'),
    name: 'register',
    path: '/register',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/forgot-password.js'),
    name: 'forgot-password',
    path: '/forgot-password',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/reset-password.js'),
    name: 'reset-password',
    path: '/reset-password',
  },
  {
    // Where a command line's sign-in sends the person to approve it (`pages/auth/device.tsx`). Optional rather than
    // required so it renders outside the shell, like the sign-in pages; the page sends a guest to sign in and back.
    auth: 'optional',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/device.js'),
    name: 'device',
    path: '/device',
  },
  {
    // The review queue is the leads workspace filtered to leads that still
    // need a human decision, so the two entries never show different data.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/inbox.js'),
    name: 'crmInbox',
    navigation: { title: 'navigation.crmInbox', icon: Inbox },
    path: '/crm/inbox',
  },
  {
    // CRM pages. The CRM API endpoints enforce authorization on every request; page visibility follows the
    // signed-in session, like the home page.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/leads-inbox.js'),
    name: 'crmLeads',
    navigation: { title: 'navigation.crmLeads', icon: Users },
    path: '/crm/leads',
    children: [
      {
        authz: 'skip',
        componentLoader: () => import('./pages/crm/lead-create.js'),
        name: 'crmLeadCreate',
        path: 'new',
        presentation: { kind: 'dialog', title: 'crm.leads.newTitle' },
      },
      {
        authz: 'skip',
        componentLoader: () => import('./pages/crm/lead-detail.js'),
        name: 'crmLeadDetail',
        path: ':leadId',
        presentation: { kind: 'drawer', title: 'crm.leads.title' },
        children: [
          {
            authz: 'skip',
            componentLoader: () => import('./pages/crm/lead-labels.js'),
            name: 'crmLeadLabels',
            path: 'edit-labels',
            presentation: {
              kind: 'dialog',
              title: 'crm.leads.editTitle',
            },
          },
          {
            authz: 'skip',
            componentLoader: () => import('./pages/crm/lead-task-create.js'),
            name: 'crmLeadTaskCreate',
            path: 'create-task',
            presentation: {
              kind: 'dialog',
              title: 'crm.leads.createTask',
            },
          },
          {
            authz: 'skip',
            componentLoader: () => import('./pages/crm/lead-task-link.js'),
            name: 'crmLeadTaskLink',
            path: 'link-task',
            presentation: {
              kind: 'dialog',
              title: 'crm.leads.linkTask',
            },
          },
        ],
      },
    ],
  },
  {
    // One Clients entry gathering the organization and person directories.
    // The group has no page of its own; each child keeps its own absolute path.
    auth: 'required',
    name: 'crmClients',
    navigation: { title: 'navigation.crmClients', icon: Building2 },
    children: [
      {
        auth: 'required',
        authz: 'skip',
        componentLoader: () => import('./pages/crm/companies.js'),
        name: 'crmCompanies',
        navigation: { title: 'navigation.crmCompanies', icon: Building2 },
        path: '/crm/companies',
      },
      {
        auth: 'required',
        authz: 'skip',
        componentLoader: () => import('./pages/crm/contacts.js'),
        name: 'crmContacts',
        navigation: { title: 'navigation.crmContacts', icon: Users },
        path: '/crm/contacts',
      },
      {
        auth: 'required',
        authz: 'skip',
        componentLoader: () => import('./pages/crm/company-business-context.js'),
        name: 'crmCompanyBusinessContext',
        navigation: { title: 'navigation.crmCompanyBusinessContext', icon: Brain },
        path: '/crm/company-context',
      },
      {
        auth: 'required',
        authz: {
          resource: { type: 'settings', id: 'crmContactPrivateData.access' },
          action: 'read',
        },
        componentLoader: () => import('./pages/crm/private-data.js'),
        name: 'crmPrivateData',
        navigation: { title: 'navigation.crmPrivateData', icon: ShieldCheck },
        path: '/crm/private-data',
      },
    ],
  },
  {
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/matters.js'),
    name: 'crmMatters',
    navigation: { title: 'navigation.crmMatters', icon: Scale },
    path: '/crm/matters',
  },
  {
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/opportunities.js'),
    name: 'crmOpportunities',
    layout: 'fullWidth',
    navigation: { title: 'navigation.crmOpportunities', icon: Target },
    path: '/crm/opportunities',
    children: [
      {
        auth: 'required',
        authz: 'skip',
        componentLoader: () => import('./pages/crm/opportunity-preview.js'),
        name: 'crmOpportunityPreview',
        path: ':id/drawer',
        presentation: {
          kind: 'drawer',
          title: 'crm.opportunities.preview',
        },
      },
    ],
  },
  {
    // The Customer 360 profile of a company or a person. It is a detail page of
    // the Client Identity, so it has no sidebar entry of its own; lists link
    // into it. The CRM endpoints behind it do their own authorization.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/customer-profile.js'),
    name: 'crmCustomers',
    path: '/crm/customers/:customerType/:customerId',
    children: [
      {
        authz: 'skip',
        componentLoader: () => import('./pages/crm/customer-record.js'),
        name: 'crmCustomerRecord',
        path: 'record/:recordKind/:recordId',
        presentation: { kind: 'drawer', title: 'crm.customers.record' },
      },
    ],
  },
  {
    auth: 'required',
    authz: { resource: { type: 'page', id: 'crm.tasks' }, action: 'access' },
    componentLoader: () => import('./pages/crm/tasks.js'),
    name: 'crmTasks',
    navigation: { title: 'navigation.crmTasks', icon: ListTodo },
    path: '/crm/tasks',
    children: [
      {
        authz: 'skip',
        componentLoader: () => import('./pages/crm/task-time-entry-dialog.js'),
        name: 'crmTaskTimeEntry',
        path: 'time/:taskId',
        presentation: { kind: 'dialog', title: 'crm.tasks.timeOnTask' },
      },
    ],
  },
  {
    // The legal deadline register. Its endpoints enforce the deadline
    // permissions; the page itself is open to every signed-in user, like the
    // other CRM pages.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/legal-deadlines.js'),
    name: 'crmLegalDeadlines',
    navigation: { title: 'navigation.crmLegalDeadlines', icon: Scale },
    path: '/crm/legal-deadlines',
  },
]);

// The System settings shell shows only the modules a viewer may open. The Users and Authorization plugins contribute
// their modules to the same shell as Workflow management and Database Explorer, and `@nocobase/app-plugin-notification`
// adds Messages › Notifications.
export function createApplicationRoutes(): readonly AppClientRouteContribution[] {
  return [
    appRoutes,
    settingsShellRoutes,
    personalSettingsRoutes,
    workflowSettingsRoutes,
    databaseExplorerRoutes,
  ];
}

const routes: readonly AppClientRouteContribution[] = createApplicationRoutes();

export default routes;
