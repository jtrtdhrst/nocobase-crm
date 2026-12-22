import {
  authorizationToken,
  type AuthorizationEnv,
} from '@nocobase/app-plugin-authorization';
import { AuthorizationDeniedError } from '@nocobase/authorization/core';
import type { Application } from '@nocobase/app-server/application';
import {
  authenticationToken,
  type AuthEnv,
} from '@nocobase/app-plugin-authentication';
import {
  ApiError,
  apiErrorHandler,
  apiErrorResponse,
  apiErrorResponses,
  apiValidator,
  dataResponse,
  defineApiRoutes,
  defineRepositoryApiRoutes,
  describeRoute,
  cliRoute,
  executeIdempotentMutation,
} from '@nocobase/app-server/router';
import {
  databaseManagerToken,
  isUniqueConstraintViolation,
  RepositoryError,
  type DatabaseConnection,
  type DatabaseManager,
  type FilterAst,
  type FilterBuilder,
  type RepositoryPolicy,
  type RepositoryRecord,
} from '@nocobase/db';
import {
  LifecycleError,
  lifecycleErrorFields,
  type LifecycleRuntime,
} from '@nocobase/lifecycle';
import type { AuthorizationContext } from '@nocobase/app-plugin-authorization/server';
import { serverFileRepositoryManagerToken } from '@nocobase/app-plugin-file/server';
import { driveManagerToken } from '@nocobase/app-server/drive';
import { mailServiceToken } from '@nocobase/app-plugin-mail/server';
import { notificationServiceToken } from '@nocobase/app-plugin-notification/server';
import { userScopeServiceToken } from '@nocobase/app-plugin-users/server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { z } from 'zod';

import {
  clientRelationshipResource,
  companyResource,
  contactResource,
  leadResource,
  matterResource,
  opportunityResource,
  taskResource,
} from '../crm-resources.js';
import {
  COMPANY_VAT_LIFECYCLE,
  companyVatMappedFields,
  registryClearValues,
  vatLookupInput,
} from '../lifecycles/company-vat.js';
import { crmLifecycleRuntimeToken } from '../providers/crm.js';
import {
  computeLegalDeadlineRisk,
  LEGAL_RISK_FLAGS,
  LEGAL_RISK_LEVELS,
  summarizeLegalRisk,
} from '../providers/legal-deadline-risk.js';
import {
  isValidPolishNip,
  normalizeNip,
  VatRegistryError,
  vatRegistryToken,
  type VatRegistryLookup,
} from '../providers/vat-registry.js';

const companyFields = [
  'id',
  'name',
  'industry',
  'website',
  'phone',
  'address',
  'ownerId',
  'nip',
  'regon',
  'krs',
  'legalForm',
  'vatStatus',
  'workingAddress',
  'residenceAddress',
  'legalName',
  'tradingName',
  'businessStatus',
  'businessStartDate',
  'businessEndDate',
  'primaryPkdCode',
  'pkdCodes',
  'activityAddresses',
  'vatLookupStatus',
  'vatLookupStatusChangedAt',
  'vatLookupDate',
  'vatLookupCompletedAt',
  'vatRequestId',
  'vatLookupError',
];
const companyWriteFields = [
  'name',
  'industry',
  'website',
  'phone',
  'address',
  'nip',
  'regon',
  'krs',
  'legalForm',
  'vatStatus',
  'workingAddress',
  'residenceAddress',
  'legalName',
  'tradingName',
  'businessStatus',
  'businessStartDate',
  'businessEndDate',
  'primaryPkdCode',
  'pkdCodes',
  'activityAddresses',
];
const contactFields = [
  'id',
  'companyId',
  'firstName',
  'lastName',
  'email',
  'phone',
  'title',
  'ownerId',
];
const contactEditFields = ['firstName', 'lastName', 'email', 'phone', 'title'];
const opportunityFields = [
  'id',
  'companyId',
  'contactId',
  'title',
  'amountCents',
  'expectedCloseDate',
  'currency',
  'stage',
  'statusChangedAt',
  'lifecycleVersion',
  'lifecycleDefinition',
  'ownerId',
];
const opportunityEditFields = [
  'title',
  'amountCents',
  'expectedCloseDate',
  'currency',
];
const taskFields = [
  'id',
  'subject',
  'activityType',
  'description',
  'dueAt',
  'status',
  'statusChangedAt',
  'ownerId',
  'companyId',
  'opportunityId',
  'contactId',
  'leadId',
  'projectId',
  'priority',
  'timeEstimateMinutes',
  'assigneeId',
];
const taskEditFields = [
  'subject',
  'activityType',
  'description',
  'dueAt',
  'status',
];
const leadFields = [
  'id',
  'title',
  'companyId',
  'contactId',
  'labels',
  'ownerId',
  'convertedOpportunityId',
  'convertedAt',
  'sourceMailAccountId',
  'sourceMailMessageId',
  'sourceMailSender',
  'sourceMailReceivedAt',
  'rejectedAt',
  'intakeSource',
  'intakeSummary',
  'requestedOutcome',
  'prospectStatus',
];
const matterFields = [
  'id',
  'matterNumber',
  'title',
  'description',
  'status',
  'clientCompanyId',
  'clientContactId',
  'leadId',
  'opportunityId',
  'ownerId',
  'openedAt',
  'closedAt',
];
const relationshipFields = [
  'id',
  'leadId',
  'opportunityId',
  'contactId',
  'companyId',
  'partyRole',
  'ownerId',
];
const LEAD_INTAKE_SOURCES = [
  'manual',
  'email',
  'phone',
  'website',
  'referral',
  'other',
] as const;
// `converted` arrives only through lead conversion; the edit form may move
// a prospect between the pre-conversion states.
const LEAD_EDITABLE_PROSPECT_STATUSES = [
  'new',
  'contacted',
  'qualified',
  'disqualified',
] as const;
const PARTY_ROLES = ['client', 'other_party', 'representative'] as const;
const taskPickerFields = [
  'id',
  'subject',
  'activityType',
  'status',
  'companyId',
  'opportunityId',
  'leadId',
  'projectId',
];
const PROJECT_STATUSES = [
  'planned',
  'in_progress',
  'on_hold',
  'completed',
  'cancelled',
] as const;
const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().regex(/^\d{13}\.[0-9a-f-]{36}$/i),
});
/**
 * Matches a lead that is still waiting for a human decision. Written as a
 * Filter AST because the `{ field: value }` shorthand rejects datetime Fields
 * such as `rejectedAt`.
 */
const undecidedLeadFilter = (leadId: string): FilterAst => ({
  kind: 'filter',
  version: 1,
  collection: 'crmLeads',
  root: {
    kind: 'group',
    logic: 'and',
    items: [
      { kind: 'condition', path: ['id'], operator: '$eq', value: leadId },
      {
        kind: 'condition',
        path: ['convertedOpportunityId'],
        operator: '$empty',
      },
      { kind: 'condition', path: ['rejectedAt'], operator: '$empty' },
    ],
  },
});
const taskTimeEntrySchema = z
  .strictObject({
    startedAt: z.string().datetime(),
    endedAt: z.string().datetime(),
    note: z.string().trim().max(5000).optional(),
    tags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  })
  .superRefine((entry, context) => {
    if (Date.parse(entry.endedAt) <= Date.parse(entry.startedAt)) {
      context.addIssue({
        code: 'custom',
        message: 'End time must be after start time.',
        path: ['endedAt'],
      });
    }
  });
const taskTimeEntryRecordSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  userId: z.string(),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  durationSeconds: z.number().int().min(1),
  note: z.string().optional(),
  tags: z.array(z.string()).optional(),
});
// Registry list fields are JSON arrays of normalized strings: PKD codes and
// full activity-address lines. Bounded so a client cannot store an unbounded
// document in the company record.
const pkdCodesSchema = z.array(z.string().trim().min(1).max(16)).max(100);
const activityAddressesSchema = z
  .array(z.string().trim().min(1).max(500))
  .max(50);

// Polish identifiers are stored as digits only; spaces and dashes in a
// formatted value are presentation, not identity.
const companyCreateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(255),
    industry: z.string().max(128).optional(),
    website: z.string().max(255).optional(),
    phone: z.string().max(64).optional(),
    address: z.string().max(500).optional(),
    nip: z.string().trim().max(32).optional(),
    regon: z.string().max(20).optional(),
    krs: z.string().max(20).optional(),
    legalForm: z.string().trim().min(1).max(128).optional(),
    vatStatus: z.string().max(32).optional(),
    workingAddress: z.string().max(500).optional(),
    residenceAddress: z.string().max(500).optional(),
    legalName: z.string().trim().max(255).optional(),
    tradingName: z.string().trim().max(255).optional(),
    businessStatus: z.string().trim().max(32).optional(),
    businessStartDate: z.iso.date().optional(),
    businessEndDate: z.iso.date().optional(),
    primaryPkdCode: z.string().trim().max(16).optional(),
    pkdCodes: pkdCodesSchema.optional(),
    activityAddresses: activityAddressesSchema.optional(),
    // Which of the mapped fields above the registry preview filled: the
    // server records only the rest as manually entered.
    registryFields: z.array(z.string().max(64)).max(20).optional(),
  })
  .superRefine((input, context) => {
    if (input.nip && !isValidPolishNip(input.nip)) {
      context.addIssue({
        code: 'custom',
        message: 'Enter a valid Polish NIP.',
        path: ['nip'],
      });
    }
  });
const companyUpdateSchema = z
  .strictObject({
    values: z
      .strictObject({
        name: z.string().trim().min(1).max(255).optional(),
        industry: z.string().max(128).optional(),
        website: z.string().max(255).optional(),
        phone: z.string().max(64).optional(),
        address: z.string().max(500).optional(),
        nip: z.string().trim().max(32).nullable().optional(),
        regon: z.string().max(20).nullable().optional(),
        krs: z.string().max(20).nullable().optional(),
        legalForm: z.string().trim().max(128).nullable().optional(),
        vatStatus: z.string().max(32).nullable().optional(),
        workingAddress: z.string().max(500).nullable().optional(),
        residenceAddress: z.string().max(500).nullable().optional(),
        legalName: z.string().trim().max(255).nullable().optional(),
        tradingName: z.string().trim().max(255).nullable().optional(),
        businessStatus: z.string().trim().max(32).nullable().optional(),
        businessStartDate: z.iso.date().nullable().optional(),
        businessEndDate: z.iso.date().nullable().optional(),
        primaryPkdCode: z.string().trim().max(16).nullable().optional(),
        pkdCodes: pkdCodesSchema.nullable().optional(),
        activityAddresses: activityAddressesSchema.nullable().optional(),
      })
      .refine((values) => Object.keys(values).length > 0),
  })
  .superRefine((input, context) => {
    if (input.values.nip && !isValidPolishNip(input.values.nip)) {
      context.addIssue({
        code: 'custom',
        message: 'Enter a valid Polish NIP.',
        path: ['values', 'nip'],
      });
    }
  });
const companyLookupSchema = z
  .strictObject({
    nip: z.string().trim().min(1).max(32),
    id: z.string().min(1).max(64).optional(),
  })
  .refine((input) => isValidPolishNip(input.nip), {
    message: 'Enter a valid Polish NIP.',
    path: ['nip'],
  });
