import type { Application } from '@nocobase/app-server/application';
import { agentsToken } from '@nocobase/app-plugin-agents/server/tokens';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { ServiceProvider } from '@nocobase/service-provider';

/**
 * The business actions the application's commands name (`x-cli.action`), each with the permission that grants it.
 * The command line offers a command only to a caller holding its action, so an action listed here is offered to
 * exactly those its permission admits; add an entry when a command this application registers names a new one.
 */
const CLI_ACTIONS: Readonly<
  Record<
    string,
    { readonly resource: { type: string; id: string }; readonly action: string }
  >
> = {
  // The Users plugin's user scope commands (`user scope types`, `candidates`, `resolve`): Users · View.
  'user/read': { resource: { type: 'user', id: '*' }, action: 'read' },
  'crm.companies/view': {
    resource: { type: 'composite', id: 'crm.companies' },
    action: 'view',
  },
  'crm.companies/create': {
    resource: { type: 'composite', id: 'crm.companies' },
    action: 'create',
  },
  'crm.companies/edit': {
    resource: { type: 'composite', id: 'crm.companies' },
    action: 'edit',
  },
  'crm.companies/delete': {
    resource: { type: 'composite', id: 'crm.companies' },
    action: 'delete',
  },
  'crm.contacts/view': {
    resource: { type: 'composite', id: 'crm.contacts' },
    action: 'view',
  },
  'crm.contacts/create': {
    resource: { type: 'composite', id: 'crm.contacts' },
    action: 'create',
  },
  'crm.contacts/edit': {
    resource: { type: 'composite', id: 'crm.contacts' },
    action: 'edit',
  },
  'crm.contacts/delete': {
    resource: { type: 'composite', id: 'crm.contacts' },
    action: 'delete',
  },
  'crm.opportunities/view': {
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'view',
  },
  'crm.opportunities/create': {
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'create',
  },
  'crm.opportunities/edit': {
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'edit',
  },
  'crm.opportunities/delete': {
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'delete',
  },
  'crm.tasks/view': {
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'view',
  },
  'crm.tasks/create': {
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  },
  'crm.tasks/edit': {
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'edit',
  },
  'crm.tasks/delete': {
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'delete',
  },
};
const CRM_ACTION_KEYS = new Set(
  Object.keys(CLI_ACTIONS).filter((key) => key.startsWith('crm.')),
);

/**
 * Tells the agents plugin which business actions a command-line caller holds (`gate.set`), from that person's own
 * permissions and the scope of the API key they call with. A runner named Action receives only CRM actions, limited
 * to the waking person's CRM permissions; other runners never receive CRM actions.
 */
export default class CliActionGateProvider extends ServiceProvider<Application> {
  public readonly name = 'app/cli-action-gate';
  private release?: () => void;

  public override boot(): Promise<void> {
    const { container } = this.app;
    // A composition without the agents or authorization plugin has no command line to gate.
    if (!container.has(agentsToken) || !container.has(authorizationToken))
      return Promise.resolve();
    const authorization = container.resolve(authorizationToken);
    this.release = container.resolve(agentsToken).gate.set({
      async allowed(identity) {
        const principal = { type: 'user', id: identity.userId };
        const subjects = [
          { type: 'authenticated', id: '*' },
          ...(await authorization.subjects.resolveFor(principal)),
        ];
        const access = authorization.for({
          principal,
          subjects,
          ...(identity.keyScope ? { keyScope: identity.keyScope } : {}),
        });
        const isActionRun =
          identity.kind === 'run' && identity.agent?.name === 'Action';
        const configured =
          identity.kind === 'run' && !isActionRun
            ? new Set(identity.agent?.actions ?? [])
            : undefined;
        const held = new Set<string>();
        for (const [key, request] of Object.entries(CLI_ACTIONS)) {
          if (isActionRun && !CRM_ACTION_KEYS.has(key)) continue;
          if (configured && !configured.has(key)) continue;
          if (identity.kind === 'run' && !isActionRun && CRM_ACTION_KEYS.has(key))
            continue;
          if (await access.can(request)) held.add(key);
        }
        return held;
      },
    });
    return Promise.resolve();
  }

  public override shutdown(): Promise<void> {
    this.release?.();
    this.release = undefined;
    return Promise.resolve();
  }
}
