import {
  defineSystemSettingsRoutes,
  SYSTEM_SETTINGS_CATEGORIES,
  type AppClientRouteContribution,
} from '@nocobase/app-client/plugins';

/** Same settings id the server registers (`aiPrivacyGuard.configuration`). */
const AI_PRIVACY_GUARD_SETTINGS_ID = 'aiPrivacyGuard.configuration';

const routes: readonly AppClientRouteContribution[] = [
  defineSystemSettingsRoutes([
    {
      parent: SYSTEM_SETTINGS_CATEGORIES.ai,
      name: 'aiPrivacyGuard',
      path: '/ai-privacy-guard',
      authz: {
        resource: { type: 'settings', id: AI_PRIVACY_GUARD_SETTINGS_ID },
        action: 'read',
      },
      navigation: {
        title: 'settings.title',
        description: 'settings.description',
      },
      componentLoader: () => import('./pages/privacy-guard-admin.js'),
    },
  ]),
];

export default routes;
