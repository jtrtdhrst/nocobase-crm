import { createHash, randomUUID } from 'node:crypto';

import {
  isUniqueConstraintViolation,
  RepositoryError,
  type DatabaseConnection,
  type FilterAst,
} from '@nocobase/db';
import type { FireResult, LifecycleRuntime } from '@nocobase/lifecycle';
import { createServiceToken } from '@nocobase/service-provider';

/**
 * The shared CRM intake domain layer.
 *
 * Every channel (the signed-in CRM UI, Mail, the signed external intake route)
 * comes through these operations instead of writing its own lead or
 * opportunity records. The service never reads a request context and never
 * authenticates anyone: the caller passes an explicit execution context whose
 * database policies it has already resolved. A trusted system source gets a
 * narrow, fixed policy set below; it is never anonymous CRUD.
 */

export const crmIntakeToken =
  createServiceToken<CrmIntakeService>('app/crm-intake');

export interface CrmPolicySet {
  readonly crmLeads?: unknown;
  readonly crmCompanies?: unknown;
  readonly crmContacts?: unknown;
  readonly crmOpportunities?: unknown;
  readonly crmClientRelationships?: unknown;
  readonly crmNotes?: unknown;
}

interface CrmContextBase {
  readonly policies: CrmPolicySet;
  /** The failure a route wants for an invisible record, so no HTTP type enters the service. */
  deny(): Error;
}

export interface CrmUserContext extends CrmContextBase {
  readonly kind: 'user';
  readonly actorId: string;
}

export interface CrmSystemContext extends CrmContextBase {
  readonly kind: 'system';
  /** The verified source, such as `website`. It scopes intake receipts. */
  readonly source: string;
  /** The configured CRM user who owns records without a signed-in user. Never SYSTEM_ACTOR. */
  readonly ownerId: string;
}

export type CrmOperationContext = CrmUserContext | CrmSystemContext;

/**
 * The policies of a trusted system source: read what matching needs, create
 * one lead and its client relationship, and nothing else. No update, no
 * delete, no generic collection exposure.
 */
export const SYSTEM_INTAKE_POLICIES: CrmPolicySet = {
  crmLeads: {
    read: { scope: true, fields: ['id'] },
    create: {
      scope: true,
      fields: [
        'id',
        'title',
        'companyId',
        'contactId',
        'labels',
        'ownerId',
        'prospectStatus',
        'intakeSource',
        'intakeSummary',
        'requestedOutcome',
      ],
    },
    update: false,
    delete: false,
  },
  crmCompanies: {
    read: { scope: true, fields: ['id', 'name'] },
    create: false,
    update: false,
    delete: false,
  },
  crmContacts: {
    read: {
      scope: true,
      fields: ['id', 'companyId', 'firstName', 'lastName', 'email', 'phone'],
    },
    create: {
      scope: true,
      fields: [
        'id',
        'ownerId',
        'companyId',
        'firstName',
        'lastName',
        'email',
        'phone',
        'title',
      ],
    },
    update: false,
    delete: false,
  },
  crmClientRelationships: {
    read: {
      scope: true,
      fields: [
        'id',
        'leadId',
        'opportunityId',
        'contactId',
        'companyId',
        'partyRole',
      ],
    },
    create: {
      scope: true,
      fields: [
        'id',
        'ownerId',
        'leadId',
        'opportunityId',
        'contactId',
        'companyId',
        'partyRole',
      ],
    },
    update: false,
    delete: false,
  },
};

export type CrmDomainErrorReason =
  | 'CRM_LEAD_CONTACT_COMPANY_MISMATCH'
  | 'CRM_LEAD_ALREADY_CONVERTED'
  | 'CRM_LEAD_ALREADY_REJECTED'
  | 'CRM_LEAD_NOT_QUALIFIED'
  | 'CRM_LEAD_CLIENT_REQUIRED';

/** A business refusal the route renders; the service decides no HTTP status. */
export class CrmDomainError extends Error {
  constructor(
    readonly reason: CrmDomainErrorReason,
    message: string,
  ) {
    super(message);
    this.name = 'CrmDomainError';
  }
}

export interface MailLeadSource {
  readonly accountId: string;
  readonly messageId: string;
  readonly sender: string;
  readonly receivedAt?: Date;
}

