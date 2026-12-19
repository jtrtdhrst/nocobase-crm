import type { SecretsService } from '@nocobase/app-server/secrets';

import type { SecretCipher } from '../tokens.js';

/** Binds every sealed provider credential to this plugin and to token custody. */
const PURPOSE = '@nocobase/app-plugin-google-calendar-sync/provider-token';

/**
 * Provider credentials are sealed by the host's secrets facility, so key
 * rotation (`secrets rotate`) covers them like every other stored secret and
 * this plugin never implements cryptography itself.
 */
export class SecretsServiceCipher implements SecretCipher {
  public constructor(private readonly secrets: SecretsService) {}

  public get ready(): boolean {
    return this.secrets.ready;
  }

  public seal(plaintext: string): string {
    return this.secrets.seal(plaintext, { purpose: PURPOSE });
  }

  public open(sealed: string): string {
    return this.secrets.open(sealed, { purpose: PURPOSE });
  }
}
