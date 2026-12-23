import {
  authorizationPages,
  registeredPluginRoutes,
} from '../helpers/plugin-routes.js';
import {
  resolveAppClientContributions,
  type AppClientRegisteredRoute,
  type AppClientRouteComponentLoader,
} from '@nocobase/app-client/plugins';
import { describe, expect, it } from 'vitest';

import applicationRoutes from '../../client/routes.ts';

describe('app client routes', () => {
  it('keeps the landing page and the authentication pages', () => {
    // The authentication plugin and this application have to agree on these paths: it sends an unknown visitor to
    // /login, sends a signed-in user who opens a guest page back to /, and mails a reset link to /reset-password,
    // while the sign-in form links to /register and /forgot-password. Only their presence is asserted, so a page the
    // application adds is not a defect. Whether these four are guest pages is not checked here either: app-client
    // refuses any route that claims one of those paths without `auth: 'guest'`.
    expect(pagePaths(resolveRoutes().routes)).toEqual(
      expect.arrayContaining([
        '/',
        '/login',
        '/register',
        '/forgot-password',
        '/reset-password',
        // The page `deviceAuthorization()`'s verificationUri names, where a CLI's sign-in is approved.
        '/device',
      ]),
    );
  });

  it('keeps workflow and process pages in System settings in a fresh application', () => {
    const processPages = pagePaths(resolveRoutes().routes).filter((path) =>
      /\/(?:workflows|processes)(?:\/|$)/.test(path),
    );
    expect(processPages).toEqual([
      '/settings/workflows/definitions',
      '/settings/workflows/executions',
    ]);
  });

  it('loads every page component', async () => {
    const resolved = resolveRoutes();
    const loaders = componentLoadersIn(resolved.routes);
    // The tree above is filtered by loader, so an empty list would make the loop below pass without loading
    // anything at all.
    expect(loaders).not.toHaveLength(0);

    for (const componentLoader of loaders) {
      // The registered loader is already the wrapped one, so awaiting it holds every page to the contract that its
      // module default-exports a component. A page that moved or lost its default export fails here.
      await expect(componentLoader()).resolves.toMatchObject({
        default: expect.any(Function),
      });
    }
  });

  it('keeps the opportunity preview and the leads workspace child routes', () => {
    const paths = pagePaths(resolveRoutes().routes);
    expect(paths).toContain('/crm/opportunities/:id/drawer');
    expect(paths).toContain('/crm/leads');
    expect(paths).toContain('/crm/leads/:leadId');
    expect(paths).toContain('/crm/inbox');
    expect(paths).toContain('/crm/matters');
  });

  it('pins the page authorization of every signed-in page', () => {
    // A stored page grant records the page's `authz` resource id (`authorizedAs`), not its route `name`: changing an
    // id is a data change that has to migrate the grants that reference it, not a refactor — so changing this list
    // deliberately is the point. A new page that requires sign-in adds an entry here, because a page that checks
    // access is a new grant somebody has to be given.
    const resolved = resolveRoutes();

    // The landing page opted out of page authorization, so they are reachable by every signed-in user.
    expect(pageAuthorizations(resolved.routes)).toEqual([
      { name: 'home', authorizedAs: null },
      { name: 'crmInbox', authorizedAs: null },
      { name: 'crmLeads', authorizedAs: null },
      { name: 'crmLeadCreate', authorizedAs: null },
      { name: 'crmLeadDetail', authorizedAs: null },
      { name: 'crmLeadLabels', authorizedAs: null },
      { name: 'crmLeadTaskCreate', authorizedAs: null },
      { name: 'crmLeadTaskLink', authorizedAs: null },
      { name: 'crmCompanies', authorizedAs: null },
      { name: 'crmContacts', authorizedAs: null },
      { name: 'crmMatters', authorizedAs: null },
      { name: 'crmOpportunities', authorizedAs: null },
      { name: 'crmOpportunityPreview', authorizedAs: null },
      { name: 'crmProjects', authorizedAs: null },
      { name: 'crmProjectPreview', authorizedAs: null },
      { name: 'crmProjectDetail', authorizedAs: null },
      { name: 'crmCustomers', authorizedAs: null },
      { name: 'crmCustomerRecord', authorizedAs: null },
      { name: 'crmTasks', authorizedAs: 'crm.tasks' },
      { name: 'crmLegalDeadlines', authorizedAs: null },
      { name: 'settingsHome', authorizedAs: null },
      { name: 'settingsUsers', authorizedAs: 'user:*' },
      { name: 'settingsUserCreate', authorizedAs: 'user:*' },
      { name: 'settingsUser', authorizedAs: 'user:*' },
      { name: 'settingsUserEdit', authorizedAs: 'user:*' },
      {
        name: 'settingsRoles',
        authorizedAs: 'settings:authorization.permission-sets',
      },
      {
        name: 'settingsRoleCreate',
        authorizedAs: 'settings:authorization.permission-sets',
      },
      {
        name: 'settingsRoleEdit',
        authorizedAs: 'settings:authorization.permission-sets',
      },
      ...[
        'settingsDefaultAccess',
        'settingsDefaultAccessCreate',
        'settingsDefaultAccessEdit',
      ].map((name) => ({
        name,
        authorizedAs: 'settings:authorization.default-access',
      })),
      // Each kind of data rule opens at its own address, guarded by its own read permission.
      {
        name: 'settingsSharingRules',
        authorizedAs: 'settings:authorization.sharing-rules',
      },
      {
        name: 'settingsRestrictionRules',
        authorizedAs: 'settings:authorization.restriction-rules',
      },
      // Reading anyone's permissions is for an unrestricted role only.
      { name: 'settingsPermissionCheck', authorizedAs: 'unrestricted' },
      {
        name: 'workflowDefinitions',
        authorizedAs: 'settings:workflow-management',
      },
      {
        name: 'workflowExecutions',
        authorizedAs: 'settings:workflow-management',
      },
      { name: 'databaseExplorer', authorizedAs: 'database-explorer' },
      // Personal settings belong to whoever is signed in, so they stay out of page authorization.
      { name: 'personalSettingsHome', authorizedAs: null },
      { name: 'personalAppearance', authorizedAs: null },
    ]);
  });

  it('registers Users, Roles and permissions and database browsing in System settings', async () => {
    expect(
      pagePaths(resolveRoutes().routes).filter((path) =>
        path.startsWith('/settings'),
      ),
    ).toEqual([
      '/settings',
      '/settings/users',
      '/settings/users/create',
      '/settings/users/:userId',
      '/settings/users/:userId/edit',
      '/settings/roles',
      '/settings/roles/create',
      '/settings/roles/:key/edit',
      '/settings/default-access',
      '/settings/default-access/create',
      '/settings/default-access/:key/edit',
      '/settings/sharing-rules',
      '/settings/restriction-rules',
      '/settings/permission-check',
      '/settings/workflows/definitions',
      '/settings/workflows/executions',
      '/settings/database-explorer',
    ]);
    for (const loader of componentLoadersIn(resolveRoutes().routes))
      await expect(loader()).resolves.toMatchObject({
        default: expect.any(Function),
      });
  });

  it('keeps one Leads navigation entry and the Inbox URL as a redirect', () => {
    const routes = applicationRoutes[0].routes;
    const navigationTitles = navigationTitlesIn(routes);
    expect(
      navigationTitles.filter((title) => title === 'navigation.crmLeads'),
    ).toHaveLength(1);
    expect(navigationTitles).not.toContain('navigation.crmInbox');

    const inbox = routes.find((route) => route.name === 'crmInbox');
    expect(inbox?.path).toBe('/crm/inbox');
    expect(inbox?.navigation).toBeUndefined();
  });

  it('gives the detail pages outside the menu their own breadcrumb title', () => {
    // They are reached from a list or a record link, so the trail has no menu page to name
    // them: without a `breadcrumb` title the header would end at their parent.
    const routes = applicationRoutes[0].routes;
    expect(
      Object.fromEntries(
        routes.flatMap((route) =>
          route.breadcrumb ? [[route.name, route.breadcrumb.title]] : [],
        ),
      ),
    ).toMatchObject({
      crmProjectDetail: 'crm.projects.projectTitle',
      crmCustomers: 'crm.customers.title',
    });
  });

  it('leaves the inbox page to the in-app notification plugin', () => {
    // `@nocobase/app-plugin-notification-in-app/client` registers the route `inbox` and the header button.
    expect(
      applicationRoutes[0].routes.find((route) => route.name === 'inbox'),
    ).toBeUndefined();
  });
});

