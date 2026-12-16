import { describe, expect, it } from 'vitest';

import { DefaultAiDataPrivacyGuardService } from '../../server/services/ai-data-privacy-guard.js';

type PolicyRow = {
  id: number;
  collection: string;
  field: string;
  action: string;
  agentId: string | null;
  toolId: string | null;
  maskSuffix: number | null;
  enabled: boolean;
};

function makeService(rows: PolicyRow[]) {
  const db = {
    repository: () => ({
      findMany: async (args: { filter?: Record<string, unknown> } = {}) => {
        const filter = args.filter ?? {};
        return rows.filter((row) => {
          if (filter.collection && row.collection !== filter.collection) return false;
          if (filter.enabled !== undefined && Boolean(row.enabled) !== Boolean(filter.enabled)) return false;
          return true;
        });
      },
      createOne: async () => ({}),
    }),
  } as never;
  return new DefaultAiDataPrivacyGuardService(db);
}

const COLLECTION = 'crmCompanies';
const FIELD = 'name';

describe('policy intersection (effectiveRules)', () => {
  it('global REDACT + matching specific ALLOW keeps REDACT', async () => {
    const rows: PolicyRow[] = [
      { id: 1, collection: COLLECTION, field: FIELD, action: 'REDACT', agentId: null, toolId: null, maskSuffix: null, enabled: true },
      { id: 2, collection: COLLECTION, field: FIELD, action: 'ALLOW', agentId: 'agent-1', toolId: 'tool-1', maskSuffix: null, enabled: true },
    ];
    const service = makeService(rows);
    const result = await service.sanitizeRecords({
      collection: COLLECTION,
      records: [{ id: '1', [FIELD]: 'canary-secret' }],
      context: { actorUserId: 'user-1', agentId: 'agent-1', toolId: 'tool-1', correlationId: 'corr-1' },
    });
    expect(result.records[0]?.[FIELD]).toBe('[REDACTED]');
  });

  it('global ALLOW + matching specific REDACT becomes REDACT', async () => {
    const rows: PolicyRow[] = [
      { id: 1, collection: COLLECTION, field: FIELD, action: 'ALLOW', agentId: null, toolId: null, maskSuffix: null, enabled: true },
      { id: 2, collection: COLLECTION, field: FIELD, action: 'REDACT', agentId: 'agent-1', toolId: 'tool-1', maskSuffix: null, enabled: true },
    ];
    const service = makeService(rows);
    const result = await service.sanitizeRecords({
      collection: COLLECTION,
      records: [{ id: '1', [FIELD]: 'canary-secret' }],
      context: { actorUserId: 'user-1', agentId: 'agent-1', toolId: 'tool-1', correlationId: 'corr-2' },
    });
    expect(result.records[0]?.[FIELD]).toBe('[REDACTED]');
  });

  it('global OMIT + specific ALLOW stays OMIT', async () => {
    const rows: PolicyRow[] = [
      { id: 1, collection: COLLECTION, field: FIELD, action: 'OMIT', agentId: null, toolId: null, maskSuffix: null, enabled: true },
      { id: 2, collection: COLLECTION, field: FIELD, action: 'ALLOW', agentId: 'agent-1', toolId: 'tool-1', maskSuffix: null, enabled: true },
    ];
    const service = makeService(rows);
    const result = await service.sanitizeRecords({
      collection: COLLECTION,
      records: [{ id: '1', [FIELD]: 'canary-secret' }],
      context: { actorUserId: 'user-1', agentId: 'agent-1', toolId: 'tool-1', correlationId: 'corr-3' },
    });
    expect(result.records[0]?.[FIELD]).toBeUndefined();
  });

  it('two specifics resolve to the more restrictive', async () => {
    const rows: PolicyRow[] = [
      { id: 1, collection: COLLECTION, field: FIELD, action: 'ALLOW', agentId: null, toolId: null, maskSuffix: null, enabled: true },
      { id: 2, collection: COLLECTION, field: FIELD, action: 'ALLOW', agentId: 'agent-1', toolId: null, maskSuffix: null, enabled: true },
      { id: 3, collection: COLLECTION, field: FIELD, action: 'REDACT', agentId: null, toolId: 'tool-1', maskSuffix: null, enabled: true },
    ];
    const service = makeService(rows);
    const result = await service.sanitizeRecords({
      collection: COLLECTION,
      records: [{ id: '1', [FIELD]: 'canary-secret' }],
      context: { actorUserId: 'user-1', agentId: 'agent-1', toolId: 'tool-1', correlationId: 'corr-4' },
    });
    expect(result.records[0]?.[FIELD]).toBe('[REDACTED]');
  });

  it('non-matching specific does not apply', async () => {
    const rows: PolicyRow[] = [
      { id: 1, collection: COLLECTION, field: FIELD, action: 'REDACT', agentId: null, toolId: null, maskSuffix: null, enabled: true },
      { id: 2, collection: COLLECTION, field: FIELD, action: 'ALLOW', agentId: 'other-agent', toolId: 'tool-1', maskSuffix: null, enabled: true },
    ];
    const service = makeService(rows);
    const result = await service.sanitizeRecords({
      collection: COLLECTION,
      records: [{ id: '1', [FIELD]: 'canary-secret' }],
      context: { actorUserId: 'user-1', agentId: 'agent-1', toolId: 'tool-1', correlationId: 'corr-5' },
    });
    expect(result.records[0]?.[FIELD]).toBe('[REDACTED]');
  });
});
