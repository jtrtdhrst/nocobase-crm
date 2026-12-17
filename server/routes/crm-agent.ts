import {
  authorizationToken,
  type AuthorizationEnv,
} from '@nocobase/app-plugin-authorization';
import { AuthorizationDeniedError } from '@nocobase/authorization/core';
import type { Application } from '@nocobase/app-server/application';
import {
  ApiError,
  apiErrorHandler,
  apiErrorResponses,
  apiValidator,
  cliRoute,
  dataResponse,
  defineApiRoutes,
  describeRoute,
  executeIdempotentMutation,
} from '@nocobase/app-server/router';
import { LifecycleError, lifecycleErrorFields } from '@nocobase/lifecycle';
import {
  authenticationToken,
  type AuthEnv,
} from '@nocobase/app-plugin-authentication';
import { databaseManagerToken, type DatabaseConnection } from '@nocobase/db';
import type { AuthorizationContext } from '@nocobase/app-plugin-authorization/server';
import { Hono } from 'hono';
import { z } from 'zod';

import {
  COMPANY_VAT_LIFECYCLE,
  companyVatMappedFields,
  vatLookupInput,
} from '../lifecycles/company-vat.js';
import {
  aiDataPrivacyGuardServiceToken,
} from '@nocobase/app-plugin-ai-data-privacy-guard/server/tokens';
import { crmLifecycleRuntimeToken } from '../providers/crm.js';
import { isValidPolishNip, normalizeNip } from '../providers/vat-registry.js';

const Key = z.string().min(50).max(50).meta({ 'x-idempotency': true });
const IdempotencyHeader = z.object({ 'idempotency-key': Key });
const companyFields = {
  name: z.string().trim().min(1).max(255),
  industry: z.string().max(128).optional(),
  website: z.string().max(255).optional(),
  phone: z.string().max(64).optional(),
  email: z.string().email().max(255).optional(),
  address: z.string().max(500).optional(),
  nip: z.string().trim().max(32).optional(),
  regon: z.string().max(20).optional(),
  krs: z.string().max(20).optional(),
  legalForm: z.string().trim().max(128).optional(),
  vatStatus: z.string().max(32).optional(),
  workingAddress: z.string().max(500).optional(),
  residenceAddress: z.string().max(500).optional(),
} as const;
const CompanyInput = z
  .strictObject(companyFields)
  .superRefine((input, context) => {
    if (input.nip && !isValidPolishNip(input.nip)) {
      context.addIssue({
        code: 'custom',
        message: 'Enter a valid Polish NIP.',
        path: ['nip'],
      });
    }
  });
const CompanyUpdateValues = z.strictObject({
  name: z.string().trim().min(1).max(255).nullable().optional(),
  industry: z.string().max(128).nullable().optional(),
  website: z.string().max(255).nullable().optional(),
  phone: z.string().max(64).nullable().optional(),
  email: z.string().email().max(255).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  nip: z.string().trim().max(32).nullable().optional(),
  regon: z.string().max(20).nullable().optional(),
  krs: z.string().max(20).nullable().optional(),
  legalForm: z.string().trim().max(128).nullable().optional(),
  vatStatus: z.string().max(32).nullable().optional(),
  workingAddress: z.string().max(500).nullable().optional(),
  residenceAddress: z.string().max(500).nullable().optional(),
}).refine((values) => Object.keys(values).length > 0).superRefine((values, context) => {
  if (typeof values.nip === 'string' && values.nip && !isValidPolishNip(values.nip)) {
    context.addIssue({
      code: 'custom',
      message: 'Enter a valid Polish NIP.',
      path: ['nip'],
    });
  }
});
const ContactCreate = z.strictObject({
  companyId: z.string().min(1).max(64).optional(),
  firstName: z.string().trim().min(1).max(128),
  lastName: z.string().trim().min(1).max(128),
  email: z.string().email().max(255).optional(),
  phone: z.string().max(64).optional(),
  title: z.string().max(128).optional(),
});
const OpportunityCreate = z
  .strictObject({
    companyId: z.string().min(1).max(64).optional(),
    contactId: z.string().min(1).max(64).optional(),
    title: z.string().trim().min(1).max(255),
    amountCents: z.number().int().min(0).optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
  })
  .refine((value) => Boolean(value.companyId || value.contactId), {
    message: 'Select an organization or a contact person.',
  });
