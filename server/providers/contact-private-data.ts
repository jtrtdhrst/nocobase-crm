import { authorizationToken } from '@nocobase/app-plugin-authorization';
import type { Application } from '@nocobase/app-server/application';
import { databaseManagerToken } from '@nocobase/db';
import { ServiceProvider, createServiceToken, type ServiceToken } from '@nocobase/service-provider';

import {
  createContactPrivateDataVault,
  type ContactPrivateDataVault,
} from '../services/contact-private-data.js';

export const contactPrivateDataVaultToken: ServiceToken<ContactPrivateDataVault> =
  createServiceToken<ContactPrivateDataVault>(
    'app/crm-contact-private-data-vault',
  );

export default class ContactPrivateDataProvider extends ServiceProvider<Application> {
  public readonly name = 'app/crm-contact-private-data-vault';

  public override register(): void {
    this.app.container.singleton(contactPrivateDataVaultToken, () =>
      createContactPrivateDataVault(
        this.app.container.resolve(databaseManagerToken),
      ),
    );
  }

  public override async boot(): Promise<void> {
    if (!this.app.container.has(authorizationToken)) return;
    this.app.container.resolve(authorizationToken).settings.add({
      id: 'crmContactPrivateData.access',
      title: { key: 'settings.piiProtection.title', ns: '' },
      actions: [
        { name: 'read', title: { key: 'settings.piiProtection.read', ns: '' } },
        { name: 'configure', title: { key: 'settings.piiProtection.configure', ns: '' } },
      ],
    });
  }
}
