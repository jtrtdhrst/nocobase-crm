import type { Application } from '@nocobase/app-server/application';
import type { AppRouteContribution } from '@nocobase/app-server/router';
import crmRoutes from './crm.js';
import crmAgentRoutes from './crm-agent.js';
import workflowRoutes from './workflows.js';
import contactPrivateDataRoutes from './contact-private-data.js';
import companyBusinessContextRoutes from './company-business-context.js';

const routes: readonly AppRouteContribution<Application>[] = [
  crmRoutes,
  crmAgentRoutes,
  workflowRoutes,
  contactPrivateDataRoutes,
  companyBusinessContextRoutes,
];

export default routes;
