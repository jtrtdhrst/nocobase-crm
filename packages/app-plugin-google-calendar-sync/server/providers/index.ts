import type { AppPluginProviderConstructor } from '@nocobase/app-server/plugins';

import { GoogleCalendarSyncProvider } from './google-calendar-sync.js';

export const serviceProviders: readonly AppPluginProviderConstructor[] = [
  GoogleCalendarSyncProvider,
];

export default serviceProviders;
