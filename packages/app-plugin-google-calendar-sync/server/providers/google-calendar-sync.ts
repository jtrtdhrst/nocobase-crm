import { jobExecutorServiceToken } from '@nocobase/app-server/jobs';
import { loggingToken } from '@nocobase/app-server/logging';
import type { AppPluginApplication } from '@nocobase/app-server/plugins';
import { secretsServiceToken } from '@nocobase/app-server/secrets';
import { databaseManagerToken } from '@nocobase/db';
import type { ScheduleExecutor } from '@nocobase/jobs';
import { ServiceProvider } from '@nocobase/service-provider';

import { loadGoogleCalendarSyncConfig } from '../config.js';
import { DefaultGoogleCalendarSyncService } from '../services/google-calendar-sync.js';
import { HttpGoogleCalendarClient } from '../services/google-client.js';
import { SecretsServiceCipher } from '../services/secret-cipher.js';
import {
  googleCalendarClientToken,
  googleCalendarClockToken,
  googleCalendarConfigToken,
  googleCalendarSecretCipherToken,
  googleCalendarSyncServiceToken,
} from '../tokens.js';

/** Scope of the plugin's schedule rules in the application jobs service. */
const JOB_SCOPE = 'app.google-calendar-sync';
const TICK_EVERY_MS = 60_000;

/**
 * Binds the plugin's services and owns the recurring reconciliation rule.
 * Webhook intake only marks a calendar pending; this rule is what makes a
 * missed notification eventually converge.
 */
export class GoogleCalendarSyncProvider extends ServiceProvider<AppPluginApplication> {
  public readonly name: string = '@nocobase/app-plugin-google-calendar-sync';

  private schedule: ScheduleExecutor | undefined;

  public override register(): void {
    const config = loadGoogleCalendarSyncConfig();
    this.app.container.instance(googleCalendarConfigToken, config);
    this.app.container.instance(googleCalendarClockToken, () => new Date());
    this.app.container.singleton(
      googleCalendarClientToken,
      () =>
        new HttpGoogleCalendarClient({
          clientId: config.clientId,
          clientSecret: config.clientSecret,
          redirectUri: config.redirectUri,
          ...(config.apiBaseUrl ? { apiBaseUrl: config.apiBaseUrl } : {}),
          ...(config.tokenUrl ? { tokenUrl: config.tokenUrl } : {}),
          ...(config.revokeUrl ? { revokeUrl: config.revokeUrl } : {}),
        }),
    );
    this.app.container.singleton(
      googleCalendarSecretCipherToken,
      (resolver) =>
        new SecretsServiceCipher(resolver.resolve(secretsServiceToken)),
    );
    this.app.container.singleton(googleCalendarSyncServiceToken, (resolver) => {
      const logger = resolver.has(loggingToken)
        ? resolver.resolve(loggingToken).getLogger('google-calendar-sync')
        : undefined;
      return new DefaultGoogleCalendarSyncService({
        database: resolver.resolve(databaseManagerToken),
        client: resolver.resolve(googleCalendarClientToken),
        config: resolver.resolve(googleCalendarConfigToken),
        clock: resolver.resolve(googleCalendarClockToken),
        cipher: resolver.resolve(googleCalendarSecretCipherToken),
        ...(logger
          ? {
              logger: {
                warn: (details, message) =>
                  logger.warn(details, message),
                error: (details, message) =>
                  logger.error(details, message),
              },
            }
          : {}),
      });
    });
  }

  public override async boot(): Promise<void> {
    if (!this.app.container.has(jobExecutorServiceToken)) return;
    const executors = this.app.container.resolve(jobExecutorServiceToken);
    const schedule = executors.getScheduleExecutor(JOB_SCOPE);
    await schedule.addJob({
      name: 'tick',
      options: { every: TICK_EVERY_MS },
      payload: {},
      execute: async () => {
        await this.app.container
          .resolve(googleCalendarSyncServiceToken)
          .tick();
      },
    });
    await schedule.setup();
    this.schedule = schedule;
  }

  public override async shutdown(): Promise<void> {
    await this.schedule?.shutdown();
    this.schedule = undefined;
  }
}
