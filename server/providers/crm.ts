import type { Application } from '@nocobase/app-server/application';
import {
  notificationServiceToken,
  notificationTemplateRegistryToken,
} from '@nocobase/app-plugin-notification/server';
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
import {
  ServiceProvider,
  createServiceToken,
} from '@nocobase/service-provider';
import {
  clientRelationshipResource,
  companyEmailMigrationResource,
  companyResource,
  contactResource,
  customerResource,
  leadResource,
  legalDeadlineResource,
  matterResource,
  opportunityResource,
  projectResource,
  taskResource,
} from '../crm-resources.js';
import { companyVatLifecycle } from '../lifecycles/company-vat.js';
import { opportunityLifecycle } from '../lifecycles/opportunity.js';
import type { CrmIntakeConfig } from '../config/crm-intake.js';
import {
  createCrmIntakeService,
  crmIntakeToken,
  pruneIntakeReceipts,
} from './crm-intake.js';
import {
  createCrmIntakeOutbox,
  createCrmIntakeOutboxJob,
  crmIntakeOutboxToken,
  type CrmIntakeOutbox,
} from './crm-intake-outbox.js';
import { createVatRegistryService, vatRegistryToken } from './vat-registry.js';

/** The single app-wide lifecycle runtime used by the CRM routes. */
export const crmLifecycleRuntimeToken = createServiceToken<LifecycleRuntime>(
  'app/crm-lifecycle-runtime',
);

const COLLECTIONS = [
  { name: 'crmCompanies', title: 'Companies' },
  { name: 'crmContacts', title: 'Contacts' },
  { name: 'crmOpportunities', title: 'Opportunities' },
  { name: 'crmProjects', title: 'Projects' },
  { name: 'crmLeads', title: 'Leads' },
  { name: 'crmClientRelationships', title: 'Client relationships' },
  { name: 'crmMatters', title: 'Legal matters' },
  { name: 'crmTasks', title: 'Tasks' },
  { name: 'crmTaskTimeEntries', title: 'Task time entries' },
  { name: 'crmTaskScheduleBlocks', title: 'Task schedule blocks' },
  { name: 'crmNotes', title: 'Customer notes' },
  { name: 'crmMatters', title: 'Legal matters' },
  { name: 'crmAttachments', title: 'Customer attachments' },
  { name: 'lifecycleTransitions', title: 'Lifecycle transitions' },
  { name: 'crmLegalCases', title: 'Legal cases' },
  { name: 'crmLegalDeadlines', title: 'Legal deadlines' },
  {
    name: 'crmLegalDeadlineEvents',
    title: 'Legal deadline status history',
  },
  { name: 'crmCompanySourceSyncs', title: 'Synchronizacje źródeł firm' },
  {
    name: 'crmCompanyFinancialSnapshots',
    title: 'Sprawozdania finansowe firm',
  },
  { name: 'crmCompanyProcurementEvents', title: 'Przetargi i kontrakty firm' },
  {
    name: 'crmCompanyEmailMigrationReview',
    title: 'Company email migration review',
  },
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
  {
    key: 'crm.matters/view',
    group: 'crm.matters',
    groupTitle: { key: 'CRM legal matters', ns: '' },
    title: { key: 'view legal matters', ns: '' },
    description: { key: 'read CRM legal matter records', ns: '' },
    defaultOn: true,
  },
];

export default class CrmProvider extends ServiceProvider<Application> {
  readonly name = 'app/crm';
  private releaseAgentActions?: () => void;
  private releaseMailLeadTemplate?: () => void;
  private releaseLegalIntakeTemplate?: () => void;
  private jobs?: LifecycleJobs;
  private runtime?: LifecycleRuntime;
  private outbox?: CrmIntakeOutbox;

