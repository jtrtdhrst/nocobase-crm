import type { Application } from '@nocobase/app-server/application';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { agentsToken } from '@nocobase/app-plugin-agents/server/tokens';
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
  clientRelationshipResource,
  companyResource,
  contactResource,
  leadResource,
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
  { name: 'crmLeads', title: 'Leads' },
  { name: 'crmClientRelationships', title: 'Client relationships' },
  { name: 'crmTasks', title: 'Tasks' },
  { name: 'crmTaskTimeEntries', title: 'Task time entries' },
] as const;

const AGENT_ACTIONS: readonly AgentActionOption[] = [
  ...(['companies', 'contacts', 'opportunities', 'tasks'] as const).flatMap(
    (entity) =>
      (['view', 'create', 'edit', 'delete'] as const).map((action) => ({
        key: `crm.${entity}/${action}`,
        group: `crm.${entity}`,
        groupTitle: { key: `CRM ${entity}`, ns: '' },
        title: { key: `${action} ${entity}`, ns: '' },
        description: { key: `${action} CRM ${entity} records`, ns: '' },
        defaultOn: true,
      })),
  ),
  {
    key: 'crm.leads/view',
    group: 'crm.leads',
    groupTitle: { key: 'CRM leads', ns: '' },
    title: { key: 'view leads', ns: '' },
    description: { key: 'read CRM lead records', ns: '' },
    defaultOn: true,
  },
  {
    key: 'crm.clientRelationships/view',
    group: 'crm.clientRelationships',
    groupTitle: { key: 'CRM client relationships', ns: '' },
    title: { key: 'view client relationships', ns: '' },
    description: { key: 'read CRM client relationship records', ns: '' },
    defaultOn: true,
  },
];

export default class CrmProvider extends ServiceProvider<Application> {
  readonly name = 'app/crm';
  private releaseAgentActions?: () => void;

  override register(): void {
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
      authz.compositeResources.define(leadResource),
      authz.compositeResources.define(clientRelationshipResource),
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