const TaskCreate = z.strictObject({
  subject: z.string().trim().min(1).max(255),
  description: z.string().max(5000).optional(),
  dueAt: z.string().datetime().optional(),
  companyId: z.string().min(1).max(64).optional(),
  opportunityId: z.string().min(1).max(64).optional(),
  contactId: z.string().min(1).max(64).optional(),
});
const UpdateInput = z.strictObject({
  values: z
    .record(z.string(), z.unknown())
    .refine(
      (values) => Object.keys(values).length > 0,
      'Provide at least one field to update.',
    ),
});
const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

type Entity = {
  readonly path: string;
  readonly collection: string;
  readonly resource: string;
  readonly title: string;
  readonly createSchema: z.ZodType;
  readonly updateFields: readonly string[];
  readonly createTables: readonly string[];
};
const ENTITIES: readonly Entity[] = [
  {
    path: 'companies',
    collection: 'crmCompanies',
    resource: 'crm.companies',
    title: 'company',
    createSchema: CompanyInput,
    updateFields: [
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
      'vatStatus',
      'workingAddress',
      'residenceAddress',
    ],
    createTables: ['crmCompanies'],
  },
  {
    path: 'contacts',
    collection: 'crmContacts',
    resource: 'crm.contacts',
    title: 'contact',
    createSchema: ContactCreate,
    updateFields: ['firstName', 'lastName', 'email', 'phone', 'title'],
    createTables: ['crmContacts', 'crmCompanies'],
  },
  {
    path: 'opportunities',
    collection: 'crmOpportunities',
    resource: 'crm.opportunities',
    title: 'opportunity',
    createSchema: OpportunityCreate,
    updateFields: ['title', 'amountCents', 'currency'],
    createTables: ['crmOpportunities', 'crmCompanies'],
  },
  {
    path: 'tasks',
    collection: 'crmTasks',
    resource: 'crm.tasks',
    title: 'task',
    createSchema: TaskCreate,
    updateFields: ['subject', 'description', 'dueAt', 'status'],
    createTables: ['crmTasks', 'crmCompanies'],
  },
];

const actionKey = (entity: Entity, action: string) =>
  `${entity.resource}/${action}`;

async function policiesForResource(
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
  if (decision.effect === 'deny' || !policies) {
    throw new AuthorizationDeniedError(decision);
  }
  for (const table of tables) {
    if (!policies[table]) throw new AuthorizationDeniedError(decision);
  }
  return policies as Record<string, unknown>;
}

const policiesFor = (
  authorization: AuthorizationContext,
  entity: Entity,
  action: string,
  tables: readonly string[],
) => policiesForResource(authorization, entity.resource, action, tables);