export interface CreateLeadInput {
  readonly title: string;
  readonly companyId?: string;
  readonly contactId?: string;
  readonly labels: readonly string[];
  readonly intakeSource?: string;
  readonly intakeSummary?: string;
  readonly requestedOutcome?: string;
  readonly prospectStatus?: string;
  readonly mailSource?: MailLeadSource;
}

export interface LegalIntakeInput {
  readonly name: string;
  readonly email: string;
  readonly phone?: string;
  readonly companyName?: string;
  readonly subject: string;
  readonly message: string;
  readonly requestedOutcome?: string;
}

export interface LegalIntakeResult {
  readonly leadId: string;
  readonly contactId: string;
  readonly companyId: string | null;
}

export interface CreateOpportunityInput {
  readonly companyId?: string;
  readonly contactId?: string;
  readonly title: string;
  readonly amountCents?: number;
  readonly expectedCloseDate?: string;
  readonly currency?: string;
}

export interface CrmIntakeService {
  createLead(
    tx: DatabaseConnection,
    context: CrmOperationContext,
    input: CreateLeadInput,
  ): Promise<{ id: string }>;
  createLegalIntake(
    tx: DatabaseConnection,
    context: CrmSystemContext,
    input: LegalIntakeInput,
  ): Promise<LegalIntakeResult>;
  convertLeadToOpportunity(
    tx: DatabaseConnection,
    context: CrmUserContext,
    leadId: string,
  ): Promise<{ leadId: string; opportunityId: string }>;
  createOpportunity(
    tx: DatabaseConnection,
    context: CrmUserContext,
    input: CreateOpportunityInput,
  ): Promise<FireResult>;
}

interface ClientRelationshipInput {
  readonly leadId?: string | null;
  readonly opportunityId?: string | null;
  readonly contactId?: string | null;
  readonly companyId?: string | null;
  readonly partyRole: string;
}

export interface CrmIntakeServiceOptions {
  readonly runtime: LifecycleRuntime;
}

/** A stored scalar as a string, refusing a value that is not an identifier. */
export function databaseString(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  throw new Error(`Expected ${field} to contain a string identifier.`);
}

/**
 * Keeps a policy's own field and row restrictions while allowing fields the
 * server derives (ids, owners, lifecycle columns) instead of the caller.
 */