/** This application's own contribution, registered the way the client runtime registers it. */
function resolveRoutes() {
  return resolveAppClientContributions([
    {
      packageName: '@nocobase/app-template-default',
      routes: applicationRoutes,
      source: 'application',
    },
    registeredPluginRoutes('@nocobase/app-plugin-users'),
    authorizationPages(),
  ]);
}

/**
 * The paths of the pages a route tree registers. A menu group names no component, so it carries no path of its own
 * and inherits its parent's — filtering on `componentLoader` is what keeps that inherited path out of the list.
 */
function pagePaths(routes: readonly AppClientRegisteredRoute[]): string[] {
  return routes.flatMap((route) => [
    ...(route.componentLoader ? [route.path] : []),
    ...pagePaths(route.children ?? []),
  ]);
}

interface NavigationRoute {
  readonly navigation?: { readonly title: string };
  readonly children?: readonly NavigationRoute[];
}

/** The navigation titles a route tree declares, at any depth. */
function navigationTitlesIn(routes: readonly NavigationRoute[]): string[] {
  return routes.flatMap((route) => [
    ...(route.navigation ? [route.navigation.title] : []),
    ...navigationTitlesIn(route.children ?? []),
  ]);
}

/** Every page loader in a tree, at any depth. */
function componentLoadersIn(
  routes: readonly AppClientRegisteredRoute[],
): AppClientRouteComponentLoader[] {
  return routes.flatMap((route) => [
    ...(route.componentLoader ? [route.componentLoader] : []),
    ...componentLoadersIn(route.children ?? []),
  ]);
}

/** Page authorization comes directly from the registered tree. */
function pageAuthorizations(
  routes: readonly AppClientRegisteredRoute[],
): { name: string; authorizedAs: string | null }[] {
  return routes.flatMap((route) => [
    ...(route.componentLoader && route.auth === 'required'
      ? [
          {
            name: route.name,
            authorizedAs:
              route.authz === 'skip'
                ? null
                : route.authz === 'unrestricted'
                  ? 'unrestricted'
                  : route.authz.resource.type === 'page'
                    ? route.authz.resource.id
                    : `${route.authz.resource.type}:${route.authz.resource.id}`,
          },
        ]
      : []),
    ...pageAuthorizations(route.children ?? []),
  ]);
}
