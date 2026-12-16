import type { Application } from '@nocobase/app-server/application';
import { notificationTemplateRegistryToken } from '@nocobase/app-plugin-notification/server';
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
];

export default class CrmProvider extends ServiceProvider<Application> {
  readonly name = 'app/crm';
  private releaseAgentActions?: () => void;
  private releaseMailLeadTemplate?: () => void;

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
    if (this.app.container.has(notificationTemplateRegistryToken)) {
      this.releaseMailLeadTemplate = this.app.container
        .resolve(notificationTemplateRegistryToken)
        .register({
          id: 'crm.mail-lead-captured',
          contributor: 'nocobase-crm',
          category: 'Leads',
          name: 'Mail captured as lead',
          trigger: 'A Mail message is captured as a CRM lead.',
          recipients: 'The mailbox owner who captured the message.',
          businessRule: 'A captured mail lead is ready for human qualification.',
          locales: ['en-US'],
          languagePolicy: 'English',
          variables: [{ name: 'title', description: 'Lead subject' }],
          channels: { 'in-app': 'required' },
          content: ({ data }) => {
            const title = typeof data.title === 'string' ? data.title : 'Untitled';
            return {
              title: 'Review new lead',
              body: `Mail captured: ${title}`,
            };
          },
          sample: { title: 'Request for a quotation' },
        });
    }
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
    this.releaseMailLeadTemplate?.();
    this.releaseMailLeadTemplate = undefined;
    this.releaseAgentActions?.();
    this.releaseAgentActions = undefined;
  }
}
