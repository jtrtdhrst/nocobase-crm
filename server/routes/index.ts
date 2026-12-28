import type { Application } from '@nocobase/app-server/application';
import type { AppRouteContribution } from '@nocobase/app-server/router';
import crmRoutes from './crm.js';
import crmAgentRoutes from './crm-agent.js';
import crmIntakeRoutes from './crm-intake.js';
import plannerRoutes from './planner.js';
import workflowRoutes from './workflows.js';
import companyIntelligenceRoutes from './company-intelligence.js';

const routes: readonly AppRouteContribution<Application>[] = [
  crmRoutes,
  // The signed intake route must mount before crm-agent: that router applies
  // session authentication to `*`, which also guards every route registered
  // after it. The intake authenticates its caller by HMAC instead.
  crmIntakeRoutes,
  crmAgentRoutes,
  plannerRoutes,
  workflowRoutes,
  companyIntelligenceRoutes,
];

export default routes;