  override register(): void {
    this.app.container.singleton(vatRegistryToken, () =>
      createVatRegistryService({
        // An isolated end-to-end environment may point the registry at its
        // own deterministic stub; production leaves it unset.
        endpoint: process.env.CRM_VAT_REGISTRY_ENDPOINT,
      }),
    );
    this.app.container.singleton(crmLifecycleRuntimeToken, () =>
      this.lifecycleRuntime(),
    );
    this.app.container.singleton(crmIntakeToken, () =>
      createCrmIntakeService({ runtime: this.lifecycleRuntime() }),
    );
    this.app.container.singleton(crmIntakeOutboxToken, () =>
      this.intakeOutbox(),
    );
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
          businessRule:
            'A captured mail lead is ready for human qualification.',
          locales: ['en-US'],
          languagePolicy: 'English',
          variables: [{ name: 'title', description: 'Lead subject' }],
          channels: { 'in-app': 'required' },
          content: ({ data }) => {
            const title =
              typeof data.title === 'string' ? data.title : 'Untitled';
            return {
              title: 'Review new lead',
              body: `Mail captured: ${title}`,
            };
          },
          sample: { title: 'Request for a quotation' },
        });
      this.releaseLegalIntakeTemplate = this.app.container
        .resolve(notificationTemplateRegistryToken)
        .register({
          id: 'crm.legal-intake-received',
          contributor: 'nocobase-crm',
          category: 'Leads',
          name: 'Legal inquiry received',
          trigger: 'A signed external source created a legal inquiry lead.',
          recipients: 'The configured CRM intake owner.',
          businessRule:
            'A new legal inquiry is ready for human qualification; no opportunity is created before that.',
          locales: ['en-US'],
          languagePolicy: 'English',
          variables: [{ name: 'title', description: 'Inquiry subject' }],
          channels: { 'in-app': 'required' },
          content: ({ data }) => {
            const title =
              typeof data.title === 'string' ? data.title : 'Untitled';
            return {
              title: 'Review new legal inquiry',
              body: `Legal inquiry received: ${title}`,
            };
          },
          sample: { title: 'Request for legal advice' },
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
      authz.compositeResources.define(projectResource),
      authz.compositeResources.define(taskResource),
      authz.compositeResources.define(leadResource),
      authz.compositeResources.define(customerResource),
      authz.compositeResources.define(clientRelationshipResource),
      authz.compositeResources.define(legalDeadlineResource),
      authz.compositeResources.define(matterResource),
      authz.compositeResources.define(companyEmailMigrationResource),
    ];

    authz.ui.sections.add({ name: 'crm', title: 'CRM', parent: 'business' });
    for (const reference of references) {
      authz.ui.place(reference, { section: 'crm' });
    }

    for (const setting of LIFECYCLE_SETTINGS) authz.settings.add(setting);
    authz.ui.sections.add({
      name: 'crmWorkflowManagement',
      title: { key: 'settings.workflows.title', ns: '' },
      parent: 'administration',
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

  override async start(): Promise<void> {
    if (
      !this.app.container.has(databaseManagerToken) ||
      !this.app.container.has(jobExecutorServiceToken)
    )
      return;
    const executor = this.app.container
      .resolve(jobExecutorServiceToken)
      .getJobExecutor('nocobase-crm');
    const outbox = this.intakeOutbox();
    const jobClass = createCrmIntakeOutboxJob(outbox);
    executor.registerJob(jobClass);
    await executor.setup();
    outbox.useDispatcher(async (id) => {
      await executor.addJob(new jobClass({ outboxId: id }));
    });
    const database = this.app.container.resolve(databaseManagerToken);
    if (!(await database.collections().get('lifecycleEffectRuns'))) {
      this.app.container
        .resolve(loggingToken)
        .getLogger('lifecycle')
        .warn(
          'Lifecycle effects are idle because their collections are not installed.',
        );
      return;
    }
    await this.lifecycleJobs().start(this.lifecycleRuntime());
  }

  override async shutdown(): Promise<void> {
    await this.jobs?.shutdown();
    this.releaseMailLeadTemplate?.();
    this.releaseMailLeadTemplate = undefined;
    this.releaseLegalIntakeTemplate?.();
    this.releaseLegalIntakeTemplate = undefined;
    this.releaseAgentActions?.();
    this.releaseAgentActions = undefined;
  }

  private intakeOutbox(): CrmIntakeOutbox {
    if (this.outbox) return this.outbox;
    const config = this.app.config.get<CrmIntakeConfig>('crmIntake');
    if (!config) {
      throw new Error('The crmIntake configuration is not registered.');
    }
    const logger = this.app.container.has(loggingToken)
      ? this.app.container.resolve(loggingToken).getLogger('crm-intake')
      : undefined;
    this.outbox = createCrmIntakeOutbox({
      database: this.app.container.resolve(databaseManagerToken),
      maxAttempts: config.outboxMaxAttempts,
      deliver: async (entry) => {
        if (!this.app.container.has(notificationServiceToken)) return;
        // The worker owns its own read: the lead may be gone, rejected or
        // reassigned since the effect was queued, and a stale notification
        // must not be delivered to the wrong person.
        const lead = await this.app.container
          .resolve(databaseManagerToken)
          .connection()
          .repository('crmLeads')
          .findOne({
            filter: { id: entry.payload.leadId },
            select: (select) => select.fields('id', 'ownerId', 'rejectedAt'),
          });
        if (!lead || lead.rejectedAt) return;
        if (lead.ownerId !== entry.payload.ownerId) return;
        await this.app.container
          .resolve(notificationServiceToken)
          .notify('crm.legal-intake-received', {
            to: [entry.payload.ownerId],
            data: { title: entry.payload.title },
            source: { type: 'crmLeads', referenceId: entry.payload.leadId },
            target: {
              type: 'route',
              path: `/crm/leads/${encodeURIComponent(entry.payload.leadId)}`,
            },
            idempotencyKey: `crm-intake:${entry.source}:${entry.eventId}`,
          });
      },
      ...(logger
        ? {
            logger: {
              warn: (details, message) => logger.warn(details, message),
              error: (details, message) => logger.error(details, message),
            },
          }
        : {}),
    });
    return this.outbox;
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
        const connection = this.app.container
          .resolve(databaseManagerToken)
          .connection();
        await pruneIntakeReceipts(connection);
        for (const id of await this.intakeOutbox().listDispatchable()) {
          await this.intakeOutbox().dispatch(id);
        }
      },
    });
    return this.jobs;
  }
}
