import type {
  OnlineAgentJson,
  OnlineAgentToolDefinition,
} from '@nocobase/app-plugin-agents/server/online-agent';
import { agentsToken } from '@nocobase/app-plugin-agents/server/tokens';
import { authorizationToken } from '@nocobase/app-plugin-authorization';
import { AuthorizationDeniedError } from '@nocobase/authorization/core';
import { databaseManagerToken } from '@nocobase/db';
import {
  ServiceProvider,
  type ServiceContainer,
} from '@nocobase/service-provider';
import { z } from 'zod';

import { DefaultAiDataPrivacyGuardService } from '../services/ai-data-privacy-guard.js';
import {
  aiDataPrivacyGuardServiceToken,
  AI_PRIVACY_GUARD_SETTINGS_ID,
} from '../tokens.js';

export interface AiDataPrivacyGuardProviderApplication {
  readonly container: ServiceContainer;
}

/** Collections this plugin's read tool may serve, mapped to their CRM composite resource. */
const READ_TOOL_RESOURCES: Readonly<Record<string, string>> = {
  crmCompanies: 'crm.companies',
  crmContacts: 'crm.contacts',
  crmOpportunities: 'crm.opportunities',
  crmLeads: 'crm.leads',
  crmTasks: 'crm.tasks',
};

const ReadInput = z.strictObject({
  collection: z.enum([
    'crmCompanies',
    'crmContacts',
    'crmOpportunities',
    'crmLeads',
    'crmTasks',
  ]),
  id: z.string().min(1).max(64).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).optional(),
});

export class AiDataPrivacyGuardProvider extends ServiceProvider<AiDataPrivacyGuardProviderApplication> {
  public readonly name: string = '@nocobase/app-plugin-ai-data-privacy-guard';

  public override register(): void {
    this.app.container.singleton(
      aiDataPrivacyGuardServiceToken,
      () =>
        new DefaultAiDataPrivacyGuardService(
          this.app.container.resolve(databaseManagerToken),
        ),
    );
  }

  public override async boot(): Promise<void> {
    const { container } = this.app;
    if (container.has(authorizationToken)) {
      const authz = container.resolve(authorizationToken);
      authz.ui.sections.add({
        name: 'ai-privacy-guard',
        title: {
          key: 'settings.sectionTitle',
          ns: '@nocobase/app-plugin-ai-data-privacy-guard',
        },
        parent: 'administration',
        extend: true,
      });
      authz.settings.add({
        id: AI_PRIVACY_GUARD_SETTINGS_ID,
        title: {
          key: 'settings.title',
          ns: '@nocobase/app-plugin-ai-data-privacy-guard',
        },
        actions: [{ name: 'read' }, { name: 'configure' }],
      });
      authz.ui.place(
        { type: 'settings', id: AI_PRIVACY_GUARD_SETTINGS_ID },
        { section: 'ai-privacy-guard' },
      );
    }

    if (!container.has(agentsToken)) return;
    const database = container.resolve(databaseManagerToken);
    const guard = () => container.resolve(aiDataPrivacyGuardServiceToken);
    const readDefinition: OnlineAgentToolDefinition<
      typeof ReadInput._output,
      OnlineAgentJson
    > = {
      description:
        'Read CRM records through the AI Data Privacy Guard. Returns only fields the privacy policy allows for AI; confidential fields are redacted or omitted. Filter and sort parameters are not accepted.',
      inputSchema: ReadInput,
      execute: async (input, { context }) => {
        const resource = READ_TOOL_RESOURCES[input.collection];
        if (!resource || !context.user?.id) {
          throw new Error('AI privacy guard denied this request.');
        }
        const decision = await context.authorization.authorize({
          resource: { type: 'composite', id: resource },
          action: 'view',
        });
        const policies = decision.conditions?.database as
          Record<string, unknown> | undefined;
        if (decision.effect === 'deny' || !policies?.[input.collection]) {
          throw new AuthorizationDeniedError(decision);
        }
        const repository = database
          .repository(input.collection)
          .withPolicy(policies[input.collection] as never);
        const rows = input.id
          ? [
              await repository.findOne({
                filter: { id: input.id },
              }),
            ].filter(Boolean)
          : await repository.findMany({
              limit: input.limit ?? 50,
              offset: input.offset ?? 0,
            });
        const result = await guard()
          .sanitizeRecords({
            collection: input.collection,
            records: rows as Record<string, unknown>[],
            context: {
              actorUserId: String(context.user.id),
              toolId: 'privacyGuardReadRecords',
              correlationId: crypto.randomUUID(),
            },
          })
          .catch(() => {
            throw new Error('AI privacy guard denied this request.');
          });
        return result as unknown as OnlineAgentJson;
      },
    };
    container
      .resolve(agentsToken)
      .onlineAgent.configurator.registerTool('privacyGuardReadRecords', {
        version: '1',
        definition: readDefinition,
      });
    container
      .resolve(agentsToken)
      .onlineAgent.configurator.registerOnlineAgentScope('ai-privacy-guard', {
        tool: ['privacyGuardReadRecords'],
      });
  }
}