function allowServerGeneratedCreateFields(
  policy: unknown,
  fields: readonly string[],
): unknown {
  const createPolicy = policy as {
    create?: { fields?: readonly string[] };
  };
  if (!createPolicy.create) {
    throw new Error('The CRM create policy is missing its field permissions.');
  }
  return {
    ...createPolicy,
    // This route returns only the generated id. The create grant does not imply
    // read access to any CRM data or columns.
    read: { scope: true, fields: ['id'] },
    create: {
      ...createPolicy.create,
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

function companyManualFields(
  current: Record<string, unknown>,
  values: Record<string, unknown>,
): string[] {
  const existing = Array.isArray(current.vatLookupManualFields)
    ? current.vatLookupManualFields.filter(
        (field): field is string =>
          typeof field === 'string' &&
          companyVatMappedFields().includes(field),
      )
    : [];
  const fields = new Set(existing);
  for (const field of companyVatMappedFields()) {
    if (
      Object.hasOwn(values, field) &&
      String((current[field] as string) ?? '') !== String((values[field] as string) ?? '')
    ) {
      fields.add(field);
    }
  }
  return [...fields];
}

function toApiError(error: unknown): unknown {
  if (!(error instanceof LifecycleError)) return error;
  const fields = lifecycleErrorFields(error, { inputField: 'input' });
  return fields ? new ApiError({ ...fields, domain: 'crm' }) : error;
}

/**
 * Agent-facing reads pass through the AI Data Privacy Guard before any value
 * reaches a model. The guard narrows the caller's own authorization policy;
 * it never widens it. If the guard is not registered, agent reads fail closed
 * instead of returning raw rows. Human CRUD under `/crm*` is unchanged.
 */
async function guardForAgentRead(
  container: Application['container'],
  collection: string,
  rows: readonly Record<string, unknown>[],
  actorUserId: string,
  toolId: string,
): Promise<Record<string, unknown>[]> {
  if (!container.has(aiDataPrivacyGuardServiceToken)) {
    throw new ApiError({
      status: 'PERMISSION_DENIED',
      reason: 'AI_PRIVACY_DENIED',
      domain: 'aiPrivacyGuard',
      message: 'AI privacy guard denied this request.',
    });
  }
  try {
    const result = await container
      .resolve(aiDataPrivacyGuardServiceToken)
      .sanitizeRecords({
        collection,
        records: rows,
        context: {
          actorUserId,
          toolId,
          correlationId: crypto.randomUUID(),
        },
      });
    // Forward only records; keep summary/correlationId server-side (audit).
    return [...result.records];
  } catch {
    throw new ApiError({
      status: 'PERMISSION_DENIED',
      reason: 'AI_PRIVACY_DENIED',
      domain: 'aiPrivacyGuard',
      message: 'AI privacy guard denied this request.',
    });
  }
}

function denied(): never {
  throw new ApiError({
    status: 'NOT_FOUND',
    reason: 'CRM_RECORD_NOT_FOUND',
    domain: 'crm',
    message: 'CRM record not found.',
  });
}

export default defineApiRoutes(async (app: Application) => {
  const database = app.container.resolve(databaseManagerToken);
  const connection = database.connection();
  const auth = app.container.resolve(authenticationToken);
  const authz = app.container.resolve(authorizationToken);
  const lifecycle = app.container.resolve(crmLifecycleRuntimeToken);
  const router = new Hono<AuthEnv & AuthorizationEnv>();
  router.onError((error, context) =>
    apiErrorHandler(toApiError(error), context),
  );
  router.use('*', auth.required({ scopedKeys: true }), authz.middleware());

  const describe = (
    entity: Entity,
    operation: 'list' | 'get' | 'create' | 'update' | 'delete',
    confirmation?: string,
  ) =>
    describeRoute({
      tags: ['CRM agent'],
      operationId: `crmAgent${entity.title}${operation}`,
      summary: `${operation} CRM ${entity.title} records`,
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }, { runToken: [] }],
      ...cliRoute({
        command: `crm ${entity.path} ${operation}`,
        action: actionKey(
          entity,
          operation === 'list' || operation === 'get'
            ? 'view'
            : operation === 'update'
              ? 'edit'
              : operation,
        ),
        ...(confirmation ? { confirm: confirmation } : {}),
        ...(operation === 'create' ? { bodyFile: 'data' } : {}),
        ...(operation === 'update' ? { bodyFile: 'data' } : {}),
        examples: [
          operation === 'create'
            ? `crm ${entity.path} create --data <${entity.title}.json>`
            : operation === 'update'
              ? `crm ${entity.path} update <id> --data <changes.json>`
              : `crm ${entity.path} ${operation}${operation === 'get' || operation === 'delete' ? ' <id>' : ''}`,
        ],
      }),
      description:
        `CRM-only ${operation} operation. It requires the caller's ${entity.resource} permission and record scope. ` +
        (operation === 'update'
          ? 'Only CRM-editable fields are accepted; workflow state cannot be changed here.'
          : operation === 'delete'
            ? 'The deletion is limited to the caller-visible CRM record.'
            : 'Records and fields outside CRM are never exposed.'),
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    });

  for (const entity of ENTITIES) {
    const table = entity.collection;
    const base = `/crmAgent/${entity.path}`;
    const record = (tx: DatabaseConnection, policy: unknown) =>
      tx.repository(table).withPolicy(policy as never);

    router.get(
      base,
      describe(entity, 'list'),
      apiValidator('query', ListQuery),
      async (c) => {
        try {
          const { limit, offset } = c.req.valid('query');
          const policies = await policiesFor(c.get('authz'), entity, 'view', [
            table,
          ]);
          const rows = await record(connection, policies[table]).findMany({
            limit,
            offset,
          });
          const guarded = await guardForAgentRead(
            app.container,
            table,
            rows,
            String(c.get('auth')!.user.id),
            `crmAgent.${entity.path}.list`,
          );
          return c.json({ data: guarded });
        } catch (error) {
          if (error instanceof ApiError) throw error;
          throw new ApiError({
            status: 'PERMISSION_DENIED',
            reason: 'AI_PRIVACY_DENIED',
            domain: 'aiPrivacyGuard',
            message: 'AI privacy guard denied this request.',
          });
        }
      },
    );

    router.get(
      `${base}/:id`,
      describe(entity, 'get'),
      apiValidator('param', z.object({ id: z.string().min(1) })),
      async (c) => {
        try {
          const { id } = c.req.valid('param');
          const policies = await policiesFor(c.get('authz'), entity, 'view', [
            table,
          ]);
          const row = await record(connection, policies[table]).findOne({
            filter: { id },
          });
          if (!row) denied();
          const guarded = await guardForAgentRead(
            app.container,
            table,
            [row],
            String(c.get('auth')!.user.id),
            `crmAgent.${entity.path}.get`,
          );
          return c.json({ data: guarded[0] });
        } catch (error) {
          if (error instanceof ApiError) throw error;
          throw new ApiError({
            status: 'PERMISSION_DENIED',
            reason: 'AI_PRIVACY_DENIED',
            domain: 'aiPrivacyGuard',
            message: 'AI privacy guard denied this request.',
          });
        }
      },
    );

    router.post(
      base,
      describe(entity, 'create'),
      apiValidator('header', IdempotencyHeader),
      apiValidator('json', entity.createSchema),
      async (c) => {
        const input = c.req.valid('json');
        const actorId = String(c.get('auth')!.user.id);
        const run = await executeIdempotentMutation<unknown>({
          connection,
          key: c.req.valid('header')['idempotency-key'],
          principal: `${app.appName}:${actorId}`,
          operation: `crm/${entity.path}/create`,
          input,
          authorize: async () => {
            await policiesFor(
              c.get('authz'),
              entity,
              'create',
              entity.createTables,
            );
          },
          authorizeReplay: async (result) => {
            const created = result as { id: string };
            const policies = await policiesFor(c.get('authz'), entity, 'view', [
              table,
            ]);
            const visible = await record(connection, policies[table]).findOne({
              filter: { id: created.id },
            });
            if (!visible) denied();
          },
          execute: async (tx) => {
            const policies = await policiesFor(
              c.get('authz'),
              entity,
              'create',
              entity.createTables,
            );
            const data = input as Record<string, unknown>;
            const relation = async (target: string, id: unknown) => {
              if (typeof id !== 'string') return undefined;
              const found = await tx
                .repository(target)
                .withPolicy(policies[target] as never)
                .findOne({ filter: { id } });
              if (!found) denied();
              return id;
            };
            const actor = { id: actorId };
            if (entity.path === 'companies') {
              const nip =
                typeof data.nip === 'string'
                  ? normalizeNip(data.nip)
                  : '';
              const manualFields = companyVatMappedFields().filter((field) =>
                Object.hasOwn(data, field),
              );
              const values = {
                ...data,
                ...(Object.hasOwn(data, 'nip') ? { nip: nip || null } : {}),
                id: crypto.randomUUID(),
                ownerId: actorId,
                vatLookupManualFields: manualFields,
              };
              const repository = tx
                .repository(table)
                .withPolicy(
                  allowServerGeneratedCreateFields(policies[table], [
                    'id',
                    'ownerId',
                    'vatLifecycleDefinition',
                    'vatLookupStatus',
                    'vatLookupStatusChangedAt',
                    'vatLifecycleVersion',
                    'vatLookupGeneration',
                    'vatLookupSnapshot',
                    'vatLookupManualFields',
                  ]) as never,
                );
              const validation = await repository.validateMutation({
                operation: 'createOne',
                values: values as never,
              });
              if (!validation.valid) denied();
              const created = await lifecycle.create(
                COMPANY_VAT_LIFECYCLE,
                values,
                { actor, transaction: tx },
              );
              if (nip) {
                await lifecycle.fire(
                  COMPANY_VAT_LIFECYCLE,
                  String(created.record.id),
                  'requestLookup',
                  {
                    actor,
                    manual: false,
                    input: vatLookupInput(nip, values, manualFields),
                    requestId: c.req.valid('header')['idempotency-key'],
                    transaction: tx,
                  },
                );
              }
              return { id: String(created.record.id) };
            }
            if (entity.path === 'contacts') {
              await relation('crmCompanies', data.companyId);
              const created = await tx
                .repository(table)
                .withPolicy(
                  allowServerGeneratedCreateFields(policies[table], [
                    'id',
                    'ownerId',
                  ]) as never,
                )
                .createOne({
                  values: {
                    ...data,
                    id: crypto.randomUUID(),
                    ownerId: actorId,
                  } as never,
                  select: (select) => select.fields('id'),
                });
              return { id: created.record.id };
            }
            if (entity.path === 'opportunities') {
              await relation('crmCompanies', data.companyId);
              if (typeof data.contactId === 'string') {
                const contactPolicies = await policiesForResource(
                  c.get('authz'),
                  'crm.contacts',
                  'view',
                  ['crmContacts'],
                );
                const contact = await tx
                  .repository('crmContacts')
                  .withPolicy(contactPolicies.crmContacts as never)
                  .findOne({ filter: { id: data.contactId } });
                if (!contact || contact.companyId !== data.companyId) denied();
              }
              const created = await lifecycle.create(
                'crmOpportunities',
                {
                  ...data,
                  id: crypto.randomUUID(),
                  currency: data.currency ?? 'PLN',
                  ownerId: actorId,
                },
                { actor, transaction: tx },
              );
              return { id: created.record.id };
            }
            await relation('crmCompanies', data.companyId);
            if (typeof data.opportunityId === 'string') {
              const opportunityPolicies = await policiesForResource(
                c.get('authz'),
                'crm.opportunities',
                'view',
                ['crmOpportunities'],
              );
              const opportunity = await tx
                .repository('crmOpportunities')
                .withPolicy(opportunityPolicies.crmOpportunities as never)
                .findOne({ filter: { id: data.opportunityId } });
              if (
                !opportunity ||
                (data.companyId && opportunity.companyId !== data.companyId)
              ) {
                denied();
              }
            }
            if (typeof data.contactId === 'string') {
              const contactPolicies = await policiesForResource(
                c.get('authz'),
                'crm.contacts',
                'view',
                ['crmContacts'],
              );
              const contact = await tx
                .repository('crmContacts')
                .withPolicy(contactPolicies.crmContacts as never)
                .findOne({ filter: { id: data.contactId } });
              if (
                !contact ||
                (data.companyId && contact.companyId !== data.companyId)
              ) {
                denied();
              }
            }
            const created = await tx
              .repository(table)
              .withPolicy(
                allowServerGeneratedCreateFields(policies[table], [
                  'id',
                  'ownerId',
                  'status',
                  'statusChangedAt',
                ]) as never,
              )
              .createOne({
                values: {
                  ...data,
                  id: crypto.randomUUID(),
                  ownerId: actorId,
                  status: 'open',
                  statusChangedAt: new Date(),
                } as never,
                select: (select) => select.fields('id'),
              });
            return { id: created.record.id };
          },
        });
        c.header('Idempotency-Replayed', String(run.replayed));
        return c.json({ data: run.data });
      },
    );

    router.patch(
      `${base}/:id`,
      describe(entity, 'update'),
      apiValidator('param', z.object({ id: z.string().min(1) })),
      apiValidator('header', IdempotencyHeader),
      apiValidator('json', UpdateInput),
      async (c) => {
        const { id } = c.req.valid('param');
        let values = c.req.valid('json').values;
        if (entity.path === 'companies') {
          const parsed = CompanyUpdateValues.safeParse(values);
          if (!parsed.success) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_INVALID_COMPANY_UPDATE',
              domain: 'crm',
              message: 'One or more company fields are invalid.',
            });
          }
          values = parsed.data;
        }
        if (Object.keys(values).some((field) => !entity.updateFields.includes(field))) {
          throw new ApiError({
            status: 'INVALID_ARGUMENT',
            reason: 'CRM_FIELD_NOT_EDITABLE',
            domain: 'crm',
            message: 'One or more fields cannot be edited for this CRM record.',
          });
        }
        const actorId = String(c.get('auth')!.user.id);
        const operation = `crm/${entity.path}/update/${id}`;
        const run = await executeIdempotentMutation<{ id: string }>({
          connection,
          key: c.req.valid('header')['idempotency-key'],
          principal: `${app.appName}:${actorId}`,
          operation,
          input: { id, values },
          authorize: async () => {
            await policiesFor(c.get('authz'), entity, 'edit', [table]);
          },
          authorizeReplay: async (result) => {
            const updated = result;
            const policies = await policiesFor(c.get('authz'), entity, 'view', [
              table,
            ]);
            if (
              !(await record(connection, policies[table]).findOne({
                filter: { id: updated.id },
              }))
            ) {
              denied();
            }
          },
          execute: async (tx) => {
            const policies = await policiesFor(c.get('authz'), entity, 'edit', [
              table,
            ]);
            if (entity.path === 'companies') {
              const companyRepository = tx
                .repository(table)
                .withPolicy(
                  allowServerInternalReadFields(policies[table], [
                    'vatLookupSnapshot',
                    'vatLookupManualFields',
                  ]) as never,
                );
              const current = await companyRepository.findOne({
                filter: { id },
                select: (select) =>
                  select.fields(
                    'id',
                    'nip',
                    ...companyVatMappedFields(),
                    'vatLookupSnapshot',
                    'vatLookupManualFields',
                  ),
              });
              if (!current) denied();
              const normalizedValues = { ...values };
              if (Object.hasOwn(normalizedValues, 'nip')) {
                const nip =
                  typeof normalizedValues.nip === 'string'
                    ? normalizeNip(normalizedValues.nip)
                    : '';
                normalizedValues.nip = nip || null;
              }
              const previousNip = normalizeNip(String((current.nip as string) ?? ''));
              const nextNip = Object.hasOwn(normalizedValues, 'nip')
                ? String((normalizedValues.nip as string) ?? '')
                : previousNip;
              const manualFields = companyManualFields(
                current,
                normalizedValues,
              );
              await companyRepository.updateOne({
                filter: { id },
                values: {
                  ...normalizedValues,
                  vatLookupManualFields: manualFields,
                } as never,
              });
              if (previousNip !== nextNip) {
                if (nextNip) {
                  const nextRecord = {
                    ...(current as Record<string, unknown>),
                    ...normalizedValues,
                    vatLookupManualFields: manualFields,
                  };
                  await lifecycle.fire(
                    COMPANY_VAT_LIFECYCLE,
                    id,
                    'requestLookup',
                    {
                      actor: { id: actorId },
                      manual: false,
                      input: vatLookupInput(nextNip, nextRecord, manualFields),
                      requestId: c.req.valid('header')['idempotency-key'],
                      transaction: tx,
                    },
                  );
                } else {
                  await lifecycle.fire(
                    COMPANY_VAT_LIFECYCLE,
                    id,
                    'clearNip',
                    {
                      actor: { id: actorId },
                      manual: false,
                      input: {},
                      requestId: c.req.valid('header')['idempotency-key'],
                      transaction: tx,
                    },
                  );
                }
              }
              return { id };
            }
            const updated = await tx
              .repository(table)
              .withPolicy(policies[table] as never)
              .updateOne({ filter: { id }, values: values as never });
            if (!updated) denied();
            return { id };
          },
        });
        c.header('Idempotency-Replayed', String(run.replayed));
        return c.json({ data: run.data });
      },
    );

    router.delete(
      `${base}/:id`,
      describe(entity, 'delete', `Delete this CRM ${entity.title}?`),
      apiValidator('param', z.object({ id: z.string().min(1) })),
      apiValidator('header', IdempotencyHeader),
      async (c) => {
        const { id } = c.req.valid('param');
        const actorId = String(c.get('auth')!.user.id);
        const run = await executeIdempotentMutation<{ id: string }>({
          connection,
          key: c.req.valid('header')['idempotency-key'],
          principal: `${app.appName}:${actorId}`,
          operation: `crm/${entity.path}/delete/${id}`,
          input: { id },
          authorize: async () => {
            await policiesFor(c.get('authz'), entity, 'delete', [table]);
          },
          authorizeReplay: async () => {
            await policiesFor(c.get('authz'), entity, 'delete', [table]);
          },
          execute: async (tx) => {
            const policies = await policiesFor(
              c.get('authz'),
              entity,
              'delete',
              [table],
            );
            const deleted = await tx
              .repository(table)
              .withPolicy(policies[table] as never)
              .deleteOne({ filter: { id } });
            if (!deleted) denied();
            return { id };
          },
        });
        c.header('Idempotency-Replayed', String(run.replayed));
        return c.json({ data: run.data });
      },
    );
  }

  return new Hono().route('/', router);
});
