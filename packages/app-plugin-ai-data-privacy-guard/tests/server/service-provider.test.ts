import { databaseManagerToken } from '@nocobase/db';
import { ServiceContainer } from '@nocobase/service-provider';
import { describe, expect, it } from 'vitest';

import { AiDataPrivacyGuardProvider } from '../../server/providers/ai-data-privacy-guard.js';
import { DefaultAiDataPrivacyGuardService } from '../../server/services/ai-data-privacy-guard.js';
import { aiDataPrivacyGuardServiceToken } from '../../server/tokens.js';

describe('@nocobase/app-plugin-ai-data-privacy-guard', () => {
  it('registers its service as a lazy singleton', () => {
    const container = new ServiceContainer();
    const provider = new AiDataPrivacyGuardProvider({ container });

    expect(provider.name).toBe('@nocobase/app-plugin-ai-data-privacy-guard');
    expect(
      container.resolveIfCreated(aiDataPrivacyGuardServiceToken),
    ).toBeUndefined();

    container.singleton(databaseManagerToken, () => ({}) as never);
    provider.register();

    const service = container.resolve(aiDataPrivacyGuardServiceToken);
    expect(service).toBeInstanceOf(DefaultAiDataPrivacyGuardService);
    expect(container.resolve(aiDataPrivacyGuardServiceToken)).toBe(service);
  });

  it('denies sanitization when the collection has no policy', async () => {
    const service = new DefaultAiDataPrivacyGuardService({
      repository: () => ({
        findMany: async () => [],
        createOne: async () => ({}),
      }),
    } as never);
    await expect(
      service.sanitizeRecords({
        collection: 'unknownCollection',
        records: [{ id: '1' }],
        context: {
          actorUserId: 'user-1',
          toolId: 'test',
          correlationId: 'corr-1',
        },
      }),
    ).rejects.toThrowError(/denied/i);
  });
});
