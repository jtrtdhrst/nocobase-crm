import { authorizationToken } from '@nocobase/app-plugin-authorization';
import type { AppPluginApplication } from '@nocobase/app-server/plugins';
import { databaseManagerToken } from '@nocobase/db';
import { ServiceProvider } from '@nocobase/service-provider';

import {
  createBusinessContextVaultService,
} from '../services/vault.js';
import {
  BUSINESS_CONTEXT_VAULT_SETTINGS_ID,
  businessContextVaultServiceToken,
} from '../tokens.js';

export class BusinessContextVaultProvider extends ServiceProvider<AppPluginApplication> {
  public readonly name = '@nocobase/app-plugin-business-context-vault';

  public override register(): void {
    this.app.container.singleton(businessContextVaultServiceToken, () =>
      createBusinessContextVaultService(
        this.app.container.resolve(databaseManagerToken),
      ),
    );
  }

  public override async boot(): Promise<void> {
    if (!this.app.container.has(authorizationToken)) return;
    const authorization = this.app.container.resolve(authorizationToken);
    authorization.settings.add({
      id: BUSINESS_CONTEXT_VAULT_SETTINGS_ID,
      title: {
        key: 'settings.permissionTitle',
        ns: '@nocobase/app-plugin-business-context-vault',
      },
      actions: [
        {
          name: 'read',
          title: {
            key: 'settings.readPermission',
            ns: '@nocobase/app-plugin-business-context-vault',
          },
        },
        {
          name: 'configure',
          title: {
            key: 'settings.configurePermission',
            ns: '@nocobase/app-plugin-business-context-vault',
          },
        },
      ],
    });
  }
}
