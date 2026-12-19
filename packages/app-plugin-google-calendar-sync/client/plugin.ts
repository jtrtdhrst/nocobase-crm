import {
  defineClientPlugin,
  type AppClientPluginFactory,
} from '@nocobase/app-client/plugins';

import locales from './locales/index.js';
import routes from './routes.js';

const googleCalendarSync: AppClientPluginFactory = defineClientPlugin({
  packageName: '@nocobase/app-plugin-google-calendar-sync',
  locales,
  routes,
});

export default googleCalendarSync;
