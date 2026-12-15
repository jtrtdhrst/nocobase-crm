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
  type DatabaseConnection,
  type DatabaseManager,
} from '@nocobase/db';
import {
  LifecycleError,
  lifecycleErrorFields,
  type LifecycleRuntime,
} from '@nocobase/lifecycle';
import type { AuthorizationContext } from '@nocobase/app-plugin-authorization/server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  clientRelationshipResource,
  companyResource,
  contactResource,
  leadResource,
  opportunityResource,
  taskResource,
} from '../crm-resources.js';
import { crmLifecycleRuntimeToken } from '../providers/crm.js';

const companyFields = [
  'id',
  'name',
  'industry',
  'website',
  'phone',
  'email',
  'address',
  'ownerId',
  'nip',
  'regon',
  'krs',
  'legalForm',
];
const companyWriteFields = [
  'name',
  'industry',
  'website',
  'phone',
  'email',
  'address',
  'nip',
  'regon',
  'krs',
  'legalForm',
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
  'description',
  'dueAt',
  'status',
  'statusChangedAt',
  'ownerId',
  'companyId',
  'opportunityId',
  'contactId',
  'leadId',
];
const taskEditFields = ['subject', 'description', 'dueAt', 'status'];
const leadFields = [
  'id',
  'title',
  'companyId',
  'contactId',
  'labels',
  'ownerId',
  'convertedOpportunityId',
  'convertedAt',
  'intakeSource',
  'intakeSummary',
  'requestedOutcome',
  'prospectStatus',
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
  'status',
  'companyId',
  'opportunityId',
  'leadId',
];
const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().regex(/^\d{13}\.[0-9a-f-]{36}$/i),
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

// Polish identifiers are stored as digits only; spaces and dashes in a
// formatted value are presentation, not identity.
const polishDigits = (pattern: RegExp) =>
  z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(pattern));
const companyCreateSchema = z.strictObject({
  name: z.string().min(1).max(255),
  industry: z.string().max(128).optional(),
  website: z.string().max(255).optional(),
  phone: z.string().max(64).optional(),
  email: z.string().email().max(255).optional(),
  address: z.string().max(500).optional(),
  nip: polishDigits(/^\d{10}$/).optional(),
  regon: polishDigits(/^\d{9}$|^\d{14}$/).optional(),
  krs: polishDigits(/^\d{10}$/).optional(),
  legalForm: z.string().trim().min(1).max(128).optional(),
});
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
  description: z.string().max(5000).optional(),
  dueAt: z.string().datetime().optional(),
  companyId: z.string().min(1).max(64).optional(),
  opportunityId: z.string().min(1).max(64).optional(),
  contactId: z.string().min(1).max(64).optional(),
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

function allowServerGeneratedUpdateFields(
  policy: unknown,
  fields: readonly string[],
): unknown {
  const updatePolicy = policy as {
    update?: true | { fields?: readonly string[]; scope?: unknown };
  };
  if (!updatePolicy.update) {
    throw new Error('The CRM update policy is missing its field permissions.');
  }
  if (updatePolicy.update === true) return updatePolicy;
  return {
    ...updatePolicy,
    update: {
      ...updatePolicy.update,
      scope: updatePolicy.update.scope ?? true,
      fields: [...new Set([...(updatePolicy.update.fields ?? []), ...fields])],
    },
  };
}

