import type { Application } from '@nocobase/app-server/application';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { agentsToken } from '@nocobase/app-plugin-agents/server/tokens';
import {
  knowledgeAccessToken,
  type KnowledgeAccessResolver,
} from '@nocobase/app-plugin-knowledge/server/tokens';
import type { AgentActionOption } from '@nocobase/app-plugin-agents/shared/agents';
import { databaseManagerToken } from '@nocobase/db';
import {
  LifecycleRuntime,
  createRepositoryLifecycleStore,
} from '@nocobase/lifecycle';
import {
  ServiceProvider,
  createServiceToken,
} from '@nocobase/service-provider';
import {
  companyResource,
  contactResource,
  opportunityResource,
  taskResource,
} from '../crm-resources.js';
import { opportunityLifecycle } from '../lifecycles/opportunity.js';

/** The single app-wide lifecycle runtime used by the CRM routes. */
export const crmLifecycleRuntimeToken = createServiceToken<LifecycleRuntime>(
  'app/crm-lifecycle-runtime',
);

const COLLECTIONS = [
  { name: 'crmCompanies', title: 'Companies' },
  { name: 'crmContacts', title: 'Contacts' },
  { name: 'crmOpportunities', title: 'Opportunities' },
  { name: 'crmTasks', title: 'Tasks' },
] as const;

/**
 * The application's single Knowledge space. The Knowledge plugin keeps no spaces of its own: without this binding
 * no space exists and nothing can be read or written. Holders of the built-in root permission set manage it;
 * everyone else gets no access.
 */
function createCrmKnowledgeAccess(
  container: Application['container'],
): KnowledgeAccessResolver {
  const NONE = {
    read: false,
    propose: false,
    edit: false,
    manage: false,
  } as const;
  const FULL = { read: true, propose: true, edit: true, manage: true } as const;
  const accessFor = async (userId: string) => {
    try {
      const database = container.resolve(databaseManagerToken);
      const row = await database
        .connection()
        .query.selectFrom('authorizationPermissionSetAssignments')
        .select('id')
        .where('subjectType', '=', 'user')
        .where('subjectId', '=', String(userId))
        .where('permissionSetKey', '=', 'root')
        .executeTakeFirst();
      return row !== undefined ? FULL : NONE;
    } catch (error) {
      console.error('[knowledge-access] root lookup failed', error);
      return NONE;
    }
  };
  return {
    space: (space) =>
      space.scope === 'crm'
        ? { scope: 'crm', scopeId: space.scopeId ?? '' }
        : null,
    inherits: () => [],
    forReader: (reader) => ({
      access: async () => accessFor(reader.userId),
      directory: async () =>
        (await accessFor(reader.userId)).read
          ? [
              {
                scope: 'crm',
                scopeId: '',
                title: 'CRM Knowledge',
                access: FULL,
              },
            ]
          : [],
    }),
    title: async () => 'CRM Knowledge',
    names: async () => new Map(),
  };
}

const AGENT_ACTIONS: readonly AgentActionOption[] = (
  ['companies', 'contacts', 'opportunities', 'tasks'] as const
).flatMap((entity) =>
  (['view', 'create', 'edit', 'delete'] as const).map((action) => ({
    key: `crm.${entity}/${action}`,
    group: `crm.${entity}`,
    groupTitle: { key: `CRM ${entity}`, ns: '' },
    title: { key: `${action} ${entity}`, ns: '' },
    description: { key: `${action} CRM ${entity} records`, ns: '' },
    defaultOn: true,
  })),
);

export default class CrmProvider extends ServiceProvider<Application> {
  readonly name = 'app/crm';
  private releaseAgentActions?: () => void;

  override register(): void {
    this.app.container.singleton(knowledgeAccessToken, () =>
      createCrmKnowledgeAccess(this.app.container),
    );
    this.app.container.singleton(crmLifecycleRuntimeToken, () => {
      const database = this.app.container.resolve(databaseManagerToken);
      const runtime = new LifecycleRuntime({
        store: createRepositoryLifecycleStore(database),
      });
      runtime.register(opportunityLifecycle);
      return runtime;
    });
  }

  override async boot(): Promise<void> {
    if (!this.app.container.has(authorizationToken)) return;
    const authz = this.app.container.resolve(authorizationToken);

    for (const collection of COLLECTIONS) {
      authz.database.collections.add(collection);
    }

    const references = [
      authz.compositeResources.define(companyResource),
      authz.compositeResources.define(contactResource),
      authz.compositeResources.define(opportunityResource),
      authz.compositeResources.define(taskResource),
    ];

    authz.ui.sections.add({ name: 'crm', title: 'CRM', parent: 'business' });
    for (const reference of references) {
      authz.ui.place(reference, { section: 'crm' });
    }

    if (this.app.container.has(agentsToken)) {
      const agents = this.app.container.resolve(agentsToken);
      this.releaseAgentActions = agents.actions.provide(() => AGENT_ACTIONS);
    }
  }

  override async shutdown(): Promise<void> {
    this.releaseAgentActions?.();
    this.releaseAgentActions = undefined;
  }
}
