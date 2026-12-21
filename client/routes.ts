import databaseExplorerRoutes from './pages/settings/database-explorer/routes.js';
import {
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  CalendarDays,
  Contact,
  Home,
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
    // Kept only so old bookmarks and links keep working: the inbox is a view of
    // the leads workspace now, with no separate navigation entry.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/inbox.js'),
    name: 'crmInbox',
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
        navigation: { title: 'navigation.crmContacts', icon: Contact },
        path: '/crm/contacts',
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
    // Delivery projects. Each one is opened from a won opportunity, so the
    // page has no create action of its own; it lists them and opens details.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/projects.js'),
    name: 'crmProjects',
    navigation: { title: 'navigation.crmProjects', icon: BriefcaseBusiness },
    path: '/crm/projects',
    children: [
      {
        auth: 'required',
        authz: 'skip',
        componentLoader: () => import('./pages/crm/project-preview.js'),
        name: 'crmProjectPreview',
        path: ':id/drawer',
        presentation: { kind: 'drawer', title: 'crm.projects.preview' },
      },
    ],
  },
  {
    // One delivery project, opened from a won opportunity in the company
    // preview. Kept alongside the Projects module: this is the full-page
    // destination the company relationship action navigates to.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/project-detail.js'),
    name: 'crmProjectDetail',
    path: '/crm/projects/:projectId',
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
  },
  {
    // The legal deadline register. Its endpoints enforce the deadline
    // permissions; the page itself is open to every signed-in user, like the
    // other CRM pages.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/crm/legal-deadlines.js'),
    name: 'crmLegalDeadlines',
    navigation: { title: 'navigation.crmLegalDeadlines', icon: CalendarClock },
    path: '/crm/legal-deadlines',
  },
  {
    // The Planner plans the existing CRM tasks: a backlog beside a week
    // grid, with private `crmTaskScheduleBlocks` records scheduled into it.
    // It is a first-class page but takes no main digit, so More lists it
    // after the entries that were already there.
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/planner/index.js'),
    name: 'planner',
    navigation: { title: 'navigation.planner', icon: CalendarDays },
    path: '/planner',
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
