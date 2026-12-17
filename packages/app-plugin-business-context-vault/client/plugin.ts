import {
  defineClientPlugin,
  type AppClientPluginFactory,
} from '@nocobase/app-client/plugins';

import locales from './locales/index.js';
import routes from './routes.js';

const businessContextVault: AppClientPluginFactory = defineClientPlugin({
  packageName: '@nocobase/app-plugin-business-context-vault',
  locales,
  routes,
});

export default businessContextVault;
