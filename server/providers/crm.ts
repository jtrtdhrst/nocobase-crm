import type { Application } from '@nocobase/app-server/application';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { agentsToken } from '@nocobase/app-plugin-agents/server/tokens';
import type { AgentActionOption } from '@nocobase/app-plugin-agents/shared/agents';
import { jobExecutorServiceToken } from '@nocobase/app-server/jobs';
import { loggingToken } from '@nocobase/app-server/logging';
import { databaseManagerToken } from '@nocobase/db';
import {
  LifecycleRuntime,
  createRepositoryLifecycleStore,
} from '@nocobase/lifecycle';
import {
  createLifecycleJobs,
  type LifecycleJobs,
} from '@nocobase/lifecycle/jobs';
import { ServiceProvider, createServiceToken } from '@nocobase/service-provider';
import {
  companyResource,
  contactResource,
  opportunityResource,
  taskResource,
} from '../crm-resources.js';
import { companyVatLifecycle } from '../lifecycles/company-vat.js';
import { opportunityLifecycle } from '../lifecycles/opportunity.js';
import {
  createVatRegistryService,
  vatRegistryToken,
} from './vat-registry.js';

/** The single app-wide lifecycle runtime used by the CRM routes. */
export const crmLifecycleRuntimeToken =
  createServiceToken<LifecycleRuntime>('app/crm-lifecycle-runtime');

const COLLECTIONS = [
  { name: 'crmCompanies', title: 'Companies' },
  { name: 'crmContacts', title: 'Contacts' },
  { name: 'crmOpportunities', title: 'Opportunities' },
  { name: 'crmTasks', title: 'Tasks' },
  { name: 'crmTaskTimeEntries', title: 'Task time entries' },
] as const;

const LIFECYCLE_SETTINGS = [
  {
    id: 'workflow-management',
    title: { key: 'settings.workflows.title', ns: '' },
    actions: [
      { name: 'read', title: { key: 'settings.workflows.read', ns: '' } },
    ],
  },
  {
    id: 'workflow-management-admin',
    title: { key: 'settings.workflows.title', ns: '' },
    actions: [
      { name: 'update', title: { key: 'settings.workflows.admin', ns: '' } },
    ],
  },
] as const;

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
  private jobs?: LifecycleJobs;
  private runtime?: LifecycleRuntime;

  override register(): void {
    this.app.container.singleton(vatRegistryToken, () =>
      createVatRegistryService(),
    );
    this.app.container.singleton(crmLifecycleRuntimeToken, () =>
      this.lifecycleRuntime(),
    );
  }

  override async boot(): Promise<void> {
    if (this.app.container.has(authorizationToken)) {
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

      for (const setting of LIFECYCLE_SETTINGS) authz.settings.add(setting);
      authz.ui.sections.add({
        name: 'crmWorkflowManagement',
        title: { key: 'settings.workflows.title', ns: '' },
        parent: 'automation',
      });
      authz.ui.place(
        { type: 'settings', id: 'workflow-management' },
        { section: 'crmWorkflowManagement' },
      );
      authz.ui.place(
        { type: 'settings', id: 'workflow-management-admin' },
        { section: 'crmWorkflowManagement' },
      );

      if (this.app.container.has(agentsToken)) {
        const agents = this.app.container.resolve(agentsToken);
        this.releaseAgentActions = agents.actions.provide(() => AGENT_ACTIONS);
      }
    }
  }

  override async start(): Promise<void> {
    if (
      !this.app.container.has(databaseManagerToken) ||
      !this.app.container.has(jobExecutorServiceToken)
    )
      return;
    const database = this.app.container.resolve(databaseManagerToken);
    if (!(await database.collections().get('lifecycleEffectRuns'))) {
      this.app.container
        .resolve(loggingToken)
        .getLogger('lifecycle')
        .warn('Lifecycle effects are idle because their collections are not installed.');
      return;
    }
    await this.lifecycleJobs().start(this.lifecycleRuntime());
  }

  override async shutdown(): Promise<void> {
    await this.jobs?.shutdown();
    this.releaseAgentActions?.();
    this.releaseAgentActions = undefined;
  }

  private lifecycleRuntime(): LifecycleRuntime {
    if (this.runtime) return this.runtime;
    const logger = this.app.container.has(loggingToken)
      ? this.app.container.resolve(loggingToken).getLogger('lifecycle')
      : undefined;
    const dispatcher = this.app.container.has(jobExecutorServiceToken)
      ? this.lifecycleJobs()
      : undefined;
    const runtime = new LifecycleRuntime({
      store: createRepositoryLifecycleStore(
        this.app.container.resolve(databaseManagerToken),
      ),
      ...(dispatcher ? { dispatcher } : {}),
      ...(logger
        ? {
            logger: {
              warn: (message, details) => logger.warn({ details }, message),
              error: (message, details) => logger.error({ details }, message),
            },
          }
        : {}),
    });
    runtime.register(opportunityLifecycle);
    runtime.register(companyVatLifecycle, {
      services: { registry: this.app.container.resolve(vatRegistryToken) },
    });
    this.runtime = runtime;
    return runtime;
  }

  private lifecycleJobs(): LifecycleJobs {
    if (this.jobs) return this.jobs;
    const executors = this.app.container.resolve(jobExecutorServiceToken);
    this.jobs = createLifecycleJobs({
      jobs: executors.getJobExecutor('nocobase-crm'),
      schedule: executors.getScheduleExecutor('nocobase-crm'),
      jobName: 'nocobase-crm/lifecycle-effect',
      sweepEveryMs: 60_000,
      onSweep: async () => {
        await this.lifecycleRuntime().prune({
          olderThan: new Date(Date.now() - 7 * 86_400_000),
        });
      },
    });
    return this.jobs;
  }
}
