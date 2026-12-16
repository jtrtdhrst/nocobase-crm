import { ClientApplication, toasterToken } from '@nocobase/app-client';
import type { ClientServiceProviderConstructor } from '@nocobase/app-client/plugins';
import { ServiceProvider } from '@nocobase/service-provider';
import {
  inboxRenderersToken,
  inboxSourcesToken,
} from '@nocobase/app-plugin-notification-in-app/client';
import {
  crmLeadInboxRenderer,
  crmLeadInboxSource,
} from './inbox/crm-lead.js';

import { createToaster } from './lib/toaster.js';

export class DefaultClientServiceProvider extends ServiceProvider<ClientApplication> {
  public readonly name: string = 'nocobase-crm/client';
  private previousDocumentTitle: string | undefined;

  public override register(): void {
    // What plugins and pages report through useToaster() reaches the Toaster in client/react-providers.ts from here.
    this.app.container.instance(toasterToken, createToaster());
  }

  public override boot(): Promise<void> {
    if (this.app.container.has(inboxRenderersToken)) {
      this.app.container.resolve(inboxRenderersToken).register(crmLeadInboxRenderer);
    }
    if (this.app.container.has(inboxSourcesToken)) {
      this.app.container.resolve(inboxSourcesToken).register(crmLeadInboxSource);
    }
    const configuredTitle = this.app.config.get<unknown>('app.title');
    const title =
      typeof configuredTitle === 'string' && configuredTitle.trim()
        ? configuredTitle.trim()
        : 'NocoBase';
    this.previousDocumentTitle = document.title;
    document.title = title;
    return Promise.resolve();
  }

  public override shutdown(): Promise<void> {
    if (this.previousDocumentTitle !== undefined) {
      document.title = this.previousDocumentTitle;
    }
    return Promise.resolve();
  }
}

const serviceProviders: readonly ClientServiceProviderConstructor[] = [
  DefaultClientServiceProvider,
];

export default serviceProviders;
