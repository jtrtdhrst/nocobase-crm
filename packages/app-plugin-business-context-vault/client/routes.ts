import { LockKeyhole } from 'lucide-react';
import {
  defineAppRoutes,
  type AppClientRouteContribution,
} from '@nocobase/app-client/plugins';

const routes: AppClientRouteContribution = defineAppRoutes([
  {
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/context-vault.js'),
    name: 'businessContextVault',
    navigation: { title: 'navigation.title', icon: LockKeyhole },
    path: '/crm/business-context',
  },
]);

export default routes;
