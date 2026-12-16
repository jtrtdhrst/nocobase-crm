import type { DatabaseManager } from '@nocobase/db';

import {
  PrivacyGuardDeniedError,
  type AiDataPrivacyGuardService,
  type FieldAction,
  type PrivacyAuditRecord,
  type PrivacyCallContext,
  type PrivacyPolicyInput,
  type PrivacyPolicyRecord,
  type SanitizeResult,
} from '../tokens.js';
import { sanitizeAiRecords, type FieldPolicyRule } from './sanitize.js';

const POLICIES = 'aiPrivacyPolicies';
const AUDIT = 'aiPrivacyAuditEvents';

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

const ACTIONS: readonly FieldAction[] = [
  'ALLOW',
  'OMIT',
  'REDACT',
  'PARTIAL_MASK',
];

function toPolicy(row: PolicyRow): PrivacyPolicyRecord {
  return {
    id: row.id,
    collection: row.collection,
    field: row.field,
    action: (ACTIONS.includes(row.action as FieldAction)
      ? row.action
      : 'REDACT') as FieldAction,
    agentId: row.agentId ?? null,
    toolId: row.toolId ?? null,
    maskSuffix: row.maskSuffix ?? null,
    enabled: Boolean(row.enabled),
  };
}

export class DefaultAiDataPrivacyGuardService implements AiDataPrivacyGuardService {
  public constructor(private readonly database: DatabaseManager) {}

  private policies() {
    return this.database.repository<PolicyRow>(POLICIES);
  }

  private audit() {
    return this.database.repository<Record<string, unknown>>(AUDIT);
  }

  private async writeAudit(
    context: PrivacyCallContext,
    collection: string,
    decision: string,
    fieldCount: number,
  ): Promise<void> {
    await this.audit().createOne({
      values: {
        actorUserId: context.actorUserId,
        agentId: context.agentId ?? null,
        toolId: context.toolId ?? null,
        collection,
        decision,
        correlationId: context.correlationId,
        fieldCount,
        createdAt: new Date(),
      } as never,
    });
  }

  private async effectiveRules(
    collection: string,
    context: PrivacyCallContext,
  ): Promise<Map<string, FieldPolicyRule>> {
    const rows = await this.policies().findMany({
      filter: { collection, enabled: true },
      limit: 10000,
    });
    const rules = new Map<string, FieldPolicyRule>();
    const restrictiveness = (action: FieldAction): number => {
      switch (action) {
        case 'OMIT':
          return 3;
        case 'REDACT':
          return 2;
        case 'PARTIAL_MASK':
          return 1;
        case 'ALLOW':
        default:
          return 0;
      }
    };
    // Pass 0: global rules only (agentId === null && toolId === null).
    // These form the floor that no specific rule may lift.
    for (const row of rows) {
      if (row.agentId !== null || row.toolId !== null) continue;
      const policy = toPolicy(row);
      const existing = rules.get(policy.field);
      // Among globals the most restrictive wins.
      if (
        existing &&
        restrictiveness(existing.action) > restrictiveness(policy.action)
      ) {
        continue;
      }
      rules.set(policy.field, {
        action: policy.action,
        maskSuffix: policy.maskSuffix,
      });
    }
    // Pass 1: matching specific rules (agent/tool scoped) may tighten but
    // never lift a more restrictive global decision.
    for (const row of rows) {
      if (row.agentId === null && row.toolId === null) continue;
      const agentMatch =
        row.agentId === null || row.agentId === context.agentId;
      const toolMatch = row.toolId === null || row.toolId === context.toolId;
      if (!agentMatch || !toolMatch) continue;
      const policy = toPolicy(row);
      const existing = rules.get(policy.field);
      // Global floor: a specific rule cannot lift a more restrictive global.
      if (
        existing &&
        restrictiveness(existing.action) > restrictiveness(policy.action)
      ) {
        continue;
      }
      // Apply if tightening or equal/higher restrictiveness.
      if (
        !existing ||
        restrictiveness(policy.action) >= restrictiveness(existing.action)
      ) {
        rules.set(policy.field, {
          action: policy.action,
          maskSuffix: policy.maskSuffix,
        });
      }
    }
    return rules;
  }

  public async sanitizeRecords(input: {
    collection: string;
    records: ReadonlyArray<Record<string, unknown>>;
    context: PrivacyCallContext;
  }): Promise<SanitizeResult> {
    const { collection, records, context } = input;
    if (!context.actorUserId || !context.correlationId || !collection) {
      throw new PrivacyGuardDeniedError();
    }
    let rules: Map<string, FieldPolicyRule>;
    try {
      rules = await this.effectiveRules(collection, context);
    } catch {
      throw new PrivacyGuardDeniedError();
    }
    if (rules.size === 0) {
      await this.writeAudit(context, collection, 'denied', 0).catch(() => {});
      throw new PrivacyGuardDeniedError();
    }
    let sanitized: ReturnType<typeof sanitizeAiRecords>;
    try {
      sanitized = sanitizeAiRecords(records, rules);
    } catch {
      await this.writeAudit(context, collection, 'denied', 0).catch(() => {});
      throw new PrivacyGuardDeniedError();
    }
    const fieldCount =
      sanitized.summary.allowedFields +
      sanitized.summary.redactedFields +
      sanitized.summary.omittedFields;
    try {
      await this.writeAudit(context, collection, 'sanitized', fieldCount);
    } catch {
      // A request whose audit trail cannot be written is refused, never served.
      throw new PrivacyGuardDeniedError();
    }
    return {
      records: sanitized.records,
      summary: sanitized.summary,
      correlationId: context.correlationId,
    };
  }

  public async listPolicies(): Promise<PrivacyPolicyRecord[]> {
    const rows = await this.policies().findMany({
      limit: 10000,
    });
    return rows
      .map(toPolicy)
      .sort(
        (a, b) =>
          a.collection.localeCompare(b.collection) ||
          a.field.localeCompare(b.field) ||
          a.id - b.id,
      );
  }

  public async createPolicy(
    input: PrivacyPolicyInput,
  ): Promise<PrivacyPolicyRecord> {
    const created = await this.policies().createOne({
      values: {
        collection: input.collection,
        field: input.field,
        action: input.action,
        agentId: input.agentId ?? null,
        toolId: input.toolId ?? null,
        maskSuffix: input.maskSuffix ?? null,
        enabled: input.enabled ?? true,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never,
    });
    return toPolicy(created as unknown as PolicyRow);
  }

  public async updatePolicy(
    id: number,
    input: Partial<PrivacyPolicyInput>,
  ): Promise<PrivacyPolicyRecord> {
    const updated = await this.policies().updateOne({
      filter: { id },
      values: { ...input, updatedAt: new Date() } as never,
    });
    if (!updated) throw new PrivacyGuardDeniedError('Policy not found.');
    return toPolicy(updated as unknown as PolicyRow);
  }

  public async deletePolicy(id: number): Promise<void> {
    await this.policies().deleteOne({ filter: { id } });
  }

  public async listAuditEvents(limit: number): Promise<PrivacyAuditRecord[]> {
    const rows = await this.audit().findMany({
      limit: Math.min(Math.max(Math.trunc(limit) || 50, 1), 200),
    });
    return rows as unknown as PrivacyAuditRecord[];
  }
}
