import {
  defineClientPlugin,
  type AppClientPluginFactory,
} from '@nocobase/app-client/plugins';

import locales from './locales/index.js';
import routes from './routes.js';

const aiDataPrivacyGuard: AppClientPluginFactory = defineClientPlugin({
  packageName: '@nocobase/app-plugin-ai-data-privacy-guard',
  locales,
  routes,
});

export default aiDataPrivacyGuard;
