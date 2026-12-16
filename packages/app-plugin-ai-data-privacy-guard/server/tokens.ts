import {
  createServiceToken,
  type ServiceToken,
} from '@nocobase/service-provider';

export type FieldAction = 'ALLOW' | 'OMIT' | 'REDACT' | 'PARTIAL_MASK';

export interface PrivacyPolicyRecord {
  readonly id: number;
  readonly collection: string;
  readonly field: string;
  readonly action: FieldAction;
  readonly agentId: string | null;
  readonly toolId: string | null;
  readonly maskSuffix: number | null;
  readonly enabled: boolean;
}

export interface PrivacyPolicyInput {
  readonly collection: string;
  readonly field: string;
  readonly action: FieldAction;
  readonly agentId?: string | null;
  readonly toolId?: string | null;
  readonly maskSuffix?: number | null;
  readonly enabled?: boolean;
}

export interface PrivacyCallContext {
  readonly actorUserId: string;
  readonly agentId?: string | null;
  readonly toolId?: string | null;
  readonly correlationId: string;
}

export interface SanitizeSummary {
  readonly allowedFields: number;
  readonly redactedFields: number;
  readonly omittedFields: number;
  readonly patternRedactions: number;
}

export interface SanitizeResult {
  readonly records: ReadonlyArray<Record<string, unknown>>;
  readonly summary: SanitizeSummary;
  readonly correlationId: string;
}

export interface PrivacyAuditRecord {
  readonly id: number;
  readonly actorUserId: string;
  readonly agentId: string | null;
  readonly toolId: string | null;
  readonly collection: string;
  readonly decision: string;
  readonly correlationId: string;
  readonly fieldCount: number;
  readonly createdAt?: unknown;
}

export interface AiDataPrivacyGuardService {
  sanitizeRecords(input: {
    collection: string;
    records: ReadonlyArray<Record<string, unknown>>;
    context: PrivacyCallContext;
  }): Promise<SanitizeResult>;
  listPolicies(): Promise<PrivacyPolicyRecord[]>;
  createPolicy(input: PrivacyPolicyInput): Promise<PrivacyPolicyRecord>;
  updatePolicy(
    id: number,
    input: Partial<PrivacyPolicyInput>,
  ): Promise<PrivacyPolicyRecord>;
  deletePolicy(id: number): Promise<void>;
  listAuditEvents(limit: number): Promise<PrivacyAuditRecord[]>;
}

export class PrivacyGuardDeniedError extends Error {
  public readonly code = 'AI_PRIVACY_DENIED';

  public constructor(message = 'AI privacy guard denied this request.') {
    super(message);
    this.name = 'PrivacyGuardDeniedError';
  }
}

export const aiDataPrivacyGuardServiceToken: ServiceToken<AiDataPrivacyGuardService> =
  createServiceToken<AiDataPrivacyGuardService>(
    '@nocobase/app-plugin-ai-data-privacy-guard/service',
  );

/** Settings item checked by the administration page and API (`read` / `configure`). */
export const AI_PRIVACY_GUARD_SETTINGS_ID = 'aiPrivacyGuard.configuration';