export function allowServerGeneratedCreateFields(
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

function requirePolicy(policy: unknown, table: string): unknown {
  if (!policy) {
    throw new Error(`The CRM operation is missing its ${table} policy.`);
  }
  return policy;
}

function ownerOf(context: CrmOperationContext): string {
  return context.kind === 'user' ? context.actorId : context.ownerId;
}

/**
 * One row per subject + party + role. The scan stays inside the caller's
 * transaction and policy scope, so a repeated registration returns the
 * existing row instead of duplicating it.
 */
export async function createClientRelationship(
  tx: DatabaseConnection,
  policy: unknown,
  actorId: string,
  relationship: ClientRelationshipInput,
): Promise<string> {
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
}

function splitPersonName(name: string): {
  firstName: string;
  lastName: string;
} {
  const [first = '', ...rest] = name.trim().split(/\s+/u);
  return { firstName: first, lastName: rest.join(' ') };
}

export function createCrmIntakeService(
  options: CrmIntakeServiceOptions,
): CrmIntakeService {
  const { runtime } = options;

  const createLead = async (
    tx: DatabaseConnection,
    context: CrmOperationContext,
    input: CreateLeadInput,
  ): Promise<{ id: string }> => {
    const leadPolicy = requirePolicy(context.policies.crmLeads, 'crmLeads');
    const ownerId = ownerOf(context);
    let companyId = input.companyId;
    if (input.contactId) {
      const contact = await tx
        .repository('crmContacts')
        .withPolicy(
          requirePolicy(context.policies.crmContacts, 'crmContacts') as never,
        )
        .findOne({ filter: { id: input.contactId } });
      if (!contact) throw context.deny();
      const contactCompanyId =
        (contact.companyId as string | null | undefined) ?? null;
      if (companyId && contactCompanyId && contactCompanyId !== companyId) {
        throw new CrmDomainError(
          'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
          'The contact must belong to the selected company.',
        );
      }
      companyId ??= contactCompanyId ?? undefined;
    }
    if (companyId) {
      const company = await tx
        .repository('crmCompanies')
        .withPolicy(
          requirePolicy(context.policies.crmCompanies, 'crmCompanies') as never,
        )
        .findOne({ filter: { id: companyId } });
      if (!company) throw context.deny();
    }
    const uniqueLabels = [...new Set(input.labels)];
    const mailSource = input.mailSource;
    const record = await tx
      .repository('crmLeads')
      .withPolicy(
        allowServerGeneratedCreateFields(leadPolicy, [
          'id',
          'ownerId',
          'prospectStatus',
          ...(mailSource
            ? [
                'sourceMailAccountId',
                'sourceMailMessageId',
                'sourceMailSender',
                'sourceMailReceivedAt',
              ]
            : []),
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
          prospectStatus: input.prospectStatus ?? 'new',
          ownerId,
          ...(mailSource
            ? {
                sourceMailAccountId: mailSource.accountId,
                sourceMailMessageId: mailSource.messageId,
                sourceMailSender: mailSource.sender,
                ...(mailSource.receivedAt
                  ? { sourceMailReceivedAt: mailSource.receivedAt }
                  : {}),
              }
            : {}),
        },
        select: (select) => select.fields('id'),
      });
    const leadId = databaseString(record.record.id, 'crmLeads.id');
    if (companyId || input.contactId) {
      await createClientRelationship(
        tx,
        requirePolicy(
          context.policies.crmClientRelationships,
          'crmClientRelationships',
        ),
        ownerId,
        {
          leadId,
          companyId: companyId ?? null,
          contactId: input.contactId ?? null,
          partyRole: 'client',
        },
      );
    }
    return { id: leadId };
  };

  const createLegalIntake = async (
    tx: DatabaseConnection,
    context: CrmSystemContext,
    input: LegalIntakeInput,
  ): Promise<LegalIntakeResult> => {
    const email = input.email.trim().toLowerCase();
    const contactPolicy = requirePolicy(
      context.policies.crmContacts,
      'crmContacts',
    );
    // Deduplication rule: one contact per normalized e-mail address. A
    // repeated inquiry from the same person attaches to that contact instead
    // of creating a second one.
    const contact = await tx
      .repository('crmContacts')
      .withPolicy(contactPolicy as never)
      .findOne({ filter: { email } });
    let companyId = (contact?.companyId as string | null | undefined) ?? null;
    if (!companyId && input.companyName) {
      // An organization is linked only when it already exists. Free text from
      // a public form never creates a company record.
      const company = await tx
        .repository('crmCompanies')
        .withPolicy(
          requirePolicy(context.policies.crmCompanies, 'crmCompanies') as never,
        )
        .findOne({ filter: { name: input.companyName } });
      companyId = company
        ? databaseString(company.id, 'crmCompanies.id')
        : null;
    }
    let contactId: string;
    if (contact) {
      contactId = databaseString(contact.id, 'crmContacts.id');
    } else {
      const { firstName, lastName } = splitPersonName(input.name);
      const created = await tx
        .repository('crmContacts')
        .withPolicy(
          allowServerGeneratedCreateFields(contactPolicy, [
            'id',
            'ownerId',
          ]) as never,
        )
        .createOne({
          values: {
            id: randomUUID(),
            ownerId: context.ownerId,
            ...(companyId ? { companyId } : {}),
            firstName,
            lastName,
            email,
            ...(input.phone ? { phone: input.phone } : {}),
          },
          select: (select) => select.fields('id'),
        });
      contactId = databaseString(created.record.id, 'crmContacts.id');
    }
    const summary = input.message.trim().slice(0, 1000);
    const lead = await createLead(tx, context, {
      title: input.subject,
      ...(companyId ? { companyId } : {}),
      contactId,
      labels: ['WEBSITE'],
      intakeSource: 'website',
      intakeSummary: summary,
      ...(input.requestedOutcome
        ? { requestedOutcome: input.requestedOutcome }
        : {}),
    });
    return { leadId: lead.id, contactId, companyId };
  };

  const convertLeadToOpportunity = async (
    tx: DatabaseConnection,
    context: CrmUserContext,
    leadId: string,
  ): Promise<{ leadId: string; opportunityId: string }> => {
    const actorId = context.actorId;
    const lead = await tx
      .repository('crmLeads')
      .withPolicy(requirePolicy(context.policies.crmLeads, 'crmLeads') as never)
      .findOne({ filter: { id: leadId } });
    if (!lead) throw context.deny();
    if (lead.convertedOpportunityId) {
      throw new CrmDomainError(
        'CRM_LEAD_ALREADY_CONVERTED',
        'This lead has already been converted.',
      );
    }
    if (lead.rejectedAt) {
      throw new CrmDomainError(
        'CRM_LEAD_ALREADY_REJECTED',
        'This lead has been rejected.',
      );
    }
    if (lead.prospectStatus !== 'qualified') {
      throw new CrmDomainError(
        'CRM_LEAD_NOT_QUALIFIED',
        'Qualify the lead before converting it.',
      );
    }
    const contactId = lead.contactId as string | null;
    let companyId = lead.companyId as string | null;
    if (contactId) {
      const contact = await tx
        .repository('crmContacts')
        .withPolicy(
          requirePolicy(context.policies.crmContacts, 'crmContacts') as never,
        )
        .findOne({ filter: { id: contactId } });
      if (!contact) throw context.deny();
      const contactCompanyId =
        (contact.companyId as string | null | undefined) ?? null;
      if (companyId && contactCompanyId !== companyId) {
        throw new CrmDomainError(
          'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
          'The contact must belong to the lead organization.',
        );
      }
      companyId ??= contactCompanyId;
    }
    if (!companyId && !contactId) {
      throw new CrmDomainError(
        'CRM_LEAD_CLIENT_REQUIRED',
        'Select a contact person or an organization before converting this lead.',
      );
    }
    if (companyId) {
      const company = await tx
        .repository('crmCompanies')
        .withPolicy(
          requirePolicy(context.policies.crmCompanies, 'crmCompanies') as never,
        )
        .findOne({ filter: { id: companyId } });
      if (!company) throw context.deny();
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
        .withPolicy(
          requirePolicy(context.policies.crmLeads, 'crmLeads') as never,
        )
        .updateOne({
          filter: undecidedLeadFilter(leadId),
          values: {
            convertedOpportunityId: opportunityId,
            convertedAt: new Date(),
            prospectStatus: 'converted',
          },
        });
    } catch (error) {
      // A concurrent decision won the conditional update; the error below
      // reports which one from a fresh read.
      if (!(
        error instanceof RepositoryError && error.code === 'RECORD_NOT_FOUND'
      )) {
        throw error;
      }
    }
    const convertedLead = await tx
      .repository('crmLeads')
      .withPolicy(requirePolicy(context.policies.crmLeads, 'crmLeads') as never)
      .findOne({ filter: { id: leadId } });
    if (
      !convertedLead ||
      convertedLead.rejectedAt ||
      convertedLead.convertedOpportunityId !== opportunityId
    ) {
      if (convertedLead?.rejectedAt) {
        throw new CrmDomainError(
          'CRM_LEAD_ALREADY_REJECTED',
          'This lead has been rejected.',
        );
      }
      throw new CrmDomainError(
        'CRM_LEAD_ALREADY_CONVERTED',
        'This lead has already been converted.',
      );
    }
    await createClientRelationship(
      tx,
      requirePolicy(
        context.policies.crmClientRelationships,
        'crmClientRelationships',
      ),
      actorId,
      {
        opportunityId,
        companyId,
        contactId,
        partyRole: 'client',
      },
    );
    return { leadId, opportunityId };
  };

  const createOpportunity = async (
    tx: DatabaseConnection,
    context: CrmUserContext,
    input: CreateOpportunityInput,
  ): Promise<FireResult> => {
    const actor = { id: context.actorId };
    let companyId = input.companyId;
    if (companyId) {
      const company = await tx
        .repository('crmCompanies')
        .withPolicy(
          requirePolicy(context.policies.crmCompanies, 'crmCompanies') as never,
        )
        .findOne({ filter: { id: companyId } });
      if (!company) throw context.deny();
    }
    if (input.contactId) {
      const contact = await tx
        .repository('crmContacts')
        .withPolicy(
          requirePolicy(context.policies.crmContacts, 'crmContacts') as never,
        )
        .findOne({ filter: { id: input.contactId } });
      if (!contact) throw context.deny();
      const contactCompanyId =
        (contact.companyId as string | null | undefined) ?? null;
      if (companyId && contactCompanyId && contactCompanyId !== companyId) {
        throw context.deny();
      }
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
      requirePolicy(
        context.policies.crmClientRelationships,
        'crmClientRelationships',
      ),
      actor.id,
      {
        opportunityId: String(created.record.id),
        companyId: companyId ?? null,
        contactId: input.contactId ?? null,
        partyRole: 'client',
      },
    );
    return created;
  };

  return {
    createLead,
    createLegalIntake,
    convertLeadToOpportunity,
    createOpportunity,
  };
}

/**
 * Matches a lead still waiting for a human decision. A Filter AST keeps the
 * empty checks on datetime fields explicit.
 */
export function undecidedLeadFilter(leadId: string): FilterAst {
  return {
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
  };
}

export interface ExternalIntakeReceiptOptions<T> {
  readonly connection: DatabaseConnection;
  readonly source: string;
  readonly eventId: string;
  readonly payloadHash: string;
  readonly receiptRetentionMs: number;
  readonly execute: (tx: DatabaseConnection) => Promise<T>;
}

export interface ExternalIntakeReceiptResult<T> {
  readonly data: T;
  readonly replayed: boolean;
}

export interface IntakeReceiptConflict {
  readonly reason: 'CRM_INTAKE_EVENT_CONFLICT' | 'CRM_INTAKE_EVENT_IN_PROGRESS';
  readonly message: string;
}

/**
 * Durable idempotency for the signed external route: the receipt and the
 * business writes commit or roll back together, so a retry of the same event
 * replays the first result while the same event with another payload is a
 * conflict. It never depends on process memory.
 */
export async function runExternalIntakeReceipt<T>(
  options: ExternalIntakeReceiptOptions<T>,
  conflict: (value: IntakeReceiptConflict) => Error,
): Promise<ExternalIntakeReceiptResult<T>> {
  const id = createHash('sha256')
    .update(`${options.source}\n${options.eventId}`)
    .digest('hex');
  try {
    const data = await options.connection.transaction(async (tx) => {
      const now = new Date();
      await tx.repository('crmIntakeReceipts').createOne({
        values: {
          id,
          source: options.source,
          eventId: options.eventId,
          payloadHash: options.payloadHash,
          status: 'processing',
          createdAt: now,
          updatedAt: now,
          expiresAt: new Date(now.getTime() + options.receiptRetentionMs),
        },
        select: (select) => select.fields('id'),
      });
      const result = await options.execute(tx);
      await tx.repository('crmIntakeReceipts').updateOne({
        filter: { id },
        values: {
          status: 'succeeded',
          result: result as never,
          updatedAt: new Date(),
        },
      });
      return result;
    });
    return { data, replayed: false };
  } catch (error) {
    if (!isUniqueConstraintViolation(error)) throw error;
    const existing = await options.connection
      .repository('crmIntakeReceipts')
      .findOne({
        filter: { source: options.source, eventId: options.eventId },
      });
    if (!existing) throw error;
    if (existing.payloadHash !== options.payloadHash) {
      throw conflict({
        reason: 'CRM_INTAKE_EVENT_CONFLICT',
        message:
          'This event id was already used with a different request payload.',
      });
    }
    if (existing.status === 'succeeded' && existing.result != null) {
      return { data: existing.result as T, replayed: true };
    }
    throw conflict({
      reason: 'CRM_INTAKE_EVENT_IN_PROGRESS',
      message: 'This event is still being processed. Retry the same request.',
    });
  }
}

/** Bounded cleanup of expired intake receipts; called from the existing sweep. */
export async function pruneIntakeReceipts(
  connection: DatabaseConnection,
  limit = 500,
): Promise<number> {
  return connection.transaction(async (tx) => {
    const rows = await tx.repository('crmIntakeReceipts').findMany({
      filter: (filter) => filter.date('expiresAt').notAfter(new Date()),
      limit,
      select: (select) => select.fields('id'),
    });
    if (!rows.length) return 0;
    for (const row of rows) {
      await tx.repository('crmIntakeReceipts').deleteOne({
        filter: { id: databaseString(row.id, 'crmIntakeReceipts.id') },
      });
    }
    return rows.length;
  });
}
