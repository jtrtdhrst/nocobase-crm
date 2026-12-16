import type { AppPluginProviderConstructor } from '@nocobase/app-server/plugins';

import { AiDataPrivacyGuardProvider } from './ai-data-privacy-guard.js';

export const serviceProviders: readonly AppPluginProviderConstructor[] = [
  AiDataPrivacyGuardProvider,
];

export default serviceProviders;