const companyIdSchema = z.object({ id: z.string().min(1).max(64) });
const reviewResolveSchema = z
  .strictObject({
    action: z.enum(['assign', 'outdated']),
    contactId: z.string().min(1).max(64).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((input) => input.action !== 'assign' || Boolean(input.contactId), {
    message: 'Select the contact person that receives the address.',
    path: ['contactId'],
  });
const projectFields = [
  'id',
  'title',
  'description',
  'sourceOpportunityId',
  'companyId',
  'contactId',
  'ownerId',
  'status',
  'createdAt',
  'updatedAt',
] as const;
const contactCreateSchema = z.strictObject({
  companyId: z.string().min(1).max(64).optional(),
  firstName: z.string().min(1).max(128),
  lastName: z.string().min(1).max(128),
  email: z.string().email().max(255).optional(),
  phone: z.string().max(64).optional(),
  title: z.string().max(128).optional(),
});
const opportunityCreateSchema = z
  .strictObject({
    companyId: z.string().min(1).max(64).optional(),
    contactId: z.string().min(1).max(64).optional(),
    title: z.string().min(1).max(255),
    amountCents: z.number().int().min(0).optional(),
    expectedCloseDate: z.iso.date().optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
  })
  .refine((value) => Boolean(value.companyId || value.contactId), {
    message: 'Select an organization or a contact person.',
  });
const leadCreateSchema = z.strictObject({
  title: z.string().trim().min(1).max(255),
  companyId: z.string().min(1).max(64).optional(),
  contactId: z.string().min(1).max(64).optional(),
  labels: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  intakeSource: z.enum(LEAD_INTAKE_SOURCES).optional(),
  intakeSummary: z.string().trim().max(1000).optional(),
  requestedOutcome: z.string().trim().max(1000).optional(),
});
const leadUpdateSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(255).optional(),
    companyId: z.string().min(1).max(64).nullable().optional(),
    contactId: z.string().min(1).max(64).nullable().optional(),
    labels: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    intakeSource: z.enum(LEAD_INTAKE_SOURCES).nullable().optional(),
    intakeSummary: z.string().trim().max(1000).nullable().optional(),
    requestedOutcome: z.string().trim().max(1000).nullable().optional(),
    prospectStatus: z.enum(LEAD_EDITABLE_PROSPECT_STATUSES).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
const mailLeadCaptureSchema = z.strictObject({
  accountId: z.string().min(1).max(64),
  messageId: z.string().min(1).max(128),
});
const clientRelationshipCreateSchema = z
  .strictObject({
    partyRole: z.enum(PARTY_ROLES).default('client'),
    leadId: z.string().min(1).max(64).optional(),
    opportunityId: z.string().min(1).max(64).optional(),
    contactId: z.string().min(1).max(64).optional(),
    companyId: z.string().min(1).max(64).optional(),
  })
  .refine((value) => Boolean(value.leadId) !== Boolean(value.opportunityId), {
    message: 'Select exactly one lead or opportunity.',
  })
  .refine((value) => Boolean(value.contactId || value.companyId), {
    message: 'Select a contact person or an organization.',
  });
const MATTER_STATUSES = ['open', 'pending', 'closed'] as const;
const matterCreateSchema = z.strictObject({
  matterNumber: z.string().trim().min(1).max(64).optional(),
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(5000).optional(),
  status: z.enum(MATTER_STATUSES).default('open'),
  clientCompanyId: z.string().min(1).max(64).optional(),
  clientContactId: z.string().min(1).max(64).optional(),
  leadId: z.string().min(1).max(64).optional(),
  opportunityId: z.string().min(1).max(64).optional(),
});
const leadMatterLinkSchema = z.strictObject({
  matterId: z.string().min(1).max(64),
});
const leadTaskLinkSchema = z.strictObject({
  taskId: z.string().min(1).max(64),
});
const leadTaskCreateSchema = z.strictObject({
  subject: z.string().trim().min(1).max(255),
  description: z.string().max(5000).optional(),
});
const leadOptionsQuerySchema = z.object({
  purpose: z.enum(['viewRelated', 'create', 'edit']).default('viewRelated'),
});
const taskCreateSchema = z.strictObject({
  subject: z.string().min(1).max(255),
  activityType: z
    .enum(['call', 'meeting', 'email', 'follow_up', 'task'])
    .default('task'),
  description: z.string().max(5000).optional(),
  dueAt: z.string().datetime().optional(),
  companyId: z.string().min(1).max(64).optional(),
  opportunityId: z.string().min(1).max(64).optional(),
  contactId: z.string().min(1).max(64).optional(),
  /** A delivery task belongs to a project; sales tasks stay on the opportunity. */
  projectId: z.string().min(1).max(64).optional(),
});
const LEGAL_DEADLINE_TYPES = [
  'court_procedural',
  'statute_of_limitations',
  'contractual',
  'document_filing',
  'response_to_demand',
  'execution_obligation',
  'other',
] as const;
const LEGAL_VERIFICATION_STATUSES = ['unverified', 'verified'] as const;
const LEGAL_CONFIRMATION_OUTCOMES = ['confirmed', 'rejected'] as const;
const LEGAL_FULFILLMENT_STATUSES = [
  'open',
  'in_progress',
  'fulfilled',
  'missed',
  'cancelled',
] as const;
const legalCaseCreateSchema = z.strictObject({
  caseNumber: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(255),
});
const legalDeadlineCreateSchema = z.strictObject({
  title: z.string().trim().min(1).max(255),
  type: z.enum(LEGAL_DEADLINE_TYPES),
  dueAt: z.string().datetime(),
  caseId: z.string().min(1).max(64),
  source: z.string().trim().max(500).optional(),
  calculationBasis: z.string().max(5000).optional(),
  responsibleId: z.string().min(1).max(64),
  verificationStatus: z.enum(LEGAL_VERIFICATION_STATUSES).default('unverified'),
  fulfillmentStatus: z.enum(LEGAL_FULFILLMENT_STATUSES).default('open'),
  isCritical: z.boolean().default(false),
  notes: z.string().max(5000).optional(),
});
const legalDeadlineUpdateSchema = z.strictObject({
  values: z
    .strictObject({
      title: z.string().trim().min(1).max(255).optional(),
      type: z.enum(LEGAL_DEADLINE_TYPES).optional(),
      dueAt: z.string().datetime().optional(),
      caseId: z.string().min(1).max(64).optional(),
      source: z.string().trim().max(500).nullable().optional(),
      calculationBasis: z.string().max(5000).nullable().optional(),
      responsibleId: z.string().min(1).max(64).optional(),
      verificationStatus: z.enum(LEGAL_VERIFICATION_STATUSES).optional(),
      fulfillmentStatus: z.enum(LEGAL_FULFILLMENT_STATUSES).optional(),
      isCritical: z.boolean().optional(),
      notes: z.string().max(5000).nullable().optional(),
    })
    .refine((values) => Object.keys(values).length > 0),
});
/** The counts the at-risk view and the reminder indicators read. */
const legalRiskSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  atRisk: z.number().int().nonnegative(),
  critical: z.number().int().nonnegative(),
  warning: z.number().int().nonnegative(),
  attention: z.number().int().nonnegative(),
  fulfilled: z.number().int().nonnegative(),
  flags: z.record(z.enum(LEGAL_RISK_FLAGS), z.number().int().nonnegative()),
  byLevel: z.record(z.enum(LEGAL_RISK_LEVELS), z.number().int().nonnegative()),
  byFulfillmentStatus: z.record(z.string(), z.number().int().nonnegative()),
});
const legalDeadlineEventSchema = z.object({
  id: z.string(),
  deadlineId: z.string(),
  field: z.string(),
  fromValue: z.string().nullable(),
  toValue: z.string(),
  changedById: z.string(),
  changedAt: z.unknown(),
});
const legalDeadlineConfirmSchema = z.strictObject({
  outcome: z.enum(LEGAL_CONFIRMATION_OUTCOMES).default('confirmed'),
  note: z.string().max(5000).optional(),
});
const fireSchema = z.strictObject({
  transition: z.string().min(1).max(64),
  input: z.unknown().optional(),
  expectVersion: z.number().int().min(0).optional(),
});
const opportunityActivitySchema = z.strictObject({
  subject: z.string().trim().min(1).max(255),
  description: z.string().max(5000).optional(),
  dueAt: z.string().datetime().optional(),
});
const opportunityActivityIdempotencyHeaderSchema = z.object({
  'idempotency-key': z
    .string()
    .regex(/^\d{13}\.[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu),
});

// The file plugin's fixed columns. A business collection adds its own columns
// beside them; the storage disk and key stay server-owned.
const attachmentFileFields = [
  'id',
  'disk',
  'key',
  'filename',
  'ext',
  'mimeType',
  'size',
  'createdAt',
  'updatedAt',
] as const;

const customerTypeSchema = z.enum(['company', 'contact']);
const customerParamSchema = z.object({
  type: customerTypeSchema,
  id: z.string().min(1).max(64),
});
const customerAttachmentParamSchema = customerParamSchema.extend({
  attachmentId: z.string().uuid(),
});
const customerNoteFields = {
  kind: z.enum(['note', 'decision', 'arrangement', 'meeting', 'email']),
  title: z.string().trim().min(1).max(255),
  body: z.string().max(5000).optional(),
  occurredAt: z.string().datetime(),
  direction: z.enum(['inbound', 'outbound']).optional(),
  address: z.string().trim().max(255).optional(),
  contactId: z.string().max(64).optional(),
  matterId: z.string().max(64).optional(),
};
/**
 * The email rule shared by note create and update: an email keeps the other
 * address, and only an email carries one.
 */
function customerNoteEmailIssue(values: {
  kind?: string;
  address?: string | null;
}): { message: string; path: string[] } | null {
  if (values.kind === 'email' && !values.address) {
    return {
      message: 'An email record needs the other address.',
      path: ['address'],
    };
  }
  if (values.kind !== 'email' && values.address) {
    return {
      message: 'Only an email record carries an address.',
      path: ['address'],
    };
  }
  return null;
}

/** Rejects a note whose effective values break the email rule. */
function assertCustomerNoteEmail(kind: string, address: string | null): void {
  const issue = customerNoteEmailIssue({ kind, address });
  if (!issue) return;
  throw new ApiError({
    status: 'INVALID_ARGUMENT',
    reason: 'CRM_NOTE_EMAIL_ADDRESS',
    domain: 'crm',
    message: issue.message,
  });
}

const customerNoteValuesSchema = z
  .strictObject(customerNoteFields)
  .superRefine((values, context) => {
    const issue = customerNoteEmailIssue(values);
    if (issue) context.addIssue({ code: 'custom', ...issue });
  });
const customerNotePatchSchema = z.strictObject(customerNoteFields).partial();

const LEGAL_CONFIRMATION_FIELDS = [
  'confirmedById',
  'confirmedAt',
  'confirmationOutcome',
  'confirmationNote',
] as const;

const LEGAL_CONFIRMATION_CLEARED = {
  confirmedById: null,
  confirmedAt: null,
  confirmationOutcome: null,
  confirmationNote: null,
} as const;

/**
 * Whether a critical deadline carries a usable four-eyes confirmation: a
 * confirmation by someone other than the responsible person, with an outcome
 * that allows verification.
 */
function hasLegalSecondConfirmation(deadline: {
  readonly responsibleId?: string | null;
  readonly confirmedById?: string | null;
  readonly confirmedAt?: string | Date | null;
  readonly confirmationOutcome?: string | null;
}): boolean {
  return (
    Boolean(deadline.confirmedById) &&
    Boolean(deadline.confirmedAt) &&
    deadline.confirmationOutcome === 'confirmed' &&
    deadline.confirmedById !== deadline.responsibleId
  );
}

function legalSecondConfirmationRequired(): ApiError {
  return new ApiError({
    status: 'FAILED_PRECONDITION',
    reason: 'LEGAL_SECOND_CONFIRMATION_REQUIRED',
    domain: 'crm',
    message:
      'A critical legal deadline needs a confirmation by a second person, different from the responsible person, before it can be verified.',
  });
}

/** A lifecycle refusal as the standard error body; anything else rethrown. */
function toApiError(error: unknown): unknown {
  if (!(error instanceof LifecycleError)) return error;
  const fields = lifecycleErrorFields(error, { inputField: 'input' });
  return fields ? new ApiError({ ...fields, domain: 'crm' }) : error;
}

const denied = (decision: { effect: string }): AuthorizationDeniedError =>
  new AuthorizationDeniedError(decision as never);

function relationId(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (
    value &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string'
  ) {
    return value.id;
  }
  return null;
}

async function requirePolicies(
  authorization: AuthorizationContext,
  resourceId: string,
  action: string,
  tables: readonly string[],
) {
  const decision = await authorization.authorize({
    resource: { type: 'composite', id: resourceId },
    action,
  });
  const policies = decision.conditions?.database;
  if (decision.effect === 'deny') throw denied(decision);
  for (const table of tables) {
    if (!policies?.[table]) throw denied(decision);
  }
  return { decision, policies: policies as Record<string, never> };
}

function allowServerGeneratedCreateFields(
  policy: unknown,
  fields: readonly string[],
): unknown {
  const createPolicy = policy as {
    create?: true | { fields?: readonly string[]; scope?: unknown };
  };
  if (!createPolicy.create) {
    throw new Error('The CRM create policy is missing its field permissions.');
  }
  if (createPolicy.create === true) {
    return {
      ...createPolicy,
      read: { scope: true, fields: ['id'] },
      create: true,
    };
  }
  return {
    ...createPolicy,
    read: { scope: true, fields: ['id'] },
    create: {
      ...createPolicy.create,
      scope: createPolicy.create.scope ?? true,
      fields: [...new Set([...(createPolicy.create.fields ?? []), ...fields])],
    },
  };
}

function allowServerInternalReadFields(
  policy: unknown,
  fields: readonly string[],
): unknown {
  const value = policy as {
    read?: true | { fields?: readonly string[]; scope?: unknown };
  };
  if (!value.read) {
    throw new Error('The CRM company read policy is missing its scope.');
  }
  if (value.read === true) return policy;
  return {
    ...value,
    read: {
      ...value.read,
      fields: [...new Set([...(value.read.fields ?? []), ...fields])],
    },
  };
}

function allowServerGeneratedUpdateFields(
  policy: unknown,
  fields: readonly string[],
): RepositoryPolicy<RepositoryRecord> {
  const updatePolicy = policy as {
    update?: true | { fields?: readonly string[]; scope?: unknown };
  };
  if (!updatePolicy.update) {
    throw new Error('The CRM update policy is missing its field permissions.');
  }
  if (updatePolicy.update === true) {
    return updatePolicy as RepositoryPolicy<RepositoryRecord>;
  }
  return {
    ...updatePolicy,
    update: {
      ...updatePolicy.update,
      scope: updatePolicy.update.scope ?? true,
      fields: [...new Set([...(updatePolicy.update.fields ?? []), ...fields])],
    },
  } as unknown as RepositoryPolicy<RepositoryRecord>;
}

const INTERNAL_COMPANY_CREATE_FIELDS = [
  'id',
  'ownerId',
  'vatLifecycleDefinition',
  'vatLookupStatus',
  'vatLookupStatusChangedAt',
  'vatLifecycleVersion',
  'vatLookupGeneration',
  'vatLookupSnapshot',
  'vatLookupManualFields',
] as const;
const PRIVATE_COMPANY_FIELDS = [
  'vatLookupSnapshot',
  'vatLookupManualFields',
] as const;

function normalizedCompanyValues<T extends Record<string, unknown>>(
  values: T,
): T {
  if (!Object.hasOwn(values, 'nip')) return values;
  const nip = typeof values.nip === 'string' ? normalizeNip(values.nip) : '';
  return {
    ...values,
    nip: nip || null,
  };
}

function companyManualFields(
  current: Record<string, unknown>,
  values: Record<string, unknown>,
  existing: readonly string[] | null | undefined,
): string[] {
  const fields = new Set(
    (existing ?? []).filter((field) =>
      companyVatMappedFields().includes(field),
    ),
  );
  for (const field of companyVatMappedFields()) {
    if (
      Object.hasOwn(values, field) &&
      String((current[field] as string) ?? '') !==
        String((values[field] as string) ?? '')
    ) {
      fields.add(field);
    }
  }
  return [...fields];
}

function vatRegistryApiError(error: unknown): unknown {
  if (!(error instanceof VatRegistryError)) return error;
  const status =
    error.code === 'INVALID_NIP' || error.code.endsWith('_HTTP_400')
      ? 'INVALID_ARGUMENT'
      : error.code.endsWith('_HTTP_429')
        ? 'RESOURCE_EXHAUSTED'
        : error.code === 'VAT_REGISTRY_TIMEOUT' ||
            error.code.endsWith('_HTTP_408')
          ? 'DEADLINE_EXCEEDED'
          : 'UNAVAILABLE';
  return new ApiError({
    status,
    reason: error.code,
    domain: 'crm',
    message: error.message,
  });
}

function companyLookupData(result: VatRegistryLookup): Record<string, unknown> {
  const subject = result.subject;
  return {
    kind: result.kind,
    nip: result.nip,
    date: result.date,
    completedAt: result.completedAt,
    requestId: result.requestId,
    subject: subject
      ? {
          name: subject.name,
          regon: subject.regon ?? null,
          krs: subject.krs ?? null,
          vatStatus: subject.statusVat ?? null,
          workingAddress: subject.workingAddress ?? null,
          residenceAddress: subject.residenceAddress ?? null,
        }
      : null,
  };
}

export default defineApiRoutes(async (app: Application) => {
  const database: DatabaseManager = app.container.resolve(databaseManagerToken);
  const connection = database.connection();
  const auth = app.container.resolve(authenticationToken);
  const authorization = app.container.resolve(authorizationToken);
  const vatRegistry = app.container.resolve(vatRegistryToken);
  const mailService = app.container.resolve(mailServiceToken);
  const notificationService = app.container.resolve(notificationServiceToken);
  const userScopes = app.container.resolve(userScopeServiceToken);
  const runtime: LifecycleRuntime = app.container.resolve(
    crmLifecycleRuntimeToken,
  );

  const repositoryRoutes = defineRepositoryApiRoutes({
    repositories: [
      {
        name: 'crmCompanies',
        collection: 'crmCompanies',
        policy: {
          read: { scope: true, fields: companyFields },
          update: { scope: true, fields: companyWriteFields },
          create: false,
          delete: { scope: true },
        },
        actions: {
          findMany: { maxLimit: 100 },
          findOne: {},
          count: {},
          deleteOne: {},
        },
      },
      {
        name: 'crmContacts',
        collection: 'crmContacts',
        policy: {
          read: { scope: true, fields: contactFields },
          update: { scope: true, fields: contactEditFields },
          create: false,
          delete: { scope: true },
        },
        actions: {
          findMany: { maxLimit: 100 },
          findOne: {},
          count: {},
          updateOne: {},
          deleteOne: {},
        },
      },
      {
        name: 'crmOpportunities',
        collection: 'crmOpportunities',
        policy: {
          read: { scope: true, fields: opportunityFields },
          update: { scope: true, fields: opportunityEditFields },
          create: false,
          delete: { scope: true },
        },
        actions: {
          findMany: { maxLimit: 100 },
          findOne: {},
          count: {},
          updateOne: {},
          deleteOne: {},
        },
      },
      {
        name: 'crmLeads',
        collection: 'crmLeads',
        policy: {
          read: { scope: true, fields: leadFields },
          update: false,
          create: false,
          delete: false,
        },
        actions: {
          findMany: { maxLimit: 100 },
          findOne: {},
          count: {},
        },
      },
      {
        name: 'crmTasks',
        collection: 'crmTasks',
        policy: {
          read: { scope: true, fields: taskFields },
          update: { scope: true, fields: taskEditFields },
          create: false,
          delete: { scope: true },
        },
        actions: {
          findMany: { maxLimit: 100 },
          findOne: {},
          count: {},
          updateOne: {},
          deleteOne: {},
        },
      },
      {
        name: 'crmClientRelationships',
        collection: 'crmClientRelationships',
        policy: {
          read: { scope: true, fields: relationshipFields },
          update: {
            scope: true,
            fields: ['partyRole', 'contactId', 'companyId'],
          },
          create: false,
          delete: { scope: true },
        },
        actions: {
          findMany: { maxLimit: 100 },
          findOne: {},
          count: {},
          updateOne: {},
          deleteOne: {},
        },
      },
      {
        name: 'crmMatters',
        collection: 'crmMatters',
        policy: {
          read: { scope: true, fields: matterFields },
          update: {
            scope: true,
            fields: [
              'matterNumber',
              'title',
              'description',
              'status',
              'clientCompanyId',
              'clientContactId',
              'leadId',
              'opportunityId',
              'closedAt',
            ],
          },
          create: false,
          delete: { scope: true },
        },
        actions: {
          findMany: { maxLimit: 100 },
          findOne: {},
          count: {},
          updateOne: {},
          deleteOne: {},
        },
      },
    ],
  });

  const router = new Hono<AuthEnv & AuthorizationEnv>();
  for (const path of [
    '/crmCompanies/*',
    '/crmContacts/*',
    '/crmOpportunities/*',
    '/crmProjects/*',
    '/crmLeads/*',
    '/crmTasks/*',
    '/crmCustomers/*',
    '/crmAttachments/*',
    '/crmLegalCases/*',
    '/crmLegalDeadlines/*',
    '/crmClientRelationships/*',
    '/crmMatters/*',
    '/crmProjects/*',
    '/crmCompanyEmailMigrationReview/*',
  ]) {
    router.use(path, auth.required(), authorization.middleware());
  }

  const info = (
    operationId: string,
    summary: string,
    responseSchema: z.ZodType = z.unknown(),
    agentReadOptOut?: string,
  ) =>
    describeRoute({
      tags: ['CRM'],
      summary,
      operationId,
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      ...(agentReadOptOut ? { 'x-agent-read-opt-out': agentReadOptOut } : {}),
      responses: {
        200: dataResponse(responseSchema),
        ...apiErrorResponses,
      },
    });

  const signedInId = (c: {
    get(key: 'auth'): { user: { id: string } };
  }): string => String(c.get('auth').user.id);

  const databaseString = (value: unknown, field: string): string => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    throw new Error(`Expected ${field} to contain a string identifier.`);
  };

  /** A stored scalar as a string, or the fallback when it is absent. */
  const storedString = (value: unknown, fallback = ''): string =>
    typeof value === 'string'
      ? value
      : typeof value === 'number'
        ? String(value)
        : fallback;

  interface ClientRelationshipInput {
    readonly leadId?: string | null;
    readonly opportunityId?: string | null;
    readonly contactId?: string | null;
    readonly companyId?: string | null;
    readonly partyRole: string;
  }

  // One row per subject + party + role. The scan stays inside the caller's
  // transaction and policy scope, so a repeated registration returns the
  // existing row instead of duplicating it.
  const createClientRelationship = async (
    tx: DatabaseConnection,
    policy: unknown,
    actorId: string,
    relationship: ClientRelationshipInput,
  ): Promise<string> => {
    const subjectFilter = relationship.leadId
      ? { leadId: relationship.leadId }
      : { opportunityId: relationship.opportunityId };
    const repository = tx
      .repository('crmClientRelationships')
      .withPolicy(policy as never);
    const existing = await repository.findMany({ filter: subjectFilter });
    const match = existing.find(
      (row) =>
        (row.contactId ?? null) === (relationship.contactId ?? null) &&
        (row.companyId ?? null) === (relationship.companyId ?? null) &&
        row.partyRole === relationship.partyRole,
    );
    if (match) {
      return databaseString(match.id, 'crmClientRelationships.id');
    }
    const created = await tx
      .repository('crmClientRelationships')
      .withPolicy(
        allowServerGeneratedCreateFields(policy, ['id', 'ownerId']) as never,
      )
      .createOne({
        values: {
          id: randomUUID(),
          ownerId: actorId,
          partyRole: relationship.partyRole,
          ...(relationship.leadId ? { leadId: relationship.leadId } : {}),
          ...(relationship.opportunityId
            ? { opportunityId: relationship.opportunityId }
            : {}),
          ...(relationship.contactId
            ? { contactId: relationship.contactId }
            : {}),
          ...(relationship.companyId
            ? { companyId: relationship.companyId }
            : {}),
        },
        select: (select) => select.fields('id'),
      });
    return databaseString(created.record.id, 'crmClientRelationships.id');
  };

  const syncLeadClientRelationship = async (
    tx: DatabaseConnection,
    policy: unknown,
    actorId: string,
    leadId: string,
    companyId: string | null,
    contactId: string | null,
  ): Promise<void> => {
    const repository = tx
      .repository('crmClientRelationships')
      .withPolicy(policy as never);
    const rows = await repository.findMany({
      filter: { leadId, partyRole: 'client' },
    });
    for (const row of rows) {
      await repository.deleteOne({
        filter: { id: databaseString(row.id, 'crmClientRelationships.id') },
      });
    }
    if (companyId || contactId) {
      await createClientRelationship(tx, policy, actorId, {
        leadId,
        companyId,
        contactId,
        partyRole: 'client',
      });
    }
  };

  router.get(
    '/crmLeads/options',
    info(
      'crmLeadOptions',
      'List companies and contacts available to CRM leads',
      z.object({
        companies: z.array(z.object({ id: z.string(), name: z.string() })),
        contacts: z.array(
          z.object({
            id: z.string(),
            companyId: z.string().nullable().optional(),
            firstName: z.string(),
            lastName: z.string(),
          }),
        ),
      }),
      'This endpoint supplies related-record choices for the signed-in lead form; Agent reads use the scoped CRM repositories.',
    ),
    apiValidator('query', leadOptionsQuerySchema),
    async (c) => {
      const { purpose } = c.req.valid('query');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.leads',
        purpose,
        ['crmLeads', 'crmCompanies', 'crmContacts'],
      );
      const [companies, contacts] = await Promise.all([
        connection
          .repository('crmCompanies')
          .withPolicy(policies.crmCompanies)
          .findMany({ limit: 100 }),
        connection
          .repository('crmContacts')
          .withPolicy(policies.crmContacts)
          .findMany({ limit: 100 }),
      ]);
      return c.json({ data: { companies, contacts } });
    },
  );

  router.get(
    '/crmLeads/linkableTasks',
    info(
      'crmLeadLinkableTasks',
      'List CRM tasks that can be linked to a lead',
      z.array(
        z.object({
          id: z.string(),
          subject: z.string(),
          status: z.string(),
          companyId: z.string().nullable().optional(),
          opportunityId: z.string().nullable().optional(),
          leadId: z.string().nullable().optional(),
        }),
      ),
      'This endpoint supports a signed-in employee linking task records; Agent reads use the scoped CRM repositories.',
    ),
    async (c) => {
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.leads',
        'linkTask',
        ['crmLeads', 'crmTasks'],
      );
      const tasks = await connection
        .repository('crmTasks')
        .withPolicy(policies.crmTasks)
        .findMany({
          filter: { leadId: null },
          limit: 100,
          select: (select) => select.fields(...taskPickerFields),
        });
      return c.json({ data: tasks });
    },
  );

  router.get(
    '/crmLeads/:id/tasks',
    info(
      'crmLeadTasks',
      'List tasks linked to a CRM lead',
      z.array(
        z.object({
          id: z.string(),
          subject: z.string(),
          status: z.string(),
          companyId: z.string().nullable().optional(),
          opportunityId: z.string().nullable().optional(),
          leadId: z.string().nullable().optional(),
        }),
      ),
      'This endpoint includes task links for a signed-in employee; Agent reads use the scoped CRM repositories.',
    ),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    async (c) => {
      const { id } = c.req.valid('param');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.leads',
        'viewRelated',
        ['crmLeads', 'crmTasks'],
      );
      const lead = await connection
        .repository('crmLeads')
        .withPolicy(policies.crmLeads)
        .findOne({ filter: { id } });
      if (!lead) throw denied(decision);
      const tasks = await connection
        .repository('crmTasks')
        .withPolicy(policies.crmTasks)
        .findMany({
          filter: { leadId: id },
          limit: 100,
          select: (select) => select.fields(...taskPickerFields),
        });
      return c.json({ data: tasks });
    },
  );

  router.post(
    '/crmLeads/create',
    info('crmCreateLead', 'Create a CRM lead'),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', leadCreateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const input = c.req.valid('json');
      const authorizeCreate = () =>
        requirePolicies(c.get('authz'), 'crm.leads', 'create', [
          'crmLeads',
          'crmCompanies',
          'crmContacts',
          'crmClientRelationships',
        ]);
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: 'crm/leads/create',
        input,
        authorize: async () => {
          await authorizeCreate();
        },
        authorizeReplay: async (result) => {
          await authorizeCreate();
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.leads',
            'view',
            ['crmLeads'],
          );
          const lead = await connection
            .repository('crmLeads')
            .withPolicy(policies.crmLeads)
            .findOne({ filter: { id: result.id } });
          if (!lead) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await authorizeCreate();
          let companyId = input.companyId;
          if (input.contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .findOne({ filter: { id: input.contactId } });
            if (!contact) throw denied(decision);
            const contactCompanyId =
              (contact.companyId as string | null | undefined) ?? null;
            if (companyId && contactCompanyId !== companyId) {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
                domain: 'crm',
                message: 'The contact must belong to the selected company.',
              });
            }
            companyId ??= contactCompanyId ?? undefined;
          }
          if (companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(policies.crmCompanies)
              .findOne({ filter: { id: companyId } });
            if (!company) throw denied(decision);
          }
          const uniqueLabels = [...new Set(input.labels)];
          const record = await tx
            .repository('crmLeads')
            .withPolicy(
              allowServerGeneratedCreateFields(policies.crmLeads, [
                'id',
                'ownerId',
                'prospectStatus',
              ]) as never,
            )
            .createOne({
              values: {
                id: randomUUID(),
                title: input.title,
                ...(companyId ? { companyId } : {}),
                ...(input.contactId ? { contactId: input.contactId } : {}),
                labels: uniqueLabels,
                intakeSource: input.intakeSource ?? 'manual',
                ...(input.intakeSummary
                  ? { intakeSummary: input.intakeSummary }
                  : {}),
                ...(input.requestedOutcome
                  ? { requestedOutcome: input.requestedOutcome }
                  : {}),
                prospectStatus: 'new',
                ownerId: actorId,
              },
              select: (select) => select.fields('id'),
            });
          const leadId = databaseString(record.record.id, 'crmLeads.id');
          if (companyId || input.contactId) {
            await createClientRelationship(
              tx,
              policies.crmClientRelationships,
              actorId,
              {
                leadId,
                companyId: companyId ?? null,
                contactId: input.contactId ?? null,
                partyRole: 'client',
              },
            );
          }
          return { id: leadId };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  // Native Mail is the source of truth: only a message readable by the signed-in
  // mailbox owner can be captured, and the same message yields one CRM lead.
  router.post(
    '/crmLeads/captureMail',
    info(
      'crmCaptureMailLead',
      'Capture an incoming Mail message as a CRM lead',
    ),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', mailLeadCaptureSchema),
    async (c) => {
      const actorId = signedInId(c);
      const input = c.req.valid('json');
      const mailContext = { actorId };
      const message = await mailService.getMessage(
        mailContext,
        input.accountId,
        input.messageId,
      );
      if (!message || message.draft || !message.from?.address) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'CRM_INCOMING_MAIL_NOT_FOUND',
          domain: 'crm',
          message: 'No incoming mail message was found for this account.',
        });
      }
      const folders = await mailService.listFolders(
        mailContext,
        input.accountId,
      );
      if (
        !folders.some(
          (folder) =>
            folder.type === 'inbox' &&
            message.folderIds.includes(folder.providerFolderId),
        )
      ) {
        throw new ApiError({
          status: 'INVALID_ARGUMENT',
          reason: 'CRM_MAIL_NOT_IN_INBOX',
          domain: 'crm',
          message: 'Only incoming inbox messages can be captured.',
        });
      }
      const sender = message.from.address.toLowerCase().trim().slice(0, 255);
      const title = (message.subject.trim() || `Email from ${sender}`).slice(
        0,
        255,
      );
      const authorizeCreate = () =>
        requirePolicies(c.get('authz'), 'crm.leads', 'create', [
          'crmLeads',
          'crmCompanies',
          'crmContacts',
        ]);
      let run: { data: { id: string }; replayed: boolean };
      try {
        run = await executeIdempotentMutation<{ id: string }>({
          connection,
          key: c.req.valid('header')['idempotency-key'],
          principal: `${app.appName}:${actorId}`,
          operation: 'crm/leads/captureMail',
          input,
          authorize: async () => {
            await authorizeCreate();
          },
          authorizeReplay: async (result) => {
            await authorizeCreate();
            const { decision, policies } = await requirePolicies(
              c.get('authz'),
              'crm.leads',
              'view',
              ['crmLeads'],
            );
            const lead = await connection
              .repository('crmLeads')
              .withPolicy(policies.crmLeads)
              .findOne({ filter: { id: result.id, ownerId: actorId } });
            if (!lead) throw denied(decision);
          },
          execute: async (tx) => {
            const { policies } = await authorizeCreate();
            const repository = tx
              .repository('crmLeads')
              .withPolicy(policies.crmLeads);
            const existing = await repository.findOne({
              filter: {
                ownerId: actorId,
                sourceMailAccountId: input.accountId,
                sourceMailMessageId: input.messageId,
              },
            });
            if (existing)
              return { id: databaseString(existing.id, 'crmLeads.id') };
            const created = await tx
              .repository('crmLeads')
              .withPolicy(
                allowServerGeneratedCreateFields(policies.crmLeads, [
                  'id',
                  'ownerId',
                  'sourceMailAccountId',
                  'sourceMailMessageId',
                  'sourceMailSender',
                  'sourceMailReceivedAt',
                ]) as never,
              )
              .createOne({
                values: {
                  id: randomUUID(),
                  ownerId: actorId,
                  title,
                  labels: ['EMAIL'],
                  sourceMailAccountId: input.accountId,
                  sourceMailMessageId: input.messageId,
                  sourceMailSender: sender,
                  ...(message.receivedAt
                    ? { sourceMailReceivedAt: new Date(message.receivedAt) }
                    : {}),
                },
                select: (select) => select.fields('id'),
              });
            return { id: databaseString(created.record.id, 'crmLeads.id') };
          },
        });
      } catch (error) {
        if (!isUniqueConstraintViolation(error)) throw error;
        // A concurrent capture created the same Mail message first. The
        // failed insert rolled back, so return the existing lead.
        const { policies } = await requirePolicies(
          c.get('authz'),
          'crm.leads',
          'view',
          ['crmLeads'],
        );
        const existing = await connection
          .repository('crmLeads')
          .withPolicy(policies.crmLeads)
          .findOne({
            filter: {
              ownerId: actorId,
              sourceMailAccountId: input.accountId,
              sourceMailMessageId: input.messageId,
            },
          });
        if (!existing) throw error;
        run = {
          data: { id: databaseString(existing.id, 'crmLeads.id') },
          replayed: false,
        };
      }
      // Delivery is native, durable and de-duplicated. Retrying this route
      // after a transient delivery failure does not create another lead.
      await notificationService.notify('crm.mail-lead-captured', {
        to: [actorId],
        data: { title },
        source: { type: 'crmLeads', referenceId: run.data.id },
        target: {
          type: 'route',
          path: `/crm/leads/${encodeURIComponent(run.data.id)}`,
        },
        idempotencyKey: `crm-mail-lead:${run.data.id}`,
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmLeads/:id/update',
    info('crmUpdateLead', 'Update an editable CRM lead'),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', leadUpdateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const { id } = c.req.valid('param');
      const input = c.req.valid('json');
      const authorizeEdit = () =>
        requirePolicies(c.get('authz'), 'crm.leads', 'edit', [
          'crmLeads',
          'crmCompanies',
          'crmContacts',
          'crmClientRelationships',
        ]);
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: `crm/leads/${id}/update`,
        input: { id, ...input },
        authorize: async () => {
          await authorizeEdit();
        },
        authorizeReplay: async (result) => {
          await authorizeEdit();
          const { decision, policies } = await authorizeEdit();
          const lead = await connection
            .repository('crmLeads')
            .withPolicy(policies.crmLeads)
            .findOne({ filter: { id: result.id } });
          if (!lead) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await authorizeEdit();
          const repository = tx
            .repository('crmLeads')
            .withPolicy(policies.crmLeads);
          const current = await repository.findOne({ filter: { id } });
          if (!current) throw denied(decision);
          if (input.prospectStatus && current.convertedOpportunityId) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_LEAD_ALREADY_CONVERTED',
              domain: 'crm',
              message: 'A converted lead keeps its converted prospect status.',
            });
          }

          let companyId =
            input.companyId === undefined
              ? (current.companyId as string | null | undefined)
              : input.companyId;
          const contactId =
            input.contactId === undefined
              ? (current.contactId as string | null | undefined)
              : input.contactId;
          if (contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .findOne({ filter: { id: contactId } });
            if (!contact) throw denied(decision);
            const contactCompanyId =
              (contact.companyId as string | null | undefined) ?? null;
            if (companyId && contactCompanyId !== companyId) {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
                domain: 'crm',
                message: 'The contact must belong to the selected company.',
              });
            }
            companyId ??= contactCompanyId ?? undefined;
          }
          if (companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(policies.crmCompanies)
              .findOne({ filter: { id: companyId } });
            if (!company) throw denied(decision);
          }
          const values = {
            ...input,
            ...(input.companyId !== undefined || input.contactId !== undefined
              ? { companyId: companyId ?? null, contactId: contactId ?? null }
              : {}),
            ...(input.labels ? { labels: [...new Set(input.labels)] } : {}),
          };
          await repository.updateOne({ filter: { id }, values });
          if (input.companyId !== undefined || input.contactId !== undefined) {
            await syncLeadClientRelationship(
              tx,
              policies.crmClientRelationships,
              actorId,
              id,
              companyId ?? null,
              contactId ?? null,
            );
          }
          return { id };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmLeads/:id/createTask',
    info('crmCreateLeadTask', 'Create a CRM task linked to a lead'),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', leadTaskCreateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const { id: leadId } = c.req.valid('param');
      const input = c.req.valid('json');
      const authorizeLead = () =>
        requirePolicies(c.get('authz'), 'crm.leads', 'view', ['crmLeads']);
      const authorizeTaskCreate = () =>
        requirePolicies(c.get('authz'), 'crm.tasks', 'create', [
          'crmTasks',
          'crmCompanies',
          'crmContacts',
          'crmOpportunities',
        ]);
      const authorize = async () => {
        await authorizeLead();
        await authorizeTaskCreate();
      };
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: `crm/leads/${leadId}/tasks/create`,
        input: { leadId, ...input },
        authorize,
        authorizeReplay: async (result) => {
          await authorize();
          const { decision: leadDecision, policies: leadPolicies } =
            await authorizeLead();
          const { decision: taskDecision, policies: taskPolicies } =
            await authorizeTaskCreate();
          const [lead, task] = await Promise.all([
            connection
              .repository('crmLeads')
              .withPolicy(leadPolicies.crmLeads)
              .findOne({ filter: { id: leadId } }),
            connection
              .repository('crmTasks')
              .withPolicy(taskPolicies.crmTasks)
              .findOne({ filter: { id: result.id } }),
          ]);
          if (!lead || !task || task.leadId !== leadId) {
            throw denied(lead ? taskDecision : leadDecision);
          }
        },
        execute: async (tx) => {
          await authorize();
          const { decision: leadDecision, policies: leadPolicies } =
            await authorizeLead();
          const { decision: taskDecision, policies: taskPolicies } =
            await authorizeTaskCreate();
          const lead = await tx
            .repository('crmLeads')
            .withPolicy(leadPolicies.crmLeads)
            .findOne({ filter: { id: leadId } });
          if (!lead) throw denied(leadDecision);

          const companyId = lead.companyId as string | null;
          const contactId = lead.contactId as string | null;
          const opportunityId = lead.convertedOpportunityId as string | null;
          if (companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(taskPolicies.crmCompanies)
              .findOne({ filter: { id: companyId } });
            if (!company) throw denied(taskDecision);
          }
          if (contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(taskPolicies.crmContacts)
              .findOne({ filter: { id: contactId } });
            if (!contact) throw denied(taskDecision);
          }
          if (opportunityId) {
            const opportunity = await tx
              .repository('crmOpportunities')
              .withPolicy(taskPolicies.crmOpportunities)
              .findOne({ filter: { id: opportunityId } });
            if (!opportunity) throw denied(taskDecision);
          }
          const task = await tx
            .repository('crmTasks')
            .withPolicy(
              allowServerGeneratedCreateFields(taskPolicies.crmTasks, [
                'id',
                'ownerId',
                'status',
                'statusChangedAt',
                'leadId',
              ]) as never,
            )
            .createOne({
              values: {
                id: randomUUID(),
                subject: input.subject,
                ...(input.description
                  ? { description: input.description }
                  : {}),
                ...(companyId ? { companyId } : {}),
                ...(contactId ? { contactId } : {}),
                ...(opportunityId ? { opportunityId } : {}),
                leadId,
                ownerId: actorId,
                status: 'open',
                statusChangedAt: new Date(),
              },
              select: (select) => select.fields('id'),
            });
          return { id: databaseString(task.record.id, 'crmTasks.id') };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmLeads/:id/linkTask',
    info('crmLinkTaskToLead', 'Link an existing CRM task to a lead'),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', leadTaskLinkSchema),
    async (c) => {
      const actorId = signedInId(c);
      const { id: leadId } = c.req.valid('param');
      const { taskId } = c.req.valid('json');
      const authorizeLead = () =>
        requirePolicies(c.get('authz'), 'crm.leads', 'linkTask', [
          'crmLeads',
          'crmTasks',
        ]);
      const authorizeTaskEdit = () =>
        requirePolicies(c.get('authz'), 'crm.tasks', 'edit', ['crmTasks']);
      const authorize = async () => {
        await authorizeLead();
        await authorizeTaskEdit();
      };
      const run = await executeIdempotentMutation<{
        leadId: string;
        taskId: string;
      }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: `crm/leads/${leadId}/tasks/link`,
        input: { leadId, taskId },
        authorize,
        authorizeReplay: async (result) => {
          await authorize();
          const { decision, policies } = await authorizeTaskEdit();
          const task = await connection
            .repository('crmTasks')
            .withPolicy(policies.crmTasks)
            .findOne({ filter: { id: result.taskId } });
          if (!task || task.leadId !== result.leadId) throw denied(decision);
          const { decision: leadDecision, policies: leadPolicies } =
            await authorizeLead();
          const lead = await connection
            .repository('crmLeads')
            .withPolicy(leadPolicies.crmLeads)
            .findOne({ filter: { id: result.leadId } });
          if (!lead) throw denied(leadDecision);
        },
        execute: async (tx) => {
          await authorize();
          const { decision: leadDecision, policies: leadPolicies } =
            await authorizeLead();
          const { decision: taskDecision, policies: taskPolicies } =
            await authorizeTaskEdit();
          const [lead, task] = await Promise.all([
            tx
              .repository('crmLeads')
              .withPolicy(leadPolicies.crmLeads)
              .findOne({ filter: { id: leadId } }),
            tx
              .repository('crmTasks')
              .withPolicy(taskPolicies.crmTasks)
              .findOne({ filter: { id: taskId } }),
          ]);
          if (!lead) throw denied(leadDecision);
          if (!task) throw denied(taskDecision);
          if (task.leadId && task.leadId !== leadId) {
            throw new ApiError({
              status: 'ALREADY_EXISTS',
              reason: 'CRM_TASK_ALREADY_LINKED',
              domain: 'crm',
              message: 'The task is already linked to another lead.',
            });
          }
          if (
            lead.companyId &&
            task.companyId &&
            lead.companyId !== task.companyId
          ) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_TASK_COMPANY_MISMATCH',
              domain: 'crm',
              message: 'The task belongs to a different company.',
            });
          }
          if (
            lead.contactId &&
            task.contactId &&
            lead.contactId !== task.contactId
          ) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_TASK_CONTACT_MISMATCH',
              domain: 'crm',
              message: 'The task belongs to a different contact person.',
            });
          }
          if (
            lead.convertedOpportunityId &&
            task.opportunityId &&
            lead.convertedOpportunityId !== task.opportunityId
          ) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_TASK_OPPORTUNITY_MISMATCH',
              domain: 'crm',
              message: 'The task belongs to a different opportunity.',
            });
          }
          if (!task.leadId) {
            await tx
              .repository('crmTasks')
              .withPolicy(
                allowServerGeneratedUpdateFields(taskPolicies.crmTasks, [
                  'leadId',
                ]),
              )
              .updateOne({
                filter: { id: taskId },
                values: { leadId },
              });
          }
          return { leadId, taskId };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.get(
    '/crmLeads/:id/matters',
    info(
      'crmLeadMatters',
      'List legal matters linked to a CRM lead',
      z.array(
        z.object({
          id: z.string(),
          matterNumber: z.string(),
          title: z.string(),
          status: z.string(),
          clientCompanyId: z.string().nullable().optional(),
          clientContactId: z.string().nullable().optional(),
          opportunityId: z.string().nullable().optional(),
        }),
      ),
      'This endpoint lists matters for a signed-in employee; Agent reads use the scoped CRM repositories.',
    ),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    async (c) => {
      const { id } = c.req.valid('param');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.leads',
        'linkMatter',
        ['crmLeads', 'crmMatters'],
      );
      const lead = await connection
        .repository('crmLeads')
        .withPolicy(policies.crmLeads)
        .findOne({ filter: { id } });
      if (!lead) throw denied(decision);
      const matters = await connection
        .repository('crmMatters')
        .withPolicy(policies.crmMatters)
        .findMany({ filter: { leadId: id }, limit: 100 });
      return c.json({ data: matters });
    },
  );

  router.post(
    '/crmLeads/:id/linkMatter',
    info(
      'crmLinkMatterToLead',
      'Link a legal matter to a CRM lead',
      z.object({ leadId: z.string(), matterId: z.string() }),
    ),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', leadMatterLinkSchema),
    async (c) => {
      const actorId = signedInId(c);
      const { id: leadId } = c.req.valid('param');
      const { matterId } = c.req.valid('json');
      const authorize = () =>
        requirePolicies(c.get('authz'), 'crm.leads', 'linkMatter', [
          'crmLeads',
          'crmMatters',
        ]);
      const run = await executeIdempotentMutation<{
        leadId: string;
        matterId: string;
      }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: `crm/leads/${leadId}/matters/link`,
        input: { leadId, matterId },
        authorize: async () => {
          await authorize();
        },
        authorizeReplay: async (result) => {
          const { decision, policies } = await authorize();
          const [lead, matter] = await Promise.all([
            connection
              .repository('crmLeads')
              .withPolicy(policies.crmLeads)
              .findOne({ filter: { id: result.leadId } }),
            connection
              .repository('crmMatters')
              .withPolicy(policies.crmMatters)
              .findOne({ filter: { id: result.matterId } }),
          ]);
          if (!lead || !matter || matter.leadId !== result.leadId) {
            throw denied(decision);
          }
        },
        execute: async (tx) => {
          const { decision, policies } = await authorize();
          const [lead, matter] = await Promise.all([
            tx
              .repository('crmLeads')
              .withPolicy(policies.crmLeads)
              .findOne({ filter: { id: leadId } }),
            tx
              .repository('crmMatters')
              .withPolicy(policies.crmMatters)
              .findOne({ filter: { id: matterId } }),
          ]);
          if (!lead) throw denied(decision);
          if (!matter) throw denied(decision);
          const values = {
            leadId,
            ...(matter.clientCompanyId || !lead.companyId
              ? {}
              : { clientCompanyId: lead.companyId }),
            ...(matter.clientContactId || !lead.contactId
              ? {}
              : { clientContactId: lead.contactId }),
          };
          await tx
            .repository('crmMatters')
            .withPolicy(
              allowServerGeneratedUpdateFields(policies.crmMatters, [
                'leadId',
                'clientCompanyId',
                'clientContactId',
              ]) as never,
            )
            .updateOne({ filter: { id: matterId }, values });
          return { leadId, matterId };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmMatters/create',
    info(
      'crmCreateMatter',
      'Create a legal matter for a client, lead or opportunity',
      z.object({ id: z.string() }),
    ),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', matterCreateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const input = c.req.valid('json');
      const authorizeCreate = () =>
        requirePolicies(c.get('authz'), 'crm.matters', 'create', [
          'crmMatters',
          'crmCompanies',
          'crmContacts',
          'crmLeads',
          'crmOpportunities',
        ]);
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: 'crm/matters/create',
        input,
        authorize: async () => {
          await authorizeCreate();
        },
        authorizeReplay: async (result) => {
          await authorizeCreate();
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.matters',
            'view',
            ['crmMatters'],
          );
          const matter = await connection
            .repository('crmMatters')
            .withPolicy(policies.crmMatters)
            .findOne({ filter: { id: result.id } });
          if (!matter) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await authorizeCreate();
          const related = async (
            table: string,
            id: string | undefined,
            policy: unknown,
          ): Promise<void> => {
            if (!id) return;
            const record = await tx
              .repository(table)
              .withPolicy(policy as never)
              .findOne({ filter: { id } });
            if (!record) throw denied(decision);
          };
          await related(
            'crmCompanies',
            input.clientCompanyId,
            policies.crmCompanies,
          );
          await related(
            'crmContacts',
            input.clientContactId,
            policies.crmContacts,
          );
          await related('crmLeads', input.leadId, policies.crmLeads);
          await related(
            'crmOpportunities',
            input.opportunityId,
            policies.crmOpportunities,
          );
          const id = randomUUID();
          const matterNumber =
            input.matterNumber ??
            `M-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${id.slice(0, 8).toUpperCase()}`;
          try {
            await tx
              .repository('crmMatters')
              .withPolicy(
                allowServerGeneratedCreateFields(policies.crmMatters, [
                  'id',
                  'ownerId',
                  'openedAt',
                  'closedAt',
                ]) as never,
              )
              .createOne({
                values: {
                  id,
                  matterNumber,
                  title: input.title,
                  ...(input.description
                    ? { description: input.description }
                    : {}),
                  status: input.status,
                  ...(input.status === 'closed'
                    ? { closedAt: new Date() }
                    : {}),
                  ...(input.clientCompanyId
                    ? { clientCompanyId: input.clientCompanyId }
                    : {}),
                  ...(input.clientContactId
                    ? { clientContactId: input.clientContactId }
                    : {}),
                  ...(input.leadId ? { leadId: input.leadId } : {}),
                  ...(input.opportunityId
                    ? { opportunityId: input.opportunityId }
                    : {}),
                  ownerId: actorId,
                  openedAt: new Date(),
                },
                select: (select) => select.fields('id'),
              });
          } catch (error) {
            if (isUniqueConstraintViolation(error)) {
              throw new ApiError({
                status: 'ALREADY_EXISTS',
                reason: 'CRM_MATTER_NUMBER_EXISTS',
                domain: 'crm',
                message: 'A legal matter with this number already exists.',
              });
            }
            throw error;
          }
          return { id };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmLeads/:id/convert',
    info('crmConvertLead', 'Convert a CRM lead into an opportunity'),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    async (c) => {
      const actorId = signedInId(c);
      const { id: leadId } = c.req.valid('param');
      const authorizeConvert = () =>
        requirePolicies(c.get('authz'), 'crm.leads', 'convert', ['crmLeads']);
      const authorizeOpportunityCreate = () =>
        requirePolicies(c.get('authz'), 'crm.opportunities', 'create', [
          'crmOpportunities',
          'crmCompanies',
          'crmContacts',
          'crmClientRelationships',
        ]);
      // Authorization resolves policies through the database, so it runs
      // before the business transaction opens; a second connection request
      // from inside the transaction would exhaust a small pool.
      let resolvedAuthorization:
        | {
            lead: Awaited<ReturnType<typeof authorizeConvert>>;
            opportunity: Awaited<ReturnType<typeof authorizeOpportunityCreate>>;
          }
        | undefined;
      const authorize = async () => {
        const lead = await authorizeConvert();
        const opportunity = await authorizeOpportunityCreate();
        resolvedAuthorization = { lead, opportunity };
      };
      const authorization = async () => {
        // executeIdempotentMutation authorizes before it opens the
        // transaction, so the result is already resolved here.
        if (!resolvedAuthorization) await authorize();
        return resolvedAuthorization!;
      };
      const run = await executeIdempotentMutation<{
        leadId: string;
        opportunityId: string;
      }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: `crm/leads/${leadId}/convert`,
        input: { leadId },
        authorize,
        authorizeReplay: async (result) => {
          await authorize();
          const { decision, policies } = await authorizeConvert();
          const lead = await connection
            .repository('crmLeads')
            .withPolicy(policies.crmLeads)
            .findOne({ filter: { id: result.leadId } });
          if (!lead || lead.convertedOpportunityId !== result.opportunityId) {
            throw denied(decision);
          }
          const {
            decision: opportunityDecision,
            policies: opportunityPolicies,
          } = await authorizeOpportunityCreate();
          const opportunity = await connection
            .repository('crmOpportunities')
            .withPolicy(opportunityPolicies.crmOpportunities)
            .findOne({ filter: { id: result.opportunityId } });
          if (!opportunity) throw denied(opportunityDecision);
        },
        execute: async (tx) => {
          const {
            lead: { decision: leadDecision, policies: leadPolicies },
            opportunity: {
              decision: opportunityDecision,
              policies: opportunityPolicies,
            },
          } = await authorization();
          const lead = await tx
            .repository('crmLeads')
            .withPolicy(leadPolicies.crmLeads)
            .findOne({ filter: { id: leadId } });
          if (!lead) throw denied(leadDecision);
          if (lead.convertedOpportunityId) {
            throw new ApiError({
              status: 'ALREADY_EXISTS',
              reason: 'CRM_LEAD_ALREADY_CONVERTED',
              domain: 'crm',
              message: 'This lead has already been converted.',
            });
          }
          if (lead.rejectedAt) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_LEAD_ALREADY_REJECTED',
              domain: 'crm',
              message: 'This lead has been rejected.',
            });
          }
          if (lead.prospectStatus !== 'qualified') {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_LEAD_NOT_QUALIFIED',
              domain: 'crm',
              message: 'Qualify the lead before converting it.',
            });
          }
          const contactId = lead.contactId as string | null;
          let companyId = lead.companyId as string | null;
          if (contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(opportunityPolicies.crmContacts)
              .findOne({ filter: { id: contactId } });
            if (!contact) throw denied(opportunityDecision);
            const contactCompanyId =
              (contact.companyId as string | null | undefined) ?? null;
            if (companyId && contactCompanyId !== companyId) {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
                domain: 'crm',
                message: 'The contact must belong to the lead organization.',
              });
            }
            companyId ??= contactCompanyId;
          }
          if (!companyId && !contactId) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_LEAD_CLIENT_REQUIRED',
              domain: 'crm',
              message:
                'Select a contact person or an organization before converting this lead.',
            });
          }
          if (companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(opportunityPolicies.crmCompanies)
              .findOne({ filter: { id: companyId } });
            if (!company) throw denied(opportunityDecision);
          }

          const opportunity = await runtime.create(
            'crmOpportunities',
            {
              id: randomUUID(),
              ...(companyId ? { companyId } : {}),
              ...(contactId ? { contactId } : {}),
              title: databaseString(lead.title, 'crmLeads.title'),
              currency: 'PLN',
              ownerId: actorId,
            },
            { actor: { id: actorId }, transaction: tx },
          );
          const opportunityId = String(opportunity.record.id);
          try {
            await tx
              .repository('crmLeads')
              .withPolicy(leadPolicies.crmLeads)
              .updateOne({
                filter: undecidedLeadFilter(leadId),
                values: {
                  convertedOpportunityId: opportunityId,
                  convertedAt: new Date(),
                  prospectStatus: 'converted',
                },
              });
          } catch (error) {
            // A concurrent decision won the conditional update; the error
            // below reports which one from a fresh read.
            if (!(
              error instanceof RepositoryError &&
              error.code === 'RECORD_NOT_FOUND'
            )) {
              throw error;
            }
          }
          const convertedLead = await tx
            .repository('crmLeads')
            .withPolicy(leadPolicies.crmLeads)
            .findOne({ filter: { id: leadId } });
          if (
            !convertedLead ||
            convertedLead.rejectedAt ||
            convertedLead.convertedOpportunityId !== opportunityId
          ) {
            if (convertedLead?.rejectedAt) {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_LEAD_ALREADY_REJECTED',
                domain: 'crm',
                message: 'This lead has been rejected.',
              });
            }
            throw new ApiError({
              status: 'ALREADY_EXISTS',
              reason: 'CRM_LEAD_ALREADY_CONVERTED',
              domain: 'crm',
              message: 'This lead has already been converted.',
            });
          }
          await createClientRelationship(
            tx,
            opportunityPolicies.crmClientRelationships,
            actorId,
            {
              opportunityId,
              companyId,
              contactId,
              partyRole: 'client',
            },
          );
          return { leadId, opportunityId };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmClientRelationships/create',
    info(
      'crmCreateClientRelationship',
      'Register a client or another party for a lead or opportunity',
    ),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', clientRelationshipCreateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const input = c.req.valid('json');
      const authorizeCreate = () =>
        requirePolicies(c.get('authz'), 'crm.clientRelationships', 'create', [
          'crmClientRelationships',
          'crmLeads',
          'crmOpportunities',
          'crmCompanies',
          'crmContacts',
        ]);
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: 'crm/clientRelationships/create',
        input,
        authorize: async () => {
          await authorizeCreate();
        },
        authorizeReplay: async (result) => {
          await authorizeCreate();
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.clientRelationships',
            'view',
            ['crmClientRelationships'],
          );
          const relationship = await connection
            .repository('crmClientRelationships')
            .withPolicy(policies.crmClientRelationships)
            .findOne({ filter: { id: result.id } });
          if (!relationship) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await authorizeCreate();
          if (input.leadId) {
            const lead = await tx
              .repository('crmLeads')
              .withPolicy(policies.crmLeads)
              .findOne({ filter: { id: input.leadId } });
            if (!lead) throw denied(decision);
          }
          if (input.opportunityId) {
            const opportunity = await tx
              .repository('crmOpportunities')
              .withPolicy(policies.crmOpportunities)
              .findOne({ filter: { id: input.opportunityId } });
            if (!opportunity) throw denied(decision);
          }
          if (input.companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(policies.crmCompanies)
              .findOne({ filter: { id: input.companyId } });
            if (!company) throw denied(decision);
          }
          let contactCompanyId: string | null = null;
          if (input.contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .findOne({ filter: { id: input.contactId } });
            if (!contact) throw denied(decision);
            contactCompanyId =
              (contact.companyId as string | null | undefined) ?? null;
          }
          if (
            input.companyId &&
            input.contactId &&
            contactCompanyId &&
            contactCompanyId !== input.companyId
          ) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_RELATIONSHIP_PARTY_MISMATCH',
              domain: 'crm',
              message: 'The contact must belong to the selected company.',
            });
          }
          const id = await createClientRelationship(
            tx,
            policies.crmClientRelationships,
            actorId,
            {
              leadId: input.leadId ?? null,
              opportunityId: input.opportunityId ?? null,
              contactId: input.contactId ?? null,
              companyId: input.companyId ?? null,
              partyRole: input.partyRole,
            },
          );
          return { id };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmLeads/:id/reject',
    info('crmRejectLead', 'Reject a CRM lead without creating an opportunity'),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    async (c) => {
      const { id: leadId } = c.req.valid('param');
      // Resolve the policies before the transaction: authorization reads the
      // database and would otherwise wait for a second pooled connection.
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.leads',
        'edit',
        ['crmLeads'],
      );
      const data = await database.transaction(async (tx) => {
        const repository = tx
          .repository('crmLeads')
          .withPolicy(policies.crmLeads);
        const lead = await repository.findOne({ filter: { id: leadId } });
        if (!lead) throw denied(decision);
        if (lead.convertedOpportunityId) {
          throw new ApiError({
            status: 'INVALID_ARGUMENT',
            reason: 'CRM_LEAD_ALREADY_CONVERTED',
            domain: 'crm',
            message: 'This lead has already been converted.',
          });
        }
        if (lead.rejectedAt) return { id: leadId };
        // The update only applies while the lead is still undecided, so a
        // concurrent convert or reject is the one that lands.
        try {
          await repository.updateOne({
            filter: undecidedLeadFilter(leadId),
            values: { rejectedAt: new Date() },
          });
        } catch (error) {
          // A concurrent decision won the conditional update; the checks
          // below report which one from a fresh read.
          if (!(
            error instanceof RepositoryError &&
            error.code === 'RECORD_NOT_FOUND'
          )) {
            throw error;
          }
        }
        const updated = await repository.findOne({ filter: { id: leadId } });
        if (!updated || !updated.rejectedAt) {
          if (updated?.convertedOpportunityId) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_LEAD_ALREADY_CONVERTED',
              domain: 'crm',
              message: 'This lead has already been converted.',
            });
          }
          throw new ApiError({
            status: 'INVALID_ARGUMENT',
            reason: 'CRM_LEAD_NOT_REJECTED',
            domain: 'crm',
            message: 'This lead is no longer waiting to be rejected.',
          });
        }
        return { id: leadId };
      });
      return c.json({ data });
    },
  );

  router.post(
    '/crmCompanies/lookupVat',
    describeRoute({
      tags: ['CRM'],
      summary: 'Preview Polish VAT registry details for a company NIP',
      operationId: 'crmLookupCompanyVat',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      responses: {
        200: dataResponse(z.unknown()),
        ...apiErrorResponses,
      },
    }),
    apiValidator('json', companyLookupSchema),
    async (c) => {
      const { id, nip } = c.req.valid('json');
      if (id) {
        const { decision, policies } = await requirePolicies(
          c.get('authz'),
          'crm.companies',
          'edit',
          ['crmCompanies'],
        );
        const company = await connection
          .repository('crmCompanies')
          .withPolicy(policies.crmCompanies)
          .findOne({
            filter: { id },
            select: (select) => select.fields('id'),
          });
        if (!company) throw denied(decision);
      } else {
        await requirePolicies(c.get('authz'), 'crm.companies', 'create', [
          'crmCompanies',
        ]);
      }
      try {
        return c.json({
          data: companyLookupData(await vatRegistry.lookup(normalizeNip(nip))),
        });
      } catch (error) {
        throw vatRegistryApiError(error);
      }
    },
  );

  router.post(
    '/crmCompanies/create',
    describeRoute({
      tags: ['CRM'],
      summary: 'Create a CRM company and start its VAT lookup lifecycle',
      operationId: 'crmCreateCompany',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: { type: 'string', pattern: '^\\d{13}\\.[\\da-f-]{36}$' },
        },
      ],
      responses: {
        200: dataResponse(z.unknown()),
        ...apiErrorResponses,
      },
    }),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', companyCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const key = c.req.valid('header')['idempotency-key'];
      const input = c.req.valid('json');
      const { registryFields = [], ...companyInput } = input;
      const values = normalizedCompanyValues(companyInput);
      const manualFields = companyVatMappedFields().filter(
        (field) =>
          Object.hasOwn(values, field) && !registryFields.includes(field),
      );
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: 'crm.companies.create',
        input: { ...values, registryFields },
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.companies', 'create', [
            'crmCompanies',
          ]);
        },
        authorizeReplay: async (result) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'view',
            ['crmCompanies'],
          );
          const visible = await connection
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id: result.id },
              select: (select) => select.fields('id'),
            });
          if (!visible) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'create',
            ['crmCompanies'],
          );
          const id = randomUUID();
          const createValues = {
            ...values,
            ...(values.nip ? { nip: normalizeNip(String(values.nip)) } : {}),
            id,
            ownerId: actor.id,
            vatLookupManualFields: manualFields,
          };
          const repository = tx
            .repository('crmCompanies')
            .withPolicy(
              allowServerGeneratedCreateFields(
                policies.crmCompanies,
                INTERNAL_COMPANY_CREATE_FIELDS,
              ) as never,
            );
          const validation = await repository.validateMutation({
            operation: 'createOne',
            values: createValues as never,
          });
          if (!validation.valid) throw denied(decision);

          const created = await runtime
            .create(COMPANY_VAT_LIFECYCLE, createValues, {
              actor,
              transaction: tx,
            })
            .catch((error: unknown) => {
              if (isUniqueConstraintViolation(error)) {
                throw new ApiError({
                  status: 'ALREADY_EXISTS',
                  reason: 'CRM_COMPANY_IDENTITY_EXISTS',
                  domain: 'crm',
                  message: 'A company with this NIP or KRS already exists.',
                });
              }
              throw error;
            });
          if (values.nip) {
            await runtime.fire(
              COMPANY_VAT_LIFECYCLE,
              String(created.record.id),
              'requestLookup',
              {
                actor,
                manual: false,
                input: vatLookupInput(
                  String(values.nip),
                  createValues,
                  manualFields,
                ),
                requestId: crypto.randomUUID(),
                transaction: tx,
              },
            );
          }
          return { id };
        },
      });
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.companies',
        'view',
        ['crmCompanies'],
      );
      const record = await connection
        .repository('crmCompanies')
        .withPolicy(policies.crmCompanies)
        .findOne({ filter: { id: run.data.id } });
      if (!record) throw denied(decision);
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: record });
    },
  );

  router.patch(
    '/crmCompanies/:id',
    describeRoute({
      tags: ['CRM'],
      summary: 'Update a CRM company and refresh VAT data after a NIP change',
      operationId: 'crmUpdateCompany',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: { type: 'string', pattern: '^\\d{13}\\.[\\da-f-]{36}$' },
        },
      ],
      responses: {
        200: dataResponse(z.unknown()),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', companyIdSchema),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', companyUpdateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const key = c.req.valid('header')['idempotency-key'];
      const values = normalizedCompanyValues(c.req.valid('json').values);
      const nipSupplied = Object.hasOwn(values, 'nip');
      const nextNip = nipSupplied ? String(values.nip ?? '') : undefined;
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: `crm.companies.update:${id}`,
        input: { id, values },
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.companies', 'edit', [
            'crmCompanies',
          ]);
        },
        authorizeReplay: async (result) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'view',
            ['crmCompanies'],
          );
          const visible = await connection
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id: result.id },
              select: (select) => select.fields('id'),
            });
          if (!visible) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'edit',
            ['crmCompanies'],
          );
          const repository = tx
            .repository('crmCompanies')
            .withPolicy(
              allowServerInternalReadFields(
                policies.crmCompanies,
                PRIVATE_COMPANY_FIELDS,
              ) as never,
            );
          const current = await repository.findOne({
            filter: { id },
            select: (select) =>
              select.fields(
                'id',
                'nip',
                ...companyVatMappedFields(),
                ...PRIVATE_COMPANY_FIELDS,
              ),
          });
          if (!current) throw denied(decision);

          const previousNip = normalizeNip(
            String((current.nip as string) ?? ''),
          );
          const normalizedNextNip =
            nextNip === undefined ? previousNip : normalizeNip(nextNip);
          const updateValues = {
            ...values,
            ...(nipSupplied ? { nip: normalizedNextNip || null } : {}),
          };
          const manualFields = companyManualFields(
            current,
            updateValues,
            (current as Record<string, unknown>).vatLookupManualFields as
              string[] | undefined,
          );
          await repository
            .updateOne({
              filter: { id },
              values: {
                ...updateValues,
                vatLookupManualFields: manualFields,
              } as never,
            })
            .catch((error: unknown) => {
              if (isUniqueConstraintViolation(error)) {
                throw new ApiError({
                  status: 'ALREADY_EXISTS',
                  reason: 'CRM_COMPANY_IDENTITY_EXISTS',
                  domain: 'crm',
                  message: 'A company with this NIP or KRS already exists.',
                });
              }
              throw error;
            });

          if (previousNip !== normalizedNextNip) {
            if (normalizedNextNip) {
              // The transition clears the previous company's registry-derived
              // values; the lookup input therefore starts from that cleared
              // record so the new answer may fill the fields again.
              const nextRecord = {
                ...(current as Record<string, unknown>),
                ...updateValues,
                ...registryClearValues(current),
                vatLookupSnapshot: null,
                vatLookupManualFields: manualFields,
              };
              await runtime.fire(COMPANY_VAT_LIFECYCLE, id, 'requestLookup', {
                actor,
                manual: false,
                input: {
                  ...vatLookupInput(
                    normalizedNextNip,
                    nextRecord,
                    manualFields,
                  ),
                  clearPrevious: true,
                },
                requestId: crypto.randomUUID(),
                transaction: tx,
              });
            } else {
              await runtime.fire(COMPANY_VAT_LIFECYCLE, id, 'clearNip', {
                actor,
                manual: false,
                input: {},
                requestId: crypto.randomUUID(),
                transaction: tx,
              });
            }
          }
          return { id };
        },
      });
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.companies',
        'view',
        ['crmCompanies'],
      );
      const record = await connection
        .repository('crmCompanies')
        .withPolicy(policies.crmCompanies)
        .findOne({ filter: { id: run.data.id } });
      if (!record) throw denied(decision);
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: record });
    },
  );

  router.post(
    '/crmCompanies/:id/refreshVat',
    describeRoute({
      tags: ['CRM'],
      summary: 'Request a native VAT registry refresh for a CRM company',
      operationId: 'crmRefreshCompanyVat',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: { type: 'string', pattern: '^\\d{13}\\.[\\da-f-]{36}$' },
        },
      ],
      responses: {
        200: dataResponse(z.object({ id: z.string(), state: z.string() })),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', companyIdSchema),
    apiValidator('header', idempotencyHeaderSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const key = c.req.valid('header')['idempotency-key'];
      const run = await executeIdempotentMutation<{
        id: string;
        state: string;
      }>({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: `crm.companies.refreshVat:${id}`,
        input: { id },
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.companies', 'refreshVat', [
            'crmCompanies',
          ]);
        },
        authorizeReplay: async () => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'refreshVat',
            ['crmCompanies'],
          );
          const visible = await connection
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id },
              select: (select) => select.fields('id'),
            });
          if (!visible) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.companies',
            'refreshVat',
            ['crmCompanies'],
          );
          const company = await tx
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({
              filter: { id },
              select: (select) =>
                select.fields(
                  'id',
                  'nip',
                  ...companyVatMappedFields(),
                  ...PRIVATE_COMPANY_FIELDS,
                ),
            });
          if (!company) throw denied(decision);
          const nip = normalizeNip(String((company.nip as string) ?? ''));
          if (!isValidPolishNip(nip)) {
            throw new ApiError({
              status: 'FAILED_PRECONDITION',
              reason: 'COMPANY_NIP_REQUIRED',
              domain: 'crm',
              message: 'A valid NIP is required before refreshing VAT data.',
            });
          }
          await runtime.fire(COMPANY_VAT_LIFECYCLE, id, 'requestLookup', {
            actor,
            manual: false,
            input: vatLookupInput(
              nip,
              company,
              (company as Record<string, unknown>).vatLookupManualFields as
                string[] | undefined,
            ),
            requestId: crypto.randomUUID(),
            transaction: tx,
          });
          return { id, state: 'pending' };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.get(
    '/crmCompanyEmailMigrationReview/list',
    info(
      'crmCompanyEmailMigrationReviewList',
      'List legacy company email addresses waiting for a decision',
      z.array(z.unknown()),
      'This administrative queue is not part of the CRM company model; Agent reads are not offered.',
    ),
    async (c) => {
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.companyEmailMigration',
        'view',
        ['crmCompanyEmailMigrationReview'],
      );
      const rows = await connection
        .repository('crmCompanyEmailMigrationReview')
        .withPolicy(policies.crmCompanyEmailMigrationReview)
        .findMany({
          limit: 100,
          sort: (sort) => sort.field('createdAt').asc(),
        });
      return c.json({ data: rows });
    },
  );

  router.post(
    '/crmCompanyEmailMigrationReview/:id/resolve',
    info(
      'crmCompanyEmailMigrationReviewResolve',
      'Assign a legacy company email to a contact person or mark it outdated',
      z.object({ id: z.string() }),
      'This administrative decision is not part of the CRM company model; Agent writes are not offered.',
    ),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    apiValidator('json', reviewResolveSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const input = c.req.valid('json');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.companyEmailMigration',
        'resolve',
        ['crmCompanyEmailMigrationReview', 'crmContacts'],
      );
      const result = await database.transaction(async (tx) => {
        const reviews = tx
          .repository('crmCompanyEmailMigrationReview')
          .withPolicy(policies.crmCompanyEmailMigrationReview);
        const review = await reviews.findOne({ filter: { id } });
        if (!review) throw denied(decision);
        const status = storedString(review.status);
        if (status !== 'pending') {
          throw new ApiError({
            status: 'FAILED_PRECONDITION',
            reason: 'CRM_COMPANY_EMAIL_REVIEW_ALREADY_RESOLVED',
            domain: 'crm',
            message: 'This legacy address has already been resolved.',
          });
        }
        const legacyEmail = storedString(review.legacyEmail);
        const companyId =
          typeof review.companyId === 'string' ? review.companyId : null;
        let resolutionContactId: string | null = null;
        if (input.action === 'assign') {
          const contact = await tx
            .repository('crmContacts')
            .withPolicy(policies.crmContacts)
            .findOne({ filter: { id: input.contactId } });
          if (!contact) throw denied(decision);
          if (companyId && storedString(contact.companyId) !== companyId) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_COMPANY_EMAIL_REVIEW_CONTACT',
              domain: 'crm',
              message:
                'The contact person must belong to the company of the legacy address.',
            });
          }
          const currentEmail = storedString(contact.email).trim();
          if (currentEmail && currentEmail !== legacyEmail) {
            throw new ApiError({
              status: 'ALREADY_EXISTS',
              reason: 'CRM_COMPANY_EMAIL_REVIEW_CONTACT_EMAIL',
              domain: 'crm',
              message:
                'The contact person already has a different email; it was not overwritten.',
            });
          }
          if (!currentEmail) {
            await tx
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .updateOne({
                filter: { id: databaseString(contact.id, 'crmContacts.id') },
                values: { email: legacyEmail },
              });
          }
          resolutionContactId = databaseString(contact.id, 'crmContacts.id');
        }
        // Conditional on the state read above: a concurrent administrator
        // resolve must lose instead of overwriting the first decision.
        await reviews
          .updateOne({
            filter: { id, status: 'pending' },
            values: {
              status: input.action === 'assign' ? 'assigned' : 'outdated',
              resolutionContactId,
              resolvedAt: new Date(),
              resolvedBy: actor.id,
              decisionNote: input.note ?? null,
            },
          })
          .catch((error: unknown) => {
            if (
              error instanceof RepositoryError &&
              error.code === 'RECORD_NOT_FOUND'
            ) {
              throw new ApiError({
                status: 'FAILED_PRECONDITION',
                reason: 'CRM_COMPANY_EMAIL_REVIEW_ALREADY_RESOLVED',
                domain: 'crm',
                message: 'This legacy address has already been resolved.',
              });
            }
            throw error;
          });
        return {
          id,
          status: input.action === 'assign' ? 'assigned' : 'outdated',
        };
      });
      return c.json({ data: result });
    },
  );

  router.get(
    '/crmCompanies/:id/wonOpportunities',
    info(
      'crmCompanyWonOpportunities',
      'List the visible won opportunities of a company for project creation',
      z.array(z.unknown()),
      'This endpoint feeds the signed-in company preview; Agent reads use the scoped CRM repositories.',
    ),
    apiValidator('param', companyIdSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.projects',
        'create',
        ['crmCompanies', 'crmOpportunities', 'crmProjects'],
      );
      const company = await connection
        .repository('crmCompanies')
        .withPolicy(policies.crmCompanies)
        .findOne({
          filter: { id },
          select: (select) => select.fields('id'),
        });
      if (!company) throw denied(decision);
      const opportunities = await connection
        .repository('crmOpportunities')
        .withPolicy(policies.crmOpportunities)
        .findMany({
          filter: { companyId: id, stage: 'won' },
          limit: 100,
          sort: (sort) => sort.field('statusChangedAt').desc(),
          select: (select) =>
            select.fields(
              'id',
              'title',
              'amountCents',
              'currency',
              'statusChangedAt',
            ),
        });
      const projects = await connection
        .repository('crmProjects')
        .withPolicy(policies.crmProjects)
        .findMany({
          filter: { companyId: id },
          limit: 100,
          select: (select) =>
            select.fields('id', 'sourceOpportunityId', 'status'),
        });
      const projectByOpportunity = new Map(
        projects.map((project) => [
          storedString(project.sourceOpportunityId),
          project,
        ]),
      );
      return c.json({
        data: opportunities.map((opportunity) => {
          const project = projectByOpportunity.get(
            databaseString(opportunity.id, 'crmOpportunities.id'),
          );
          return {
            ...opportunity,
            projectId: project?.id ?? null,
            projectStatus: project?.status ?? null,
          };
        }),
      });
    },
  );

  router.post(
    '/crmOpportunities/:id/project',
    describeRoute({
      tags: ['CRM'],
      summary: 'Create or open the project of a won opportunity',
      operationId: 'crmCreateOpportunityProject',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: { type: 'string', pattern: '^\\d{13}\\.[\\da-f-]{36}$' },
        },
      ],
      responses: {
        200: dataResponse(z.object({ id: z.string(), created: z.boolean() })),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    apiValidator('header', idempotencyHeaderSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const key = c.req.valid('header')['idempotency-key'];
      const run = await executeIdempotentMutation<{
        id: string;
        created: boolean;
      }>({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: `crm.projects.create:${id}`,
        input: { opportunityId: id },
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.projects', 'create', [
            'crmProjects',
            'crmOpportunities',
            'crmCompanies',
            'crmContacts',
          ]);
        },
        authorizeReplay: async (result) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.projects',
            'view',
            ['crmProjects'],
          );
          const visible = await connection
            .repository('crmProjects')
            .withPolicy(policies.crmProjects)
            .findOne({
              filter: { id: result.id },
              select: (select) => select.fields('id'),
            });
          if (!visible) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.projects',
            'create',
            ['crmProjects', 'crmOpportunities', 'crmCompanies', 'crmContacts'],
          );
          const opportunity = await tx
            .repository('crmOpportunities')
            .withPolicy(policies.crmOpportunities)
            .findOne({ filter: { id } });
          if (!opportunity) throw denied(decision);
          if (opportunity.stage !== 'won') {
            throw new ApiError({
              status: 'FAILED_PRECONDITION',
              reason: 'CRM_PROJECT_NEEDS_WON_OPPORTUNITY',
              domain: 'crm',
              message:
                'A project starts only from a won opportunity. Move the opportunity through the pipeline to Won first.',
            });
          }
          const existing = await tx
            .repository('crmProjects')
            .withPolicy(policies.crmProjects)
            .findOne({ filter: { sourceOpportunityId: id } });
          if (existing) {
            return {
              id: databaseString(existing.id, 'crmProjects.id'),
              created: false,
            };
          }
          const companyId =
            typeof opportunity.companyId === 'string'
              ? opportunity.companyId
              : null;
          const contactId =
            typeof opportunity.contactId === 'string'
              ? opportunity.contactId
              : null;
          if (companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(policies.crmCompanies)
              .findOne({
                filter: { id: companyId },
                select: (select) => select.fields('id'),
              });
            if (!company) throw denied(decision);
          }
          if (contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .findOne({
                filter: { id: contactId },
                select: (select) => select.fields('id'),
              });
            if (!contact) throw denied(decision);
          }
          const now = new Date();
          const created = await tx
            .repository('crmProjects')
            .withPolicy(
              allowServerGeneratedCreateFields(policies.crmProjects, [
                'id',
              ]) as never,
            )
            .createOne({
              values: {
                id: randomUUID(),
                title: storedString(opportunity.title, 'Project'),
                sourceOpportunityId: id,
                ...(companyId ? { companyId } : {}),
                ...(contactId ? { contactId } : {}),
                ownerId: actor.id,
                status: 'planned',
                createdAt: now,
                updatedAt: now,
              },
            });
          return {
            id: databaseString(created.record.id, 'crmProjects.id'),
            created: true,
          };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  // Registered before `/crmProjects/:id` so the literal path is not read as an id.
  router.get(
    '/crmProjects/list',
    info(
      'crmProjectList',
      'List delivery projects with their source and client names',
      z.object({
        projects: z.array(z.unknown()),
        opportunities: z.array(z.object({ id: z.string(), title: z.string() })),
        companies: z.array(z.object({ id: z.string(), name: z.string() })),
        contacts: z.array(
          z.object({
            id: z.string(),
            firstName: z.string(),
            lastName: z.string(),
          }),
        ),
      }),
      'Delivery projects are part of the CRM project workspace and are reserved for signed-in application users.',
    ),
    async (c) => {
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.projects',
        'view',
        ['crmProjects', 'crmOpportunities', 'crmCompanies', 'crmContacts'],
      );
      const [projects, opportunities, companies, contacts] = await Promise.all([
        connection
          .repository('crmProjects')
          .withPolicy(policies.crmProjects)
          .findMany({
            limit: 100,
            sort: (sort) => sort.field('createdAt').desc(),
          }),
        connection
          .repository('crmOpportunities')
          .withPolicy(policies.crmOpportunities)
          .findMany({
            limit: 100,
            select: (select) => select.fields('id', 'title'),
          }),
        connection
          .repository('crmCompanies')
          .withPolicy(policies.crmCompanies)
          .findMany({
            limit: 100,
            select: (select) => select.fields('id', 'name'),
          }),
        connection
          .repository('crmContacts')
          .withPolicy(policies.crmContacts)
          .findMany({
            limit: 100,
            select: (select) => select.fields('id', 'firstName', 'lastName'),
          }),
      ]);
      return c.json({ data: { projects, opportunities, companies, contacts } });
    },
  );

  router.get(
    '/crmProjects/:id',
    info(
      'crmProject',
      'Read one CRM project with its source opportunity',
      z.unknown(),
      'The project is a signed-in CRM view; agents read the scoped CRM records through their own repositories.',
    ),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    async (c) => {
      const { id } = c.req.valid('param');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.projects',
        'view',
        ['crmProjects'],
      );
      const project = await connection
        .repository('crmProjects')
        .withPolicy(policies.crmProjects)
        .findOne({
          filter: { id },
          select: (select) => select.fields(...projectFields),
        });
      if (!project) throw denied(decision);
      return c.json({ data: project });
    },
  );

  router.post(
    '/crmContacts/create',
    info('crmCreateContact', 'Create a CRM contact in an owned company'),
    apiValidator('json', contactCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const input = c.req.valid('json');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.contacts',
        'create',
        ['crmContacts', 'crmCompanies'],
      );
      const record = await database.transaction(async (tx) => {
        if (input.companyId) {
          const company = await tx
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({ filter: { id: input.companyId } });
          if (!company) throw denied(decision);
        }
        const { companyId, ...person } = input;
        return tx
          .repository('crmContacts')
          .withPolicy(
            allowServerGeneratedCreateFields(policies.crmContacts, [
              'id',
              'ownerId',
            ]) as never,
          )
          .createOne({
            values: {
              ...person,
              ...(companyId ? { companyId } : {}),
              id: randomUUID(),
              ownerId: actor.id,
            },
          });
      });
      return c.json({ data: record });
    },
  );

  router.post(
    '/crmOpportunities/create',
    info('crmCreateOpportunity', 'Open a CRM opportunity'),
    apiValidator('json', opportunityCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const input = c.req.valid('json');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.opportunities',
        'create',
        [
          'crmOpportunities',
          'crmCompanies',
          'crmContacts',
          'crmClientRelationships',
        ],
      );
      try {
        const record = await database.transaction(async (tx) => {
          let companyId = input.companyId;
          if (companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(policies.crmCompanies)
              .findOne({ filter: { id: companyId } });
            if (!company) throw denied(decision);
          }
          if (input.contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .findOne({ filter: { id: input.contactId } });
            if (!contact) throw denied(decision);
            const contactCompanyId =
              (contact.companyId as string | null | undefined) ?? null;
            if (companyId && contactCompanyId && contactCompanyId !== companyId)
              throw denied(decision);
            companyId ??= contactCompanyId ?? undefined;
          }
          const created = await runtime.create(
            'crmOpportunities',
            {
              id: randomUUID(),
              ...(companyId ? { companyId } : {}),
              ...(input.contactId ? { contactId: input.contactId } : {}),
              title: input.title,
              ...(input.amountCents === undefined
                ? {}
                : { amountCents: input.amountCents }),
              ...(input.expectedCloseDate === undefined
                ? {}
                : { expectedCloseDate: input.expectedCloseDate }),
              currency: input.currency ?? 'PLN',
              ownerId: actor.id,
            },
            { actor, transaction: tx },
          );
          await createClientRelationship(
            tx,
            policies.crmClientRelationships,
            actor.id,
            {
              opportunityId: String(created.record.id),
              companyId: companyId ?? null,
              contactId: input.contactId ?? null,
              partyRole: 'client',
            },
          );
          return created;
        });
        return c.json({ data: record });
      } catch (error) {
        throw toApiError(error);
      }
    },
  );

  router.post(
    '/crmTasks/create',
    info('crmCreateTask', 'Create a CRM task'),
    apiValidator('json', taskCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const input = c.req.valid('json');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'create',
        [
          'crmTasks',
          'crmCompanies',
          'crmContacts',
          'crmOpportunities',
          'crmProjects',
        ],
      );
      const record = await database.transaction(async (tx) => {
        if (input.projectId) {
          const project = await tx
            .repository('crmProjects')
            .withPolicy(policies.crmProjects)
            .findOne({ filter: { id: input.projectId } });
          if (!project) throw denied(decision);
        }
        if (input.companyId) {
          const company = await tx
            .repository('crmCompanies')
            .withPolicy(policies.crmCompanies)
            .findOne({ filter: { id: input.companyId } });
          if (!company) throw denied(decision);
        }
        if (input.opportunityId) {
          const opportunity = await tx
            .repository('crmOpportunities')
            .withPolicy(policies.crmOpportunities)
            .findOne({ filter: { id: input.opportunityId } });
          if (!opportunity) throw denied(decision);
          if (
            input.companyId &&
            opportunity.companyId &&
            opportunity.companyId !== input.companyId
          )
            throw denied(decision);
        }
        if (input.contactId) {
          const contact = await tx
            .repository('crmContacts')
            .withPolicy(policies.crmContacts)
            .findOne({ filter: { id: input.contactId } });
          if (!contact) throw denied(decision);
          if (
            input.companyId &&
            contact.companyId &&
            contact.companyId !== input.companyId
          )
            throw denied(decision);
        }
        return tx
          .repository('crmTasks')
          .withPolicy(policies.crmTasks)
          .createOne({
            values: {
              ...input,
              id: randomUUID(),
              ownerId: actor.id,
              status: 'open',
              statusChangedAt: new Date(),
            },
          });
      });
      return c.json({ data: record });
    },
  );

  router.get(
    '/crmLegalDeadlines/list',
    info(
      'crmLegalDeadlineList',
      'List legal deadlines with their cases and risk counts',
      z.object({
        deadlines: z.array(z.unknown()),
        cases: z.array(
          z.object({
            id: z.string(),
            caseNumber: z.string(),
            title: z.string(),
            status: z.string(),
          }),
        ),
        risk: legalRiskSummarySchema,
      }),
      'This endpoint serves the signed-in deadline page; no agent action is registered for legal deadlines, so Agent reads are not offered.',
    ),
    async (c) => {
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'view',
        ['crmLegalDeadlines', 'crmLegalCases'],
      );
      const [deadlines, cases] = await Promise.all([
        connection
          .repository('crmLegalDeadlines')
          .withPolicy(policies.crmLegalDeadlines)
          .findMany({
            limit: 100,
            sort: (sort) => sort.field('dueAt').asc(),
          }),
        connection
          .repository('crmLegalCases')
          .withPolicy(policies.crmLegalCases)
          .findMany({
            limit: 100,
            sort: (sort) => sort.field('caseNumber').asc(),
          }),
      ]);
      // A deadline whose responsible account was removed or disabled is at
      // risk of having no one to act. The user scope service answers the
      // enabled people among the ids; a failure there must not turn into a
      // false "missing" warning for every row, so the ids count as present.
      const responsibleIds = [
        ...new Set(
          deadlines
            .map((row) => storedString(row.responsibleId))
            .filter((id) => id.length > 0),
        ),
      ].slice(0, 500);
      let enabledResponsible = new Set(responsibleIds);
      if (responsibleIds.length > 0) {
        try {
          enabledResponsible = new Set(
            await userScopes.resolve(
              [{ type: 'users', params: { userIds: responsibleIds } }],
              { connection },
            ),
          );
        } catch {
          enabledResponsible = new Set(responsibleIds);
        }
      }
      const now = new Date();
      const assessed = deadlines.map((row) => {
        const responsibleId = storedString(row.responsibleId);
        const fulfillmentStatus = storedString(row.fulfillmentStatus, 'open');
        return {
          ...row,
          fulfillmentStatus,
          risk: computeLegalDeadlineRisk({
            dueAt: storedString(row.dueAt),
            fulfillmentStatus,
            verificationStatus: storedString(
              row.verificationStatus,
              'unverified',
            ),
            responsibleId,
            responsibleExists: enabledResponsible.has(responsibleId),
            now,
          }),
        };
      });
      return c.json({
        data: {
          deadlines: assessed,
          cases,
          risk: summarizeLegalRisk(
            assessed.map((row) => ({
              fulfillmentStatus: row.fulfillmentStatus,
              risk: row.risk,
            })),
          ),
        },
      });
    },
  );

  router.get(
    '/crmLegalDeadlines/options',
    info(
      'crmLegalDeadlineOptions',
      'List legal cases available to deadlines',
      z.object({
        cases: z.array(
          z.object({
            id: z.string(),
            caseNumber: z.string(),
            title: z.string(),
            status: z.string(),
          }),
        ),
      }),
      'This endpoint supplies related-record choices for the signed-in deadline form; no agent action is registered for legal deadlines.',
    ),
    async (c) => {
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'view',
        ['crmLegalCases'],
      );
      const cases = await connection
        .repository('crmLegalCases')
        .withPolicy(policies.crmLegalCases)
        .findMany({
          limit: 100,
          sort: (sort) => sort.field('caseNumber').asc(),
        });
      return c.json({ data: { cases } });
    },
  );

  router.post(
    '/crmLegalCases/create',
    info('crmCreateLegalCase', 'Create a legal case or matter'),
    apiValidator('json', legalCaseCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const input = c.req.valid('json');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'create',
        ['crmLegalCases'],
      );
      try {
        const record = await connection
          .repository('crmLegalCases')
          .withPolicy(policies.crmLegalCases)
          .createOne({
            values: {
              ...input,
              id: randomUUID(),
              status: 'open',
              ownerId: actor.id,
            },
          });
        return c.json({ data: record });
      } catch (error) {
        if (!isUniqueConstraintViolation(error)) throw error;
        throw new ApiError({
          status: 'ALREADY_EXISTS',
          reason: 'LEGAL_CASE_NUMBER_EXISTS',
          domain: 'crm',
          message: 'A legal case with this case number already exists.',
        });
      }
    },
  );

  router.post(
    '/crmLegalDeadlines/create',
    info('crmCreateLegalDeadline', 'Register a legal deadline'),
    apiValidator('json', legalDeadlineCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const input = c.req.valid('json');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'create',
        ['crmLegalDeadlines', 'crmLegalCases'],
      );
      const legalCase = await connection
        .repository('crmLegalCases')
        .withPolicy(policies.crmLegalCases)
        .findOne({ filter: { id: input.caseId } });
      if (!legalCase) throw denied(decision);
      if (input.isCritical && input.verificationStatus === 'verified') {
        throw legalSecondConfirmationRequired();
      }
      const record = await connection
        .repository('crmLegalDeadlines')
        .withPolicy(policies.crmLegalDeadlines)
        .createOne({
          values: {
            ...input,
            id: randomUUID(),
            ownerId: actor.id,
            createdAt: new Date(),
          },
        });
      return c.json({ data: record });
    },
  );

  router.post(
    '/crmLegalDeadlines/:id/update',
    info('crmUpdateLegalDeadline', 'Update a legal deadline'),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    apiValidator('json', legalDeadlineUpdateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const { values } = c.req.valid('json');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'edit',
        ['crmLegalDeadlines', 'crmLegalCases'],
      );
      const record = await database.transaction(async (tx) => {
        const repository = tx
          .repository('crmLegalDeadlines')
          .withPolicy(
            allowServerGeneratedUpdateFields(
              policies.crmLegalDeadlines,
              LEGAL_CONFIRMATION_FIELDS,
            ),
          );
        const existing = await repository.findOne({ filter: { id } });
        if (!existing) {
          throw new ApiError({
            status: 'NOT_FOUND',
            reason: 'LEGAL_DEADLINE_NOT_FOUND',
            domain: 'crm',
            message: 'Legal deadline not found.',
          });
        }
        if (values.caseId) {
          const legalCase = await tx
            .repository('crmLegalCases')
            .withPolicy(policies.crmLegalCases)
            .findOne({ filter: { id: values.caseId } });
          if (!legalCase) throw denied(decision);
        }
        // A confirmation belongs to one critical state and one responsible
        // person: changing either makes the second person confirm again.
        const clearConfirmation =
          (values.isCritical !== undefined &&
            values.isCritical !== existing.isCritical) ||
          (values.responsibleId !== undefined &&
            values.responsibleId !== existing.responsibleId);
        const effective = {
          ...existing,
          ...values,
          ...(clearConfirmation ? LEGAL_CONFIRMATION_CLEARED : {}),
        };
        if (
          effective.isCritical &&
          effective.verificationStatus === 'verified' &&
          !hasLegalSecondConfirmation(effective)
        ) {
          throw legalSecondConfirmationRequired();
        }
        const updated = await repository.updateOne({
          filter: { id },
          values: clearConfirmation
            ? { ...values, ...LEGAL_CONFIRMATION_CLEARED }
            : values,
        });
        // Keep an audit trail of the status changes. Risk is derived from the
        // current values, so a corrected or completed deadline clears its
        // flags on the next read without anything else to reset.
        const changes: {
          readonly field: 'fulfillmentStatus' | 'verificationStatus';
          readonly fromValue: string;
          readonly toValue: string;
        }[] = [];
        for (const field of [
          'fulfillmentStatus',
          'verificationStatus',
        ] as const) {
          const next = values[field];
          const previous = storedString(existing[field]);
          if (next === undefined || next === previous) continue;
          changes.push({ field, fromValue: previous, toValue: next });
        }
        if (changes.length > 0) {
          const changedAt = new Date();
          for (const change of changes) {
            await tx.repository('crmLegalDeadlineEvents').createOne({
              values: {
                id: randomUUID(),
                deadlineId: id,
                field: change.field,
                fromValue: change.fromValue || null,
                toValue: change.toValue,
                changedById: actor.id,
                changedAt,
              },
            });
          }
        }
        return updated.record;
      });
      return c.json({ data: record });
    },
  );

  router.post(
    '/crmLegalDeadlines/:id/confirm',
    info(
      'crmConfirmLegalDeadline',
      'Record a second-person confirmation for a legal deadline',
    ),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    apiValidator('json', legalDeadlineConfirmSchema),
    async (c) => {
      const actorId = signedInId(c);
      const { id } = c.req.valid('param');
      const { outcome, note } = c.req.valid('json');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'edit',
        ['crmLegalDeadlines'],
      );
      const repository = connection
        .repository('crmLegalDeadlines')
        .withPolicy(
          allowServerGeneratedUpdateFields(
            policies.crmLegalDeadlines,
            LEGAL_CONFIRMATION_FIELDS,
          ),
        );
      const existing = await repository.findOne({ filter: { id } });
      if (!existing) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'LEGAL_DEADLINE_NOT_FOUND',
          domain: 'crm',
          message: 'Legal deadline not found.',
        });
      }
      if (!existing.isCritical) {
        throw new ApiError({
          status: 'FAILED_PRECONDITION',
          reason: 'LEGAL_DEADLINE_NOT_CRITICAL',
          domain: 'crm',
          message:
            'Only a critical legal deadline needs a second-person confirmation.',
        });
      }
      if (existing.responsibleId === actorId) {
        throw new ApiError({
          status: 'PERMISSION_DENIED',
          reason: 'LEGAL_SECOND_CONFIRMATION_SELF_DENIED',
          domain: 'crm',
          message:
            'The responsible person cannot confirm their own legal deadline.',
        });
      }
      if (existing.verificationStatus === 'verified') {
        throw new ApiError({
          status: 'FAILED_PRECONDITION',
          reason: 'LEGAL_DEADLINE_ALREADY_VERIFIED',
          domain: 'crm',
          message:
            'Unverify the legal deadline before changing its second-person confirmation.',
        });
      }
      const record = await repository.updateOne({
        filter: { id },
        values: {
          confirmedById: actorId,
          confirmedAt: new Date(),
          confirmationOutcome: outcome,
          confirmationNote: note ?? null,
        },
      });
      return c.json({ data: record });
    },
  );

  router.get(
    '/crmLegalDeadlines/:id/history',
    info(
      'crmLegalDeadlineHistory',
      'List the status changes of a legal deadline',
      z.object({ events: z.array(legalDeadlineEventSchema) }),
      'This endpoint serves the signed-in deadline detail; no agent action is registered for legal deadlines.',
    ),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    async (c) => {
      const { id } = c.req.valid('param');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'view',
        ['crmLegalDeadlines', 'crmLegalDeadlineEvents'],
      );
      const deadline = await connection
        .repository('crmLegalDeadlines')
        .withPolicy(policies.crmLegalDeadlines)
        .findOne({ filter: { id } });
      if (!deadline) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'LEGAL_DEADLINE_NOT_FOUND',
          domain: 'crm',
          message: 'Legal deadline not found.',
        });
      }
      const events = await connection
        .repository('crmLegalDeadlineEvents')
        .withPolicy(policies.crmLegalDeadlineEvents)
        .findMany({
          filter: { deadlineId: id },
          sort: (sort) => sort.field('changedAt').desc(),
          limit: 100,
        });
      return c.json({ data: { events } });
    },
  );

  router.post(
    '/crmLegalDeadlines/:id/delete',
    info('crmDeleteLegalDeadline', 'Delete a legal deadline'),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    async (c) => {
      const { id } = c.req.valid('param');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.legalDeadlines',
        'delete',
        ['crmLegalDeadlines'],
      );
      const deleted = await connection
        .repository('crmLegalDeadlines')
        .withPolicy(policies.crmLegalDeadlines)
        .deleteOne({ filter: { id } });
      if (!deleted) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'LEGAL_DEADLINE_NOT_FOUND',
          domain: 'crm',
          message: 'Legal deadline not found.',
        });
      }
      return c.json({ data: { deleted: true } });
    },
  );

  router.post(
    '/crmOpportunities/:id/delete',
    info('crmDeleteOpportunity', 'Delete a sales opportunity'),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    async (c) => {
      const { id } = c.req.valid('param');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.opportunities',
        'delete',
        ['crmOpportunities'],
      );
      const deleted = await database.transaction(async (tx) => {
        const [tasks, matters, leads] = await Promise.all([
          tx.repository('crmTasks').findMany({
            filter: { opportunityId: id },
            limit: 1,
          }),
          tx.repository('crmMatters').findMany({
            filter: { opportunityId: id },
            limit: 1,
          }),
          tx.repository('crmLeads').findMany({
            filter: { convertedOpportunityId: id },
            limit: 1,
          }),
        ]);
        if (tasks.length || matters.length || leads.length) {
          throw new ApiError({
            status: 'FAILED_PRECONDITION',
            reason: 'OPPORTUNITY_HAS_DEPENDENTS',
            domain: 'crm',
            message:
              'This opportunity still has linked tasks, legal matters or a source lead. Reassign or unlink them before deleting the opportunity.',
          });
        }
        // Client-relationship rows belong to the opportunity; remove those links,
        // never the underlying company or contact records.
        const relationships = await tx
          .repository('crmClientRelationships')
          .findMany({ filter: { opportunityId: id }, limit: 100 });
        for (const relationship of relationships) {
          await tx.repository('crmClientRelationships').deleteOne({
            filter: {
              id: databaseString(relationship.id, 'crmClientRelationships.id'),
            },
          });
        }
        return tx
          .repository('crmOpportunities')
          .withPolicy(policies.crmOpportunities)
          .deleteOne({ filter: { id } });
      });
      if (!deleted) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'OPPORTUNITY_NOT_FOUND',
          domain: 'crm',
          message: 'Opportunity not found.',
        });
      }
      return c.json({ data: { deleted: true } });
    },
  );

  router.post(
    '/crmOpportunities/:id/activities',
    describeRoute({
      tags: ['CRM'],
      summary: 'Create an activity for an opportunity',
      operationId: 'crmCreateOpportunityActivity',
      parameters: [
        {
          in: 'header',
          name: 'Idempotency-Key',
          required: true,
          schema: {
            type: 'string',
            pattern: '^\\d{13}\\.[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}$',
          },
          description:
            'A unique key for this activity submission; reuse it only to retry the same input.',
        },
      ],
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      responses: {
        200: dataResponse(z.unknown()),
        400: apiErrorResponse(
          400,
          'Invalid activity input or idempotency key.',
        ),
        409: apiErrorResponse(
          409,
          'The idempotency key conflicts with another submission.',
        ),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', opportunityActivityIdempotencyHeaderSchema),
    apiValidator('json', opportunityActivitySchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { id } = c.req.valid('param');
      const key = c.req.valid('header')['idempotency-key'];
      const input = c.req.valid('json');

      const accessFor = async () => ({
        opportunity: await requirePolicies(
          c.get('authz'),
          'crm.opportunities',
          'view',
          ['crmOpportunities'],
        ),
        tasks: await requirePolicies(c.get('authz'), 'crm.tasks', 'create', [
          'crmTasks',
          'crmCompanies',
        ]),
      });

      const assertTargetVisible = async (
        target: DatabaseConnection,
        access: Awaited<ReturnType<typeof accessFor>>,
      ) => {
        const opportunity = await target
          .repository('crmOpportunities')
          .withPolicy(access.opportunity.policies.crmOpportunities)
          .findOne({ filter: { id } });
        if (!opportunity) throw denied(access.opportunity.decision);
        const companyId = relationId(opportunity.companyId);

        if (companyId) {
          const company = await target
            .repository('crmCompanies')
            .withPolicy(access.tasks.policies.crmCompanies)
            .findOne({ filter: { id: companyId } });
          if (!company) throw denied(access.tasks.decision);
        }

        return { opportunity, companyId };
      };

      let access: Awaited<ReturnType<typeof accessFor>> | undefined;
      const result = await executeIdempotentMutation({
        connection,
        key,
        principal: `crm:${actor.id}`,
        operation: `crm.opportunities.activity.create:${id}`,
        input,
        authorize: async () => {
          access = await accessFor();
          await assertTargetVisible(connection, access);
        },
        authorizeReplay: async () => {
          const current = await accessFor();
          await assertTargetVisible(connection, current);
          // A create-only user cannot use the task read policy to replay their
          // own receipt. The receipt is scoped to this principal, operation and
          // opportunity, and current create plus opportunity access are rechecked.
        },
        execute: async (tx) => {
          const current = access ?? (await accessFor());
          const { opportunity, companyId } = await assertTargetVisible(
            tx,
            current,
          );
          return tx
            .repository('crmTasks')
            .withPolicy(current.tasks.policies.crmTasks)
            .createOne({
              values: {
                id: randomUUID(),
                subject: input.subject,
                ...(input.description === undefined
                  ? {}
                  : { description: input.description }),
                ...(input.dueAt === undefined ? {} : { dueAt: input.dueAt }),
                status: 'open',
                statusChangedAt: new Date(),
                ownerId: actor.id,
                ...(companyId ? { companyId } : {}),
                opportunityId: opportunity.id,
                ...(opportunity.contactId
                  ? { contactId: opportunity.contactId }
                  : {}),
              },
            });
        },
      });

      return c.json({ data: result.data });
    },
  );

  router.get(
    '/crmTasks/timeTotals',
    describeRoute({
      tags: ['CRM'],
      summary: 'Get tracked time totals for visible CRM tasks',
      operationId: 'crmTaskTimeTotals',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      'x-agent-read-opt-out':
        'Task time totals are available only to application users with the trackTime permission.',
      responses: {
        200: dataResponse(
          z.array(
            z.object({
              taskId: z.string(),
              totalSeconds: z.number().int().nonnegative(),
            }),
          ),
        ),
        ...apiErrorResponses,
      },
    }),
    async (c) => {
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'trackTime',
        ['crmTasks', 'crmTaskTimeEntries'],
      );
      const visibleTasks = connection
        .repository('crmTasks')
        .withPolicy(policies.crmTasks)
        .findMany({
          select: (select) => select.fields('id'),
        });
      const taskIds: string[] = [];
      for await (const task of visibleTasks) {
        taskIds.push(task.id as string);
      }
      if (taskIds.length === 0) return c.json({ data: [] });

      const totalsByTask = new Map<string, number>();
      for (let offset = 0; offset < taskIds.length; offset += 100) {
        const batchTaskIds = taskIds.slice(offset, offset + 100);
        const totals = await connection
          .repository('crmTaskTimeEntries')
          .withPolicy(policies.crmTaskTimeEntries)
          .groupBy({
            by: ['taskId'],
            filter: (filter) =>
              filter.or(
                batchTaskIds.map((taskId) =>
                  filter.string('taskId').eq(taskId),
                ),
              ),
            aggregate: (aggregate) => ({
              totalSeconds: aggregate.sum('durationSeconds'),
            }),
          });
        for (const total of totals) {
          totalsByTask.set(
            total.taskId as string,
            Number(total.totalSeconds ?? 0),
          );
        }
      }
      return c.json({
        data: [...totalsByTask].map(([taskId, totalSeconds]) => ({
          taskId,
          totalSeconds,
        })),
      });
    },
  );

  router.get(
    '/crmTasks/:id/timeEntries',
    describeRoute({
      tags: ['CRM'],
      summary: 'List time entries for a visible CRM task',
      operationId: 'crmTaskTimeEntriesList',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      'x-agent-read-opt-out':
        'Task time entries are private user records and are not exposed to agents.',
      responses: {
        200: dataResponse(
          z.object({
            entries: z.array(taskTimeEntryRecordSchema),
            totalSeconds: z.number().int().nonnegative(),
          }),
        ),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    async (c) => {
      const { id } = c.req.valid('param');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'trackTime',
        ['crmTasks', 'crmTaskTimeEntries'],
      );
      const task = await connection
        .repository('crmTasks')
        .withPolicy(policies.crmTasks)
        .findOne({ filter: { id } });
      if (!task) throw denied(decision);

      const entriesRepository = connection
        .repository('crmTaskTimeEntries')
        .withPolicy(policies.crmTaskTimeEntries);
      const [entries, totals] = await Promise.all([
        entriesRepository.findMany({
          filter: { taskId: id },
          sort: (sort) => sort.field('startedAt').desc(),
          limit: 50,
        }),
        entriesRepository.groupBy({
          by: ['taskId'],
          filter: { taskId: id },
          aggregate: (aggregate) => ({
            totalSeconds: aggregate.sum('durationSeconds'),
          }),
        }),
      ]);
      return c.json({
        data: {
          entries,
          totalSeconds: Number(totals[0]?.totalSeconds ?? 0),
        },
      });
    },
  );

  router.post(
    '/crmTasks/:id/timeEntries',
    describeRoute({
      tags: ['CRM'],
      summary: 'Record time spent on a CRM task',
      operationId: 'crmTaskTimeEntryCreate',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      responses: {
        200: dataResponse(taskTimeEntryRecordSchema),
        ...apiErrorResponses,
      },
    }),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', taskTimeEntrySchema),
    async (c) => {
      const { id: taskId } = c.req.valid('param');
      const input = c.req.valid('json');
      const actorId = signedInId(c);
      const durationSeconds = Math.floor(
        (Date.parse(input.endedAt) - Date.parse(input.startedAt)) / 1000,
      );
      if (durationSeconds < 1) {
        throw new ApiError({
          status: 'INVALID_ARGUMENT',
          reason: 'CRM_TIME_RANGE_TOO_SHORT',
          domain: 'crm',
          message: 'A time entry must record at least one second.',
        });
      }

      const run = await executeIdempotentMutation<{
        id: string;
        taskId: string;
        userId: string;
        startedAt: string;
        endedAt: string;
        durationSeconds: number;
        note?: string;
        tags?: string[];
      }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: `crm/tasks/${taskId}/timeEntries/create`,
        input: { taskId, ...input },
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.tasks', 'trackTime', [
            'crmTasks',
            'crmTaskTimeEntries',
          ]);
        },
        authorizeReplay: async (result) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.tasks',
            'trackTime',
            ['crmTasks', 'crmTaskTimeEntries'],
          );
          if (result.taskId !== taskId) throw denied(decision);
          const visibleTask = await connection
            .repository('crmTasks')
            .withPolicy(policies.crmTasks)
            .findOne({ filter: { id: taskId } });
          if (!visibleTask) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.tasks',
            'trackTime',
            ['crmTasks', 'crmTaskTimeEntries'],
          );
          const task = await tx
            .repository('crmTasks')
            .withPolicy(policies.crmTasks)
            .findOne({ filter: { id: taskId } });
          if (!task) throw denied(decision);

          const id = randomUUID();
          await tx
            .repository('crmTaskTimeEntries')
            .withPolicy(
              allowServerGeneratedCreateFields(policies.crmTaskTimeEntries, [
                'id',
                'userId',
                'durationSeconds',
              ]) as never,
            )
            .createOne({
              values: {
                id,
                taskId,
                userId: actorId,
                startedAt: new Date(input.startedAt),
                endedAt: new Date(input.endedAt),
                durationSeconds,
                ...(input.note ? { note: input.note } : {}),
                ...(input.tags?.length ? { tags: input.tags } : {}),
              },
              select: (select) => select.fields('id'),
            });
          return {
            id,
            taskId,
            userId: actorId,
            startedAt: input.startedAt,
            endedAt: input.endedAt,
            durationSeconds,
            ...(input.note ? { note: input.note } : {}),
            ...(input.tags?.length ? { tags: input.tags } : {}),
          };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.get(
    '/crmOpportunities/lifecycle',
    describeRoute({
      tags: ['CRM'],
      summary: 'Describe the opportunity pipeline',
      operationId: 'crmOpportunityLifecycle',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }, { runToken: [] }],
      ...cliRoute({
        command: 'crm opportunities pipeline',
        action: 'crm.opportunities/view',
      }),
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    async (c) => {
      await requirePolicies(c.get('authz'), 'crm.opportunities', 'view', [
        'crmOpportunities',
      ]);
      return c.json({ data: runtime.describe('crmOpportunities') });
    },
  );

  router.get(
    '/crmOpportunities/:id/view',
    describeRoute({
      tags: ['CRM'],
      summary: 'View an opportunity with its pipeline state',
      operationId: 'crmOpportunityView',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }, { runToken: [] }],
      ...cliRoute({
        command: 'crm opportunities stage',
        args: ['id'],
        action: 'crm.opportunities/view',
      }),
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    async (c) => {
      const actor = { id: signedInId(c) };
      const id = c.req.valid('param').id;
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.opportunities',
        'view',
        ['crmOpportunities'],
      );
      const record = await connection
        .repository('crmOpportunities')
        .withPolicy(policies.crmOpportunities)
        .findOne({ filter: { id } });
      if (!record)
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'OPPORTUNITY_NOT_FOUND',
          domain: 'crm',
          message: 'Opportunity not found.',
        });
      try {
        const name = await runtime.boundLifecycle('crmOpportunities', id);
        const view = await runtime.view(name, id, actor);
        // The lifecycle view carries transition metadata, but its record is not
        // a substitute for the caller's field-scoped repository read.
        return c.json({ data: { ...view, record } });
      } catch (error) {
        throw toApiError(error);
      }
    },
  );

  /**
   * Opens the one delivery project of a won opportunity inside the caller's
   * transaction. `sourceOpportunityId` is unique, so a repeat returns the row
   * that already exists instead of a second project. The project keeps the
   * opportunity's client links and owner; nothing is invented when the
   * opportunity has no company or contact.
   */
  async function openProjectForOpportunity(
    tx: DatabaseConnection,
    policies: Record<string, unknown>,
    opportunityId: string,
    opportunity: Record<string, unknown>,
  ): Promise<{ projectId: string; created: boolean }> {
    const projectRepository = tx
      .repository('crmProjects')
      .withPolicy(policies.crmProjects as never);
    const existing = await projectRepository.findOne({
      filter: { sourceOpportunityId: opportunityId },
    });
    if (existing) {
      return {
        projectId: databaseString(existing.id, 'crmProjects.id'),
        created: false,
      };
    }
    const companyId = relationId(opportunity.companyId);
    const contactId = relationId(opportunity.contactId);
    const ownerId = relationId(opportunity.ownerId);
    if (!ownerId) {
      throw new Error('The source opportunity has no owner to inherit.');
    }
    const id = randomUUID();
    const now = new Date();
    await tx
      .repository('crmProjects')
      .withPolicy(
        allowServerGeneratedCreateFields(policies.crmProjects, [
          'id',
          'ownerId',
          'status',
          'createdAt',
          'updatedAt',
        ]) as never,
      )
      .createOne({
        values: {
          id,
          title: databaseString(opportunity.title, 'crmOpportunities.title'),
          sourceOpportunityId: opportunityId,
          ...(companyId ? { companyId } : {}),
          ...(contactId ? { contactId } : {}),
          ownerId,
          status: 'planned',
          createdAt: now,
          updatedAt: now,
        },
        select: (select) => select.fields('id'),
      });
    return { projectId: id, created: true };
  }

  router.post(
    '/crmOpportunities/:id/fire',
    info('crmOpportunityFire', 'Move an opportunity to the next stage'),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('json', fireSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const id = c.req.valid('param').id;
      const body = c.req.valid('json');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.opportunities',
        'advance',
        ['crmOpportunities'],
      );
      const record = await connection
        .repository('crmOpportunities')
        .withPolicy(policies.crmOpportunities)
        .findOne({ filter: { id } });
      if (!record)
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'OPPORTUNITY_NOT_FOUND',
          domain: 'crm',
          message: 'Opportunity not found.',
        });
      try {
        const name = await runtime.boundLifecycle('crmOpportunities', id);
        const fireOptions = {
          actor,
          manual: true,
          // Round-trip through JSON so the payload matches the JsonObject input.
          input:
            body.input === undefined
              ? undefined
              : (JSON.parse(JSON.stringify(body.input)) as Record<
                  string,
                  string | number | boolean | null
                >),
          ...(body.expectVersion === undefined
            ? {}
            : { expect: { version: body.expectVersion } }),
        };
        if (body.transition === 'win') {
          // Winning is the only door to delivery: the opportunity transition
          // and its project commit in one transaction, so a refusal leaves
          // both the opportunity and the project untouched.
          const projectAuthorization = await requirePolicies(
            c.get('authz'),
            'crm.projects',
            'create',
            ['crmProjects', 'crmOpportunities', 'crmCompanies', 'crmContacts'],
          );
          const outcome = await database.transaction(async (tx) => {
            const result = await runtime.fire(name, id, body.transition, {
              ...fireOptions,
              transaction: tx,
            });
            const source = await tx
              .repository('crmOpportunities')
              .withPolicy(projectAuthorization.policies.crmOpportunities)
              .findOne({ filter: { id } });
            if (!source) throw denied(projectAuthorization.decision);
            const project = await openProjectForOpportunity(
              tx,
              projectAuthorization.policies,
              id,
              source,
            );
            return { result, ...project };
          });
          const view = await runtime.view(name, id, actor);
          return c.json({
            data: {
              ...view,
              replayed: outcome.result.replayed === true,
              projectId: outcome.projectId,
              projectCreated: outcome.created,
            },
          });
        }
        const result = await runtime.fire(
          name,
          id,
          body.transition,
          fireOptions,
        );
        const view = await runtime.view(name, id, actor);
        return c.json({
          data: { ...view, replayed: result.replayed === true },
        });
      } catch (error) {
        throw toApiError(error);
      }
    },
  );

  router.post(
    '/crmOpportunities/:id/create-project',
    info(
      'crmCreateProjectFromOpportunity',
      'Open a delivery project for a won opportunity',
      z.object({
        opportunityId: z.string(),
        projectId: z.string(),
        created: z.boolean(),
      }),
    ),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    async (c) => {
      const actorId = signedInId(c);
      const opportunityId = c.req.valid('param').id;
      const authorizeCreate = () =>
        requirePolicies(c.get('authz'), 'crm.projects', 'create', [
          'crmProjects',
          'crmOpportunities',
          'crmCompanies',
          'crmContacts',
        ]);
      // Authorization resolves policies through the database, so it runs
      // before the business transaction opens.
      let resolvedAuthorization:
        Awaited<ReturnType<typeof authorizeCreate>> | undefined;
      const authorize = async () => {
        resolvedAuthorization = await authorizeCreate();
      };
      let run;
      try {
        run = await executeIdempotentMutation<{
          opportunityId: string;
          projectId: string;
          created: boolean;
        }>({
          connection,
          key: c.req.valid('header')['idempotency-key'],
          principal: `${app.appName}:${actorId}`,
          operation: `crm/opportunities/${opportunityId}/create-project`,
          input: { opportunityId },
          authorize,
          authorizeReplay: async (result) => {
            await authorize();
            const { decision, policies } = resolvedAuthorization!;
            const project = await connection
              .repository('crmProjects')
              .withPolicy(policies.crmProjects)
              .findOne({ filter: { id: result.projectId } });
            if (!project) throw denied(decision);
          },
          execute: async (tx) => {
            if (!resolvedAuthorization) await authorize();
            const { decision, policies } = resolvedAuthorization!;
            const opportunity = await tx
              .repository('crmOpportunities')
              .withPolicy(policies.crmOpportunities)
              .findOne({ filter: { id: opportunityId } });
            if (!opportunity) throw denied(decision);
            if (opportunity.stage !== 'won') {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_OPPORTUNITY_NOT_WON',
                domain: 'crm',
                message: 'Only a won opportunity can open a project.',
              });
            }
            return {
              opportunityId,
              ...(await openProjectForOpportunity(
                tx,
                policies,
                opportunityId,
                opportunity,
              )),
            };
          },
        });
      } catch (error) {
        // A concurrent request may have inserted the project after this one
        // checked; the unique source opportunity is the final guard, and the
        // project that won the race is the answer.
        if (isUniqueConstraintViolation(error)) {
          if (!resolvedAuthorization) await authorize();
          const existing = await connection
            .repository('crmProjects')
            .withPolicy(resolvedAuthorization!.policies.crmProjects)
            .findOne({ filter: { sourceOpportunityId: opportunityId } });
          if (existing) {
            return c.json({
              data: {
                opportunityId,
                projectId: databaseString(existing.id, 'crmProjects.id'),
                created: false,
              },
            });
          }
        }
        throw error;
      }
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.post(
    '/crmProjects/:id/update',
    info(
      'crmUpdateProject',
      'Update a delivery project',
      z.object({ id: z.string() }),
    ),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator(
      'json',
      z.strictObject({
        values: z
          .strictObject({
            title: z.string().trim().min(1).max(255).optional(),
            description: z.string().max(5000).nullable().optional(),
            status: z.enum(PROJECT_STATUSES).optional(),
          })
          .refine((values) => Object.keys(values).length > 0),
      }),
    ),
    async (c) => {
      const actorId = signedInId(c);
      const { id } = c.req.valid('param');
      const input = c.req.valid('json');
      const authorizeEdit = () =>
        requirePolicies(c.get('authz'), 'crm.projects', 'edit', [
          'crmProjects',
        ]);
      const run = await executeIdempotentMutation<{ id: string }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: `crm/projects/${id}/update`,
        input: { id, ...input },
        authorize: async () => {
          await authorizeEdit();
        },
        authorizeReplay: async (result) => {
          await authorizeEdit();
          const { decision, policies } = await authorizeEdit();
          const project = await connection
            .repository('crmProjects')
            .withPolicy(policies.crmProjects)
            .findOne({ filter: { id: result.id } });
          if (!project) throw denied(decision);
        },
        execute: async (tx) => {
          const { decision, policies } = await authorizeEdit();
          const repository = tx
            .repository('crmProjects')
            .withPolicy(
              allowServerGeneratedUpdateFields(policies.crmProjects, [
                'updatedAt',
              ]) as never,
            );
          const current = await repository.findOne({ filter: { id } });
          if (!current) throw denied(decision);
          await repository.updateOne({
            filter: { id },
            values: { ...input.values, updatedAt: new Date() },
          });
          return { id };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.get(
    '/crmOpportunities/:id/project',
    info(
      'crmOpportunityProject',
      'Read the delivery project of an opportunity',
      z.object({ project: z.unknown().nullable() }),
      'Delivery projects are part of the CRM project workspace and are reserved for signed-in application users.',
    ),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    async (c) => {
      const id = c.req.valid('param').id;
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.projects',
        'view',
        ['crmProjects', 'crmOpportunities'],
      );
      const opportunity = await connection
        .repository('crmOpportunities')
        .withPolicy(policies.crmOpportunities)
        .findOne({ filter: { id } });
      if (!opportunity) throw denied(decision);
      const project = await connection
        .repository('crmProjects')
        .withPolicy(policies.crmProjects)
        .findOne({ filter: { sourceOpportunityId: id } });
      return c.json({ data: { project: project ?? null } });
    },
  );

  router.get(
    '/crmProjects/:id/view',
    info(
      'crmProjectView',
      'View a delivery project with its source opportunity and tasks',
      z.unknown(),
      'Delivery projects are part of the CRM project workspace and are reserved for signed-in application users.',
    ),
    apiValidator('param', z.object({ id: z.string().min(1) })),
    async (c) => {
      const id = c.req.valid('param').id;
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.projects',
        'view',
        [
          'crmProjects',
          'crmOpportunities',
          'crmCompanies',
          'crmContacts',
          'crmTasks',
        ],
      );
      const project = await connection
        .repository('crmProjects')
        .withPolicy(policies.crmProjects)
        .findOne({ filter: { id } });
      if (!project) throw denied(decision);
      const opportunityId = relationId(project.sourceOpportunityId);
      const companyId = relationId(project.companyId);
      const contactId = relationId(project.contactId);
      const [opportunity, company, contact, tasks] = await Promise.all([
        opportunityId
          ? connection
              .repository('crmOpportunities')
              .withPolicy(policies.crmOpportunities)
              .findOne({ filter: { id: opportunityId } })
          : null,
        companyId
          ? connection
              .repository('crmCompanies')
              .withPolicy(policies.crmCompanies)
              .findOne({ filter: { id: companyId } })
          : null,
        contactId
          ? connection
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .findOne({ filter: { id: contactId } })
          : null,
        connection
          .repository('crmTasks')
          .withPolicy(policies.crmTasks)
          .findMany({
            filter: { projectId: id },
            limit: 100,
            select: (select) => select.fields(...taskPickerFields),
          }),
      ]);
      return c.json({
        data: { project, opportunity, company, contact, tasks },
      });
    },
  );

  // Customer 360: one read model over the Client Identity and every module
  // that records a relationship with it. Companies and contacts stay the only
  // customer registry; the supporting notes, legal matters and attachments
  // point at them.
  const customerNotFound = (): ApiError =>
    new ApiError({
      status: 'NOT_FOUND',
      reason: 'CRM_CUSTOMER_NOT_FOUND',
      domain: 'crm',
      message: 'Customer not found.',
    });

  const isoValue = (value: unknown): string | null => {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'string' && value.length > 0) return value;
    return null;
  };

  /** A column value that is known to be text, without stringifying an object. */
  const stringValue = (value: unknown, fallback = ''): string => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'bigint') {
      return String(value);
    }
    return fallback;
  };

  // Only the fields the Customer 360 grants may leave the server. A policy
  // limits what may be requested; selecting explicitly keeps private columns
  // (a company's VAT snapshot, a file's disk and key) out of the answer.
  const customerCompanyFields = [
    'id',
    'name',
    'industry',
    'website',
    'phone',
    'address',
    'ownerId',
    'nip',
    'regon',
    'krs',
    'vatStatus',
    'workingAddress',
    'residenceAddress',
  ] as const;
  const customerContactFields = [
    'id',
    'companyId',
    'firstName',
    'lastName',
    'email',
    'phone',
    'title',
    'ownerId',
  ] as const;
  const customerOpportunityFields = [
    'id',
    'companyId',
    'contactId',
    'title',
    'amountCents',
    'expectedCloseDate',
    'currency',
    'stage',
    'statusChangedAt',
    'lifecycleVersion',
    'ownerId',
  ] as const;
  const customerLeadFields = [
    'id',
    'title',
    'companyId',
    'contactId',
    'labels',
    'ownerId',
    'convertedOpportunityId',
    'convertedAt',
    'sourceMailAccountId',
    'sourceMailMessageId',
    'sourceMailSender',
    'sourceMailReceivedAt',
    'rejectedAt',
  ] as const;
  const customerTaskFields = [
    'id',
    'subject',
    'description',
    'dueAt',
    'status',
    'statusChangedAt',
    'ownerId',
    'companyId',
    'opportunityId',
    'contactId',
    'leadId',
  ] as const;
  const customerTimeEntryFields = [
    'id',
    'taskId',
    'userId',
    'startedAt',
    'endedAt',
    'durationSeconds',
    'note',
    'tags',
  ] as const;
  const customerNoteFields = [
    'id',
    'companyId',
    'contactId',
    'opportunityId',
    'leadId',
    'matterId',
    'kind',
    'title',
    'body',
    'direction',
    'address',
    'occurredAt',
    'ownerId',
    'createdAt',
  ] as const;
  const customerMatterFields = [
    'id',
    'matterNumber',
    'title',
    'description',
    'status',
    'clientCompanyId',
    'clientContactId',
    'leadId',
    'opportunityId',
    'ownerId',
    'openedAt',
    'closedAt',
  ] as const;
  const customerAttachmentFields = [
    'id',
    'filename',
    'ext',
    'mimeType',
    'size',
    'createdAt',
    'updatedAt',
    'companyId',
    'contactId',
    'ownerId',
  ] as const;
  const customerTransitionFields = [
    'id',
    'lifecycle',
    'recordId',
    'transition',
    'from',
    'to',
    'actorId',
    'at',
    'version',
  ] as const;

  const readCustomer = async (
    policies: Record<string, never>,
    type: 'company' | 'contact',
    id: string,
  ): Promise<{
    company: Record<string, unknown> | null;
    contact: Record<string, unknown> | null;
  }> => {
    const companies = connection
      .repository('crmCompanies')
      .withPolicy(policies.crmCompanies);
    const contacts = connection
      .repository('crmContacts')
      .withPolicy(policies.crmContacts);
    if (type === 'company') {
      const company = await companies.findOne({
        filter: { id },
        select: (select) => select.fields(...customerCompanyFields),
      });
      if (!company) throw customerNotFound();
      return { company, contact: null };
    }
    const contact = await contacts.findOne({
      filter: { id },
      select: (select) => select.fields(...customerContactFields),
    });
    if (!contact) throw customerNotFound();
    const companyId = contact.companyId;
    const company =
      typeof companyId === 'string'
        ? await companies.findOne({
            filter: { id: companyId },
            select: (select) => select.fields(...customerCompanyFields),
          })
        : undefined;
    return {
      company: company ?? null,
      contact,
    };
  };

  const customerLabel = (
    company: Record<string, unknown> | null,
    contact: Record<string, unknown> | null,
  ): string => {
    if (contact) {
      return [contact.firstName, contact.lastName]
        .filter((part): part is string => typeof part === 'string' && !!part)
        .join(' ');
    }
    return typeof company?.name === 'string' ? company.name : '';
  };

  const customerIdsOf = async (
    policies: Record<string, never>,
    type: 'company' | 'contact',
    id: string,
    company: Record<string, unknown> | null,
    contact: Record<string, unknown> | null,
  ): Promise<{
    companyIds: string[];
    contactIds: string[];
    contacts: Record<string, unknown>[];
  }> => {
    const contacts =
      type === 'company'
        ? ((await connection
            .repository('crmContacts')
            .withPolicy(policies.crmContacts)
            .findMany({
              filter: { companyId: id },
              limit: 100,
              select: (select) => select.fields(...customerContactFields),
            })) as Record<string, unknown>[])
        : contact
          ? [contact]
          : [];
    const companyIds = [
      ...new Set([
        ...(company && typeof company.id === 'string' ? [company.id] : []),
        ...contacts
          .map((row) => row.companyId)
          .filter((value): value is string => typeof value === 'string'),
      ]),
    ];
    const contactIds = [
      ...new Set(
        contacts
          .map((row) => row.id)
          .filter((value): value is string => typeof value === 'string'),
      ),
    ];
    return { companyIds, contactIds, contacts };
  };

  const customerScopeFilter =
    (fields: readonly string[], companyIds: string[], contactIds: string[]) =>
    (filter: FilterBuilder) =>
      filter.or(
        fields.flatMap((field) =>
          [...companyIds, ...contactIds].map((value) =>
            filter.string(field).eq(value),
          ),
        ),
      );

  router.get(
    '/crmCustomers/:type/:id/360',
    info(
      'crmCustomer360',
      'Read the unified Customer 360 profile and relationship timeline',
      z.unknown(),
      'The Customer 360 profile is a signed-in CRM view; agents read the scoped CRM records through their own repositories.',
    ),
    apiValidator('param', customerParamSchema),
    async (c) => {
      const { type, id } = c.req.valid('param');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.customers',
        'view',
        [
          'crmCompanies',
          'crmContacts',
          'crmOpportunities',
          'crmLeads',
          'crmTasks',
          'crmTaskTimeEntries',
          'crmNotes',
          'crmMatters',
          'crmAttachments',
          'lifecycleTransitions',
        ],
      );
      const { company, contact } = await readCustomer(policies, type, id);
      const { companyIds, contactIds, contacts } = await customerIdsOf(
        policies,
        type,
        id,
        company,
        contact,
      );
      const scopeValues = [...companyIds, ...contactIds];
      const related = async <T>(
        repository: string,
        fields: readonly string[],
        options: {
          sort?: string;
          limit?: number;
          select: readonly string[];
        },
      ): Promise<T[]> => {
        if (scopeValues.length === 0) return Promise.resolve([]);
        const sortField = options.sort;
        const rows = await connection
          .repository(repository)
          .withPolicy(policies[repository])
          .findMany({
            filter: customerScopeFilter(fields, companyIds, contactIds),
            ...(sortField
              ? { sort: (sort) => sort.field(sortField).desc() }
              : {}),
            limit: options.limit ?? 100,
            select: (select) => select.fields(...options.select),
          });
        return rows as T[];
      };
      const [opportunities, leads, notes, matters, attachments] =
        await Promise.all([
          related<Record<string, unknown>>(
            'crmOpportunities',
            ['companyId', 'contactId'],
            { select: customerOpportunityFields },
          ),
          related<Record<string, unknown>>(
            'crmLeads',
            ['companyId', 'contactId'],
            { select: customerLeadFields },
          ),
          related<Record<string, unknown>>(
            'crmNotes',
            ['companyId', 'contactId'],
            {
              sort: 'occurredAt',
              limit: 200,
              select: customerNoteFields,
            },
          ),
          related<Record<string, unknown>>(
            'crmMatters',
            ['clientCompanyId', 'clientContactId'],
            {
              sort: 'openedAt',
              limit: 100,
              select: customerMatterFields,
            },
          ),
          related<Record<string, unknown>>(
            'crmAttachments',
            ['companyId', 'contactId'],
            {
              sort: 'createdAt',
              limit: 100,
              select: customerAttachmentFields,
            },
          ),
        ]);
      const opportunityIds = opportunities
        .map((row) => row.id)
        .filter((value): value is string => typeof value === 'string');
      const leadIds = leads
        .map((row) => row.id)
        .filter((value): value is string => typeof value === 'string');

      const tasks =
        scopeValues.length === 0 &&
        opportunityIds.length === 0 &&
        leadIds.length === 0
          ? []
          : await connection
              .repository('crmTasks')
              .withPolicy(policies.crmTasks)
              .findMany({
                filter: (filter) =>
                  filter.or([
                    ...scopeValues.flatMap((value) => [
                      filter.string('companyId').eq(value),
                      filter.string('contactId').eq(value),
                    ]),
                    ...opportunityIds.map((value) =>
                      filter.string('opportunityId').eq(value),
                    ),
                    ...leadIds.map((value) =>
                      filter.string('leadId').eq(value),
                    ),
                  ]),
                sort: (sort) => sort.field('statusChangedAt').desc(),
                limit: 200,
                select: (select) => select.fields(...customerTaskFields),
              });
      const taskIds = tasks
        .map((row) => row.id)
        .filter((value): value is string => typeof value === 'string');
      const timeEntries =
        taskIds.length === 0
          ? []
          : await connection
              .repository('crmTaskTimeEntries')
              .withPolicy(policies.crmTaskTimeEntries)
              .findMany({
                filter: (filter) =>
                  filter.or(
                    taskIds.map((value) => filter.string('taskId').eq(value)),
                  ),
                sort: (sort) => sort.field('startedAt').desc(),
                limit: 200,
                select: (select) => select.fields(...customerTimeEntryFields),
              });
      const transitions =
        opportunityIds.length === 0
          ? []
          : await connection
              .repository('lifecycleTransitions')
              .withPolicy(policies.lifecycleTransitions)
              .findMany({
                filter: (filter) =>
                  filter.and([
                    filter.string('lifecycle').eq('crmOpportunities'),
                    filter.or(
                      opportunityIds.map((value) =>
                        filter.string('recordId').eq(value),
                      ),
                    ),
                  ]),
                sort: (sort) => sort.field('at').desc(),
                limit: 200,
                select: (select) => select.fields(...customerTransitionFields),
              });

      const labelOf = (
        row: Record<string, unknown>,
        fallback: string,
      ): string =>
        typeof row.title === 'string'
          ? row.title
          : typeof row.subject === 'string'
            ? row.subject
            : typeof row.filename === 'string'
              ? row.filename
              : fallback;

      const timeline: Array<{
        id: string;
        kind: string;
        at: string;
        record: { type: string; id: string; label: string };
        detail: Record<string, string | number | null>;
      }> = [];
      const add = (
        entry: Omit<(typeof timeline)[number], 'id'> & { id: string },
      ): void => {
        timeline.push(entry);
      };
      for (const opportunity of opportunities) {
        const recordId = String(opportunity.id);
        const label = labelOf(opportunity, recordId);
        const at = isoValue(opportunity.statusChangedAt);
        if (at) {
          add({
            id: `opportunity:${recordId}:state`,
            kind: 'opportunity.state',
            at,
            record: { type: 'opportunity', id: recordId, label },
            detail: {
              stage:
                typeof opportunity.stage === 'string'
                  ? opportunity.stage
                  : null,
              amountCents:
                typeof opportunity.amountCents === 'number'
                  ? opportunity.amountCents
                  : null,
              currency:
                typeof opportunity.currency === 'string'
                  ? opportunity.currency
                  : null,
            },
          });
        }
      }
      const opportunityById = new Map(
        opportunities.map((row) => [stringValue(row.id), row]),
      );
      for (const transition of transitions) {
        const recordId = stringValue(transition.recordId);
        const opportunity = opportunityById.get(recordId);
        const at = isoValue(transition.at);
        if (!at) continue;
        add({
          id: `opportunity:${recordId}:transition:${stringValue(transition.id)}`,
          kind: 'opportunity.stage',
          at,
          record: {
            type: 'opportunity',
            id: recordId,
            label: opportunity ? labelOf(opportunity, recordId) : recordId,
          },
          detail: {
            from: typeof transition.from === 'string' ? transition.from : null,
            to: typeof transition.to === 'string' ? transition.to : null,
            transition:
              typeof transition.transition === 'string'
                ? transition.transition
                : null,
          },
        });
      }
      for (const lead of leads) {
        const recordId = String(lead.id);
        const label = labelOf(lead, recordId);
        const received = isoValue(lead.sourceMailReceivedAt);
        if (received) {
          add({
            id: `lead:${recordId}:received`,
            kind: 'lead.received',
            at: received,
            record: { type: 'lead', id: recordId, label },
            detail: {
              sender:
                typeof lead.sourceMailSender === 'string'
                  ? lead.sourceMailSender
                  : null,
            },
          });
        }
        const converted = isoValue(lead.convertedAt);
        if (converted) {
          add({
            id: `lead:${recordId}:converted`,
            kind: 'lead.converted',
            at: converted,
            record: { type: 'lead', id: recordId, label },
            detail: {
              opportunityId:
                typeof lead.convertedOpportunityId === 'string'
                  ? lead.convertedOpportunityId
                  : null,
            },
          });
        }
        const rejected = isoValue(lead.rejectedAt);
        if (rejected) {
          add({
            id: `lead:${recordId}:rejected`,
            kind: 'lead.rejected',
            at: rejected,
            record: { type: 'lead', id: recordId, label },
            detail: {},
          });
        }
      }
      for (const task of tasks) {
        const recordId = stringValue(task.id);
        const label = labelOf(task, recordId);
        const at = isoValue(task.statusChangedAt);
        if (at) {
          add({
            id: `task:${recordId}:state`,
            kind: 'task.state',
            at,
            record: { type: 'task', id: recordId, label },
            detail: {
              status: typeof task.status === 'string' ? task.status : null,
            },
          });
        }
        const dueAt = isoValue(task.dueAt);
        if (dueAt) {
          add({
            id: `task:${recordId}:due`,
            kind: 'task.due',
            at: dueAt,
            record: { type: 'task', id: recordId, label },
            detail: {
              status: typeof task.status === 'string' ? task.status : null,
            },
          });
        }
      }
      const taskById = new Map(tasks.map((row) => [stringValue(row.id), row]));
      for (const entry of timeEntries) {
        const at = isoValue(entry.startedAt);
        if (!at) continue;
        const taskId = stringValue(entry.taskId);
        const task = taskById.get(taskId);
        add({
          id: `time:${stringValue(entry.id)}`,
          kind: 'time.recorded',
          at,
          record: {
            type: 'timeEntry',
            id: stringValue(entry.id),
            label: task ? labelOf(task, taskId) : taskId,
          },
          detail: {
            taskId,
            durationSeconds:
              typeof entry.durationSeconds === 'number'
                ? entry.durationSeconds
                : null,
          },
        });
      }
      for (const note of notes) {
        const at = isoValue(note.occurredAt);
        if (!at) continue;
        const recordId = String(note.id);
        const kind = typeof note.kind === 'string' ? note.kind : 'note';
        add({
          id: `note:${recordId}`,
          kind: `note.${kind}`,
          at,
          record: {
            type: 'note',
            id: recordId,
            label: labelOf(note, recordId),
          },
          detail: {
            noteKind: kind,
            title: typeof note.title === 'string' ? note.title : null,
            direction:
              typeof note.direction === 'string' ? note.direction : null,
            address: typeof note.address === 'string' ? note.address : null,
          },
        });
      }
      for (const matter of matters) {
        const recordId = String(matter.id);
        const label = labelOf(matter, recordId);
        const openedAt = isoValue(matter.openedAt);
        if (openedAt) {
          add({
            id: `matter:${recordId}:opened`,
            kind: 'matter.opened',
            at: openedAt,
            record: { type: 'matter', id: recordId, label },
            detail: {
              status: typeof matter.status === 'string' ? matter.status : null,
              reference:
                typeof matter.matterNumber === 'string'
                  ? matter.matterNumber
                  : null,
            },
          });
        }
        const closedAt = isoValue(matter.closedAt);
        if (closedAt) {
          add({
            id: `matter:${recordId}:closed`,
            kind: 'matter.closed',
            at: closedAt,
            record: { type: 'matter', id: recordId, label },
            detail: {
              status: typeof matter.status === 'string' ? matter.status : null,
            },
          });
        }
      }
      for (const attachment of attachments) {
        const at = isoValue(attachment.createdAt);
        if (!at) continue;
        const recordId = String(attachment.id);
        add({
          id: `attachment:${recordId}`,
          kind: 'attachment.added',
          at,
          record: {
            type: 'attachment',
            id: recordId,
            label: labelOf(attachment, recordId),
          },
          detail: {
            filename:
              typeof attachment.filename === 'string'
                ? attachment.filename
                : null,
            mimeType:
              typeof attachment.mimeType === 'string'
                ? attachment.mimeType
                : null,
            size:
              typeof attachment.size === 'number'
                ? attachment.size
                : Number(attachment.size ?? 0) || null,
          },
        });
      }
      timeline.sort((left, right) =>
        left.at === right.at
          ? left.id.localeCompare(right.id)
          : right.at.localeCompare(left.at),
      );

      const basePath = app.publicBasePath;
      return c.json({
        data: {
          customer: {
            kind: type,
            id,
            label: customerLabel(company, contact),
            company,
            contact,
            contacts,
          },
          opportunities,
          leads,
          tasks,
          timeEntries,
          notes,
          matters,
          attachments: attachments.map((attachment) => ({
            id: attachment.id,
            filename: attachment.filename,
            ext: attachment.ext,
            mimeType: attachment.mimeType,
            size: attachment.size,
            createdAt: attachment.createdAt,
            updatedAt: attachment.updatedAt,
            companyId: attachment.companyId,
            contactId: attachment.contactId,
            ownerId: attachment.ownerId,
            contentUrl: `${basePath}/api/crmAttachments/${String(attachment.id)}/content`,
          })),
          timeline: timeline.slice(0, 300),
          meta: {
            counts: {
              opportunities: opportunities.length,
              leads: leads.length,
              tasks: tasks.length,
              notes: notes.length,
              matters: matters.length,
              attachments: attachments.length,
              timeline: timeline.length,
            },
          },
        },
      });
    },
  );

  // Customer-owned records. Every write checks the Customer 360 action and
  // keeps the record inside the customer named by the URL.
  interface CustomerIdentity {
    readonly companyId: string | null;
    readonly contactId: string | null;
  }

  /** The company and person a profile URL names, with the company resolved. */
  const customerIdentity = async (
    policies: Record<string, never>,
    type: 'company' | 'contact',
    id: string,
  ): Promise<CustomerIdentity> => {
    const { company, contact } = await readCustomer(policies, type, id);
    return {
      companyId:
        typeof company?.id === 'string'
          ? company.id
          : typeof contact?.companyId === 'string'
            ? contact.companyId
            : null,
      contactId: type === 'contact' ? id : null,
    };
  };

  /**
   * Whether the record belongs to the profile named by the URL. A company
   * profile owns the records of its company; a contact profile shares the
   * company-level records of that contact's company, because it shows them,
   * but not another contact's records.
   */
  const customerRecordVisitor = (
    record: Record<string, unknown>,
    identity: CustomerIdentity,
  ): boolean => {
    const recordCompanyId = stringValue(record.companyId) || null;
    const recordContactId = stringValue(record.contactId) || null;
    if (identity.contactId && recordContactId === identity.contactId) {
      return true;
    }
    if (!identity.companyId || recordCompanyId !== identity.companyId) {
      return false;
    }
    return !identity.contactId || !recordContactId;
  };

  /**
   * A note may reference a contact or a matter only from the same customer;
   * create and update share this check.
   */
  const assertCustomerReferences = async (
    policies: Record<string, never>,
    decision: { effect: string },
    companyId: string | null,
    contactId: string | null,
    matterId: string | null,
  ): Promise<void> => {
    if (contactId) {
      const relatedContact = await connection
        .repository('crmContacts')
        .withPolicy(policies.crmContacts)
        .findOne({ filter: { id: contactId } });
      if (
        !relatedContact ||
        (companyId && stringValue(relatedContact.companyId) !== companyId)
      ) {
        throw denied(decision);
      }
    }
    if (matterId) {
      const matter = await connection
        .repository('crmMatters')
        .withPolicy(policies.crmMatters)
        .findOne({ filter: { id: matterId } });
      if (
        !matter ||
        !(
          (companyId && stringValue(matter.clientCompanyId) === companyId) ||
          (contactId && stringValue(matter.clientContactId) === contactId)
        )
      ) {
        throw denied(decision);
      }
    }
  };

  router.post(
    '/crmCustomers/:type/:id/notes',
    info(
      'crmCreateCustomerNote',
      'Create a note, email, meeting, decision or arrangement for a customer',
      z.object({ id: z.string() }),
    ),
    apiValidator('param', customerParamSchema),
    apiValidator('json', customerNoteValuesSchema),
    async (c) => {
      const { type, id } = c.req.valid('param');
      const input = c.req.valid('json');
      const actorId = signedInId(c);
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.customers',
        'create',
        ['crmCompanies', 'crmContacts', 'crmNotes', 'crmMatters'],
      );
      const { company, contact } = await readCustomer(policies, type, id);
      const companyId = company
        ? String(company.id)
        : typeof contact?.companyId === 'string'
          ? contact.companyId
          : null;
      const contactId = type === 'contact' ? id : input.contactId || null;
      const matterId = input.matterId || null;
      await assertCustomerReferences(
        policies,
        decision,
        companyId,
        contactId,
        matterId,
      );
      const noteId = randomUUID();
      await connection
        .repository('crmNotes')
        .withPolicy(policies.crmNotes)
        .createOne({
          values: {
            id: noteId,
            companyId,
            contactId,
            matterId,
            kind: input.kind,
            title: input.title,
            body: input.body ?? null,
            direction: input.direction ?? null,
            address: input.address ?? null,
            occurredAt: new Date(input.occurredAt),
            ownerId: actorId,
            createdAt: new Date(),
          },
          select: (select) => select.fields('id'),
        });
      return c.json({ data: { id: noteId } });
    },
  );

  router.patch(
    '/crmCustomers/:type/:id/notes/:noteId',
    info(
      'crmUpdateCustomerNote',
      'Update a customer note',
      z.object({ id: z.string() }),
    ),
    apiValidator(
      'param',
      customerParamSchema.extend({ noteId: z.string().min(1).max(64) }),
    ),
    apiValidator('json', customerNotePatchSchema),
    async (c) => {
      const { type, id, noteId } = c.req.valid('param');
      const input = c.req.valid('json');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.customers',
        'edit',
        ['crmCompanies', 'crmContacts', 'crmMatters', 'crmNotes'],
      );
      const repository = connection
        .repository('crmNotes')
        .withPolicy(policies.crmNotes);
      const existing = await repository.findOne({ filter: { id: noteId } });
      if (!existing) throw denied(decision);
      const identity = await customerIdentity(policies, type, id);
      if (!customerRecordVisitor(existing, identity)) throw denied(decision);
      const contactId =
        input.contactId !== undefined
          ? input.contactId || null
          : stringValue(existing.contactId) || null;
      const matterId =
        input.matterId !== undefined
          ? input.matterId || null
          : stringValue(existing.matterId) || null;
      await assertCustomerReferences(
        policies,
        decision,
        identity.companyId,
        contactId ?? identity.contactId,
        matterId,
      );
      assertCustomerNoteEmail(
        input.kind ?? stringValue(existing.kind, 'note'),
        input.address !== undefined
          ? input.address || null
          : stringValue(existing.address) || null,
      );
      await repository.updateOne({
        filter: { id: noteId },
        values: {
          ...input,
          ...(input.contactId !== undefined ? { contactId } : {}),
          ...(input.matterId !== undefined ? { matterId } : {}),
          ...(input.address !== undefined
            ? { address: input.address || null }
            : {}),
          ...(input.direction !== undefined
            ? { direction: input.direction || null }
            : {}),
          ...(input.occurredAt
            ? { occurredAt: new Date(input.occurredAt) }
            : {}),
        },
      });
      return c.json({ data: { id: noteId } });
    },
  );

  router.delete(
    '/crmCustomers/:type/:id/notes/:noteId',
    info(
      'crmDeleteCustomerNote',
      'Delete a customer note',
      z.object({ id: z.string() }),
    ),
    apiValidator(
      'param',
      customerParamSchema.extend({ noteId: z.string().min(1).max(64) }),
    ),
    async (c) => {
      const { type, id, noteId } = c.req.valid('param');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.customers',
        'delete',
        ['crmCompanies', 'crmContacts', 'crmNotes'],
      );
      const repository = connection
        .repository('crmNotes')
        .withPolicy(policies.crmNotes);
      const existing = await repository.findOne({ filter: { id: noteId } });
      if (!existing) throw denied(decision);
      const identity = await customerIdentity(policies, type, id);
      if (!customerRecordVisitor(existing, identity)) throw denied(decision);
      await repository.deleteOne({ filter: { id: noteId } });
      return c.json({ data: { id: noteId } });
    },
  );

  router.post(
    '/crmCustomers/:type/:id/attachments',
    info(
      'crmUploadCustomerAttachment',
      'Upload a file attachment for a customer',
      z.object({ id: z.string(), filename: z.string() }),
    ),
    apiValidator('param', customerParamSchema),
    bodyLimit({
      maxSize: 20 * 1024 * 1024,
      onError: (c) =>
        apiErrorHandler(
          new ApiError({
            status: 'INVALID_ARGUMENT',
            reason: 'BODY_TOO_LARGE',
            domain: 'crm',
            message: 'The attachment is too large.',
          }),
          c,
        ),
    }),
    async (c) => {
      const { type, id } = c.req.valid('param');
      const actorId = signedInId(c);
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.customers',
        'create',
        ['crmCompanies', 'crmContacts', 'crmAttachments'],
      );
      const { company, contact } = await readCustomer(policies, type, id);
      const companyId = company
        ? String(company.id)
        : typeof contact?.companyId === 'string'
          ? contact.companyId
          : null;
      const contactId = type === 'contact' ? id : null;
      let body: Record<string, unknown>;
      try {
        body = await c.req.parseBody();
      } catch {
        throw new ApiError({
          status: 'INVALID_ARGUMENT',
          reason: 'INVALID_MULTIPART',
          domain: 'crm',
          message: 'Send one file as multipart form data, as `file`.',
        });
      }
      const file = body.file;
      if (!(file instanceof File)) {
        throw new ApiError({
          status: 'INVALID_ARGUMENT',
          reason: 'INVALID_FILE',
          domain: 'crm',
          message: 'Send one file as multipart form data, as `file`.',
        });
      }
      const repository = app.container
        .resolve(serverFileRepositoryManagerToken)
        .repository('crmAttachments', {
          disk: 'local',
          accessPath: '/uploads/crm-attachments',
          policy: {
            read: { scope: true, fields: [...attachmentFileFields] },
            create: {
              scope: true,
              fields: [
                ...attachmentFileFields,
                'companyId',
                'contactId',
                'ownerId',
              ],
              defaults: {
                ownerId: actorId,
                ...(companyId ? { companyId } : {}),
                ...(contactId ? { contactId } : {}),
              },
            },
            update: false,
            delete: false,
          },
        });
      const { record } = await repository.uploadOne({ file });
      return c.json({
        data: {
          id: record.id,
          filename: record.filename,
          ext: record.ext,
          mimeType: record.mimeType,
          size: Number(record.size),
          createdAt: record.createdAt,
          contentUrl: `${app.publicBasePath}/api/crmAttachments/${String(record.id)}/content`,
        },
      });
    },
  );

  router.delete(
    '/crmCustomers/:type/:id/attachments/:attachmentId',
    info(
      'crmDeleteCustomerAttachment',
      'Delete a customer attachment',
      z.object({ id: z.string() }),
    ),
    apiValidator('param', customerAttachmentParamSchema),
    async (c) => {
      const { type, id, attachmentId } = c.req.valid('param');
      const { decision, policies } = await requirePolicies(
        c.get('authz'),
        'crm.customers',
        'delete',
        ['crmAttachments', 'crmCompanies', 'crmContacts'],
      );
      const repository = connection
        .repository('crmAttachments')
        .withPolicy(
          allowServerInternalReadFields(policies.crmAttachments, [
            'disk',
            'key',
          ]) as never,
        );
      const existing = await repository.findOne({
        filter: { id: attachmentId },
      });
      if (!existing) throw denied(decision);
      const identity = await customerIdentity(policies, type, id);
      if (!customerRecordVisitor(existing, identity)) throw denied(decision);
      await repository.deleteOne({ filter: { id: attachmentId } });
      try {
        const disk = app.container
          .resolve(driveManagerToken)
          .use(stringValue(existing.disk));
        await disk.delete(stringValue(existing.key));
      } catch {
        // The metadata is gone; a leftover object is reported by the storage
        // page's usage figures rather than failing the user's delete.
      }
      return c.json({ data: { id: attachmentId } });
    },
  );

  router.get(
    '/crmAttachments/:id/content',
    info(
      'crmCustomerAttachmentContent',
      'Download a customer attachment',
      z.unknown(),
      'Attachment bytes are served only to the signed-in customer UI; agents do not receive files.',
    ),
    apiValidator('param', z.object({ id: z.string().uuid() })),
    async (c) => {
      const id = c.req.valid('param').id;
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.customers',
        'view',
        ['crmAttachments', 'crmCompanies', 'crmContacts'],
      );
      const record = await connection
        .repository('crmAttachments')
        .withPolicy(
          allowServerInternalReadFields(policies.crmAttachments, [
            'disk',
            'key',
          ]) as never,
        )
        .findOne({ filter: { id } });
      if (!record) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'CRM_ATTACHMENT_NOT_FOUND',
          domain: 'crm',
          message: 'Attachment not found.',
        });
      }
      const companyId =
        typeof record.companyId === 'string' ? record.companyId : null;
      const contactId =
        typeof record.contactId === 'string' ? record.contactId : null;
      const [company, contact] = await Promise.all([
        companyId
          ? connection
              .repository('crmCompanies')
              .withPolicy(policies.crmCompanies)
              .findOne({ filter: { id: companyId } })
          : Promise.resolve(undefined),
        contactId
          ? connection
              .repository('crmContacts')
              .withPolicy(policies.crmContacts)
              .findOne({ filter: { id: contactId } })
          : Promise.resolve(undefined),
      ]);
      if (!company && !contact) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'CRM_ATTACHMENT_NOT_FOUND',
          domain: 'crm',
          message: 'Attachment not found.',
        });
      }
      const disk = app.container
        .resolve(driveManagerToken)
        .use(stringValue(record.disk));
      if (!(await disk.exists(stringValue(record.key)))) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'CRM_ATTACHMENT_NOT_FOUND',
          domain: 'crm',
          message: 'Attachment not found.',
        });
      }
      c.header(
        'Content-Type',
        stringValue(record.mimeType, 'application/octet-stream'),
      );
      c.header('Content-Length', stringValue(record.size, '0'));
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('Content-Security-Policy', "sandbox; default-src 'none'");
      c.header(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(stringValue(record.filename, 'attachment'))}`,
      );
      return c.body(
        Readable.toWeb(
          await disk.getStream(stringValue(record.key)),
        ) as unknown as ReadableStream,
      );
    },
  );

  // authorizeRepository only intercepts repository endpoints, never the
  // custom create/lifecycle routes registered above.
  router.use(
    '/crmCompanies/*',
    bodyLimit({ maxSize: 32 * 1024 }),
    authorization.database.authorizeRepository({
      repository: 'crmCompanies',
      resource: companyResource.reference(),
      actions: {
        findMany: 'view',
        findOne: 'view',
        count: 'view',
        updateOne: 'edit',
        deleteOne: 'delete',
      },
    }),
  );
  router.use(
    '/crmContacts/*',
    bodyLimit({ maxSize: 32 * 1024 }),
    authorization.database.authorizeRepository({
      repository: 'crmContacts',
      resource: contactResource.reference(),
      actions: {
        findMany: 'view',
        findOne: 'view',
        count: 'view',
        updateOne: 'edit',
        deleteOne: 'delete',
      },
    }),
  );
  router.use(
    '/crmOpportunities/*',
    bodyLimit({ maxSize: 32 * 1024 }),
    authorization.database.authorizeRepository({
      repository: 'crmOpportunities',
      resource: opportunityResource.reference(),
      actions: {
        findMany: 'view',
        findOne: 'view',
        count: 'view',
        updateOne: 'edit',
        deleteOne: 'delete',
      },
    }),
  );
  router.use(
    '/crmLeads/*',
    bodyLimit({ maxSize: 32 * 1024 }),
    authorization.database.authorizeRepository({
      repository: 'crmLeads',
      resource: leadResource.reference(),
      actions: {
        findMany: 'view',
        findOne: 'view',
        count: 'view',
      },
    }),
  );
  router.use(
    '/crmTasks/*',
    bodyLimit({ maxSize: 32 * 1024 }),
    authorization.database.authorizeRepository({
      repository: 'crmTasks',
      resource: taskResource.reference(),
      actions: {
        findMany: 'view',
        findOne: 'view',
        count: 'view',
        updateOne: 'edit',
        deleteOne: 'delete',
      },
    }),
  );
  router.use(
    '/crmClientRelationships/*',
    bodyLimit({ maxSize: 32 * 1024 }),
    authorization.database.authorizeRepository({
      repository: 'crmClientRelationships',
      resource: clientRelationshipResource.reference(),
      actions: {
        findMany: 'view',
        findOne: 'view',
        count: 'view',
        updateOne: 'edit',
        deleteOne: 'delete',
      },
    }),
  );
  router.use(
    '/crmMatters/*',
    bodyLimit({ maxSize: 32 * 1024 }),
    authorization.database.authorizeRepository({
      repository: 'crmMatters',
      resource: matterResource.reference(),
      actions: {
        findMany: 'view',
        findOne: 'view',
        count: 'view',
        updateOne: 'edit',
        deleteOne: 'delete',
      },
    }),
  );
  router.route('/', await repositoryRoutes.createRouter(app));

  router.onError((error, c) => apiErrorHandler(toApiError(error), c));

  return new Hono().route('/', router);
});
