import type { Application } from '@nocobase/app-server/application';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { databaseManagerToken } from '@nocobase/db';
import {
  LifecycleRuntime,
  createRepositoryLifecycleStore,
} from '@nocobase/lifecycle';
import { ServiceProvider, createServiceToken } from '@nocobase/service-provider';
import {
  companyResource,
  contactResource,
  opportunityResource,
  taskResource,
} from '../crm-resources.js';
import { opportunityLifecycle } from '../lifecycles/opportunity.js';

/** The single app-wide lifecycle runtime used by the CRM routes. */
export const crmLifecycleRuntimeToken =
  createServiceToken<LifecycleRuntime>('app/crm-lifecycle-runtime');

const COLLECTIONS = [
  { name: 'crmCompanies', title: 'Companies' },
  { name: 'crmContacts', title: 'Contacts' },
  { name: 'crmOpportunities', title: 'Opportunities' },
  { name: 'crmTasks', title: 'Tasks' },
] as const;

export default class CrmProvider extends ServiceProvider<Application> {
  readonly name = 'app/crm';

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
    ];

    authz.ui.sections.add({ name: 'crm', title: 'CRM', parent: 'business' });
    for (const reference of references) {
      authz.ui.place(reference, { section: 'crm' });
    }
  }

  override async shutdown(): Promise<void> {}
}
