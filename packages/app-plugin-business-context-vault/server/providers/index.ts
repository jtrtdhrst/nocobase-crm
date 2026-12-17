import type { AppPluginProviderConstructor } from '@nocobase/app-server/plugins';

import { BusinessContextVaultProvider } from './business-context-vault.js';

const serviceProviders: readonly AppPluginProviderConstructor[] = [
  BusinessContextVaultProvider,
];

export default serviceProviders;
