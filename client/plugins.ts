import agents from '@nocobase/app-plugin-agents/client';
import foundation from '@nocobase/app-plugin-foundation/client';
import defaultAccess from '@nocobase/app-plugin-authz-default-access/client';
import sharingRules from '@nocobase/app-plugin-authz-sharing-rules/client';
import restrictionRules from '@nocobase/app-plugin-authz-restriction-rules/client';
import {
  defineClientPlugin,
  defineClientPlugins,
  type AppClientPlugins,
} from '@nocobase/app-client/plugins';
import auditLocales from '@nocobase/audit/locales';
import apiKeys from '@nocobase/app-plugin-api-keys/client';
import authentication from '@nocobase/app-plugin-authentication/client';
import authorization from '@nocobase/app-plugin-authorization/client';
import { pagePermissionTitles } from './pages/settings/page-permission-titles.js';
import { permissionPageCatalog } from './pages/settings/permission-catalog.js';
import { permissionWorkspaceSelection } from './pages/settings/permission-workspace.js';
import databaseExplorer from '@nocobase/app-plugin-database-explorer/client';
import users from '@nocobase/app-plugin-users/client';
import notificationInApp from '@nocobase/app-plugin-notification-in-app/client';
import i18n from '@nocobase/app-plugin-i18n/client';
import notification from '@nocobase/app-plugin-notification/client';
import scheduler from '@nocobase/app-plugin-scheduler/client';
import file from '@nocobase/app-plugin-file/client';
import mail from '@nocobase/app-plugin-mail/client';
import knowledge from '@nocobase/app-plugin-knowledge/client';
import notificationWebPush from '@nocobase/app-plugin-notification-web-push/client';
import tableViews from '@nocobase/app-plugin-table-views/client';
import aiDataPrivacyGuard from '@nocobase/app-plugin-ai-data-privacy-guard/client';
import googleCalendarSync from '@nocobase/app-plugin-google-calendar-sync/client';

const auditLabels = defineClientPlugin({
  packageName: '@nocobase/audit',
  locales: auditLocales,
});

// Array order is contribution order. A plugin is enabled by appearing in this
// list; removing its entry and its import disables it.
const clientPlugins: AppClientPlugins = defineClientPlugins([
  // The application's sign-in page renders the Authentik button when the server configures the provider.
  authentication({ signInButtons: ['authentik'] }),
  // The Roles and permissions pages list this application's pages and business objects.
  authorization({
    pageCatalog: permissionPageCatalog,
    workspace: permissionWorkspaceSelection,
    pageTitles: pagePermissionTitles,
  }),
  defaultAccess(),
  sharingRules(),
  restrictionRules(),
  databaseExplorer(),
  users(),
  apiKeys(),
  i18n(),
  auditLabels(),
  notificationInApp(),
  notification(),
  file(),
  scheduler(),
  // Use the native Mail workspace for synchronized messages; keep Team mail hidden.
  mail({ routes: { mail: {}, mailTeam: false } }),
  // The Agent panel and ✦ in the header, the conversation page, System settings › AI and Personal settings › Agent.
  agents(),
  foundation(),
  knowledge(),
  notificationWebPush(),
  tableViews(),
  aiDataPrivacyGuard(),
  googleCalendarSync(),
]);

export default clientPlugins;
