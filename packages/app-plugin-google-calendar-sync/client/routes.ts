import {
  defineAppRoutes,
  definePersonalSettingsRoutes,
  PERSONAL_SETTINGS_CATEGORIES,
  type AppClientRouteContribution,
} from '@nocobase/app-client/plugins';
import { CalendarDays } from 'lucide-react';

/** Account-scoped settings: the plugin reads only the signed-in person's data. */
const personalSettingsRoutes: AppClientRouteContribution =
  definePersonalSettingsRoutes([
    {
      parent: PERSONAL_SETTINGS_CATEGORIES.account,
      name: 'googleCalendarSettings',
      path: '/google-calendar',
      navigation: {
        title: 'googleCalendar.settings.title',
        icon: CalendarDays,
        order: 210,
      },
      breadcrumb: { title: 'googleCalendar.settings.title' },
      componentLoader: () =>
        import('./pages/google-calendar-settings.js'),
    },
  ]);

/**
 * The Planner adapter boundary on this branch: Google events and CRM tasks
 * side by side. The Planner schedule-block model arrives from its own branch;
 * this page is where that contract will plug in.
 */
const calendarRoutes: AppClientRouteContribution = defineAppRoutes([
  {
    auth: 'required',
    authz: 'skip',
    componentLoader: () => import('./pages/calendar.js'),
    name: 'crmCalendar',
    navigation: {
      title: 'googleCalendar.calendar.title',
      icon: CalendarDays,
    },
    path: '/crm/calendar',
  },
]);

const routes: readonly AppClientRouteContribution[] = [
  personalSettingsRoutes,
  calendarRoutes,
];

export default routes;
