import type { Application } from '@nocobase/app-server/application';
import type { AppRouteContribution } from '@nocobase/app-server/router';
import crmRoutes from './crm.js';
import crmAgentRoutes from './crm-agent.js';
import plannerRoutes from './planner.js';
import workflowRoutes from './workflows.js';
import companyIntelligenceRoutes from './company-intelligence.js';

const routes: readonly AppRouteContribution<Application>[] = [
  crmRoutes,
  crmAgentRoutes,
  plannerRoutes,
  workflowRoutes,
  companyIntelligenceRoutes,
];

export default routes;