export default defineApiRoutes(async (app: Application) => {
  const database: DatabaseManager = app.container.resolve(databaseManagerToken);
  const connection = database.connection();
  const auth = app.container.resolve(authenticationToken);
  const authorization = app.container.resolve(authorizationToken);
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
          updateOne: {},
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
    ],
  });

  const router = new Hono<AuthEnv & AuthorizationEnv>();
  for (const path of [
    '/crmCompanies/*',
    '/crmContacts/*',
    '/crmOpportunities/*',
    '/crmLeads/*',
    '/crmTasks/*',
    '/crmClientRelationships/*',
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
            await createClientRelationship(tx, policies.crmClientRelationships, actorId, {
              leadId,
              companyId: companyId ?? null,
              contactId: input.contactId ?? null,
              partyRole: 'client',
            });
          }
          return { id: leadId };
        },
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
          if (
            input.prospectStatus &&
            current.convertedOpportunityId
          ) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_LEAD_ALREADY_CONVERTED',
              domain: 'crm',
              message:
                'A converted lead keeps its converted prospect status.',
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
                ]) as never,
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
      const authorize = async () => {
        await authorizeConvert();
        await authorizeOpportunityCreate();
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
          await authorize();
          const { decision: leadDecision, policies: leadPolicies } =
            await authorizeConvert();
          const {
            decision: opportunityDecision,
            policies: opportunityPolicies,
          } = await authorizeOpportunityCreate();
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
          const createdOpportunityId = String(opportunity.record.id);
          // The conditional update is the single-winner gate: a concurrent
          // conversion that loses it throws here, and rolling back this
          // transaction removes the opportunity it just created, so exactly
          // one opportunity survives per lead.
          try {
            await tx
              .repository('crmLeads')
              .withPolicy(leadPolicies.crmLeads)
              .updateOne({
                filter: { id: leadId, convertedOpportunityId: null },
                values: {
                  convertedOpportunityId: createdOpportunityId,
                  convertedAt: new Date(),
                  prospectStatus: 'converted',
                },
              });
          } catch (error) {
            const claimed = await tx
              .repository('crmLeads')
              .withPolicy(leadPolicies.crmLeads)
              .findOne({ filter: { id: leadId } });
            if (
              claimed?.convertedOpportunityId &&
              claimed.convertedOpportunityId !== createdOpportunityId
            ) {
              throw new ApiError({
                status: 'ALREADY_EXISTS',
                reason: 'CRM_LEAD_ALREADY_CONVERTED',
                domain: 'crm',
                message: 'This lead has already been converted.',
              });
            }
            throw error;
          }
          const claimedLead = await tx
            .repository('crmLeads')
            .withPolicy(leadPolicies.crmLeads)
            .findOne({ filter: { id: leadId } });
          if (claimedLead?.convertedOpportunityId !== createdOpportunityId) {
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
              opportunityId: createdOpportunityId,
              companyId,
              contactId,
              partyRole: 'client',
            },
          );
          return { leadId, opportunityId: createdOpportunityId };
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
    '/crmCompanies/create',
    info('crmCreateCompany', 'Create a CRM company'),
    apiValidator('json', companyCreateSchema),
    async (c) => {
      const actor = { id: signedInId(c) };
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.companies',
        'create',
        ['crmCompanies'],
      );
      try {
        const record = await connection
          .repository('crmCompanies')
          .withPolicy(
            allowServerGeneratedCreateFields(policies.crmCompanies, [
              'id',
              'ownerId',
            ]) as never,
          )
          .createOne({
            values: {
              ...c.req.valid('json'),
              id: randomUUID(),
              ownerId: actor.id,
            },
          });
        return c.json({ data: record });
      } catch (error) {
        if (isUniqueConstraintViolation(error)) {
          throw new ApiError({
            status: 'ALREADY_EXISTS',
            reason: 'CRM_COMPANY_IDENTITY_EXISTS',
            domain: 'crm',
            message: 'A company with this NIP or KRS already exists.',
          });
        }
        throw error;
      }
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
            if (
              companyId &&
              contactCompanyId &&
              contactCompanyId !== companyId
            )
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
        ['crmTasks', 'crmCompanies', 'crmContacts', 'crmOpportunities'],
      );
      const record = await database.transaction(async (tx) => {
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
        const result = await runtime.fire(name, id, body.transition, {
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
        });
        const view = await runtime.view(name, id, actor);
        return c.json({
          data: { ...view, replayed: result.replayed === true },
        });
      } catch (error) {
        throw toApiError(error);
      }
    },
  );

  // Generated repository routes are mounted after the custom CRM routes so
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
  router.route('/', await repositoryRoutes.createRouter(app));

  router.onError((error, c) => apiErrorHandler(toApiError(error), c));

  return new Hono().route('/', router);
});
