import type { AuthorizationEnv } from '@nocobase/app-plugin-authorization';
import type { Application } from '@nocobase/app-server/application';
import type { AuthEnv } from '@nocobase/app-plugin-authentication';
import {
  ApiError,
  apiValidator,
  executeIdempotentMutation,
} from '@nocobase/app-server/router';
import {
  isUniqueConstraintViolation,
  RepositoryError,
  type DatabaseConnection,
  type DatabaseManager,
  type FilterAst,
} from '@nocobase/db';
import type { LifecycleRuntime } from '@nocobase/lifecycle';
import { mailServiceToken } from '@nocobase/app-plugin-mail/server';
import { notificationServiceToken } from '@nocobase/app-plugin-notification/server';

import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  allowServerGeneratedCreateFields,
  allowServerGeneratedUpdateFields,
  crmRouteInfo as info,
  denied,
  idempotencyHeaderSchema,
  requirePolicies,
  signedInId,
} from './shared.js';

const taskPickerFields = [
  'id',
  'subject',
  'status',
  'companyId',
  'opportunityId',
  'leadId',
];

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
      { kind: 'condition', path: ['convertedOpportunityId'], operator: '$empty' },
      { kind: 'condition', path: ['rejectedAt'], operator: '$empty' },
    ],
  },
});

const leadCreateSchema = z.strictObject({
  title: z.string().trim().min(1).max(255),
  companyId: z.string().min(1).max(64).optional(),
  contactId: z.string().min(1).max(64).optional(),
  labels: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
});
const leadUpdateSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(255).optional(),
    companyId: z.string().min(1).max(64).nullable().optional(),
    contactId: z.string().min(1).max(64).nullable().optional(),
    labels: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
const mailLeadCaptureSchema = z.strictObject({
  accountId: z.string().min(1).max(64),
  messageId: z.string().min(1).max(128),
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

  const databaseString = (value: unknown, field: string): string => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    throw new Error(`Expected ${field} to contain a string identifier.`);
  };

export function registerCrmLeadRoutes(
  router: Hono<AuthEnv & AuthorizationEnv>,
  dependencies: {
    app: Application;
    database: DatabaseManager;
    connection: DatabaseConnection;
    runtime: LifecycleRuntime;
  },
): void {
  const { app, database, connection, runtime } = dependencies;
  const mailService = app.container.resolve(mailServiceToken);
  const notificationService = app.container.resolve(notificationServiceToken);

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
            companyId: z.string(),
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
            if (companyId && contact.companyId !== companyId) {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
                domain: 'crm',
                message: 'The contact must belong to the selected company.',
              });
            }
            companyId ??= databaseString(
              contact.companyId,
              'crmContacts.companyId',
            );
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
              ]) as never,
            )
            .createOne({
              values: {
                id: randomUUID(),
                title: input.title,
                ...(companyId ? { companyId } : {}),
                ...(input.contactId ? { contactId: input.contactId } : {}),
                labels: uniqueLabels,
                ownerId: actorId,
              },
              select: (select) => select.fields('id'),
            });
          return { id: databaseString(record.record.id, 'crmLeads.id') };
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
    info('crmCaptureMailLead', 'Capture an incoming Mail message as a CRM lead'),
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
      const folders = await mailService.listFolders(mailContext, input.accountId);
      if (!folders.some((folder) =>
        folder.type === 'inbox' && message.folderIds.includes(folder.providerFolderId)
      )) {
        throw new ApiError({
          status: 'INVALID_ARGUMENT',
          reason: 'CRM_MAIL_NOT_IN_INBOX',
          domain: 'crm',
          message: 'Only incoming inbox messages can be captured.',
        });
      }
      const sender = message.from.address.toLowerCase().trim().slice(0, 255);
      const title = (message.subject.trim() || `Email from ${sender}`).slice(0, 255);
      const authorizeCreate = () => requirePolicies(
        c.get('authz'), 'crm.leads', 'create', ['crmLeads', 'crmCompanies', 'crmContacts']
      );
      let run: { data: { id: string }; replayed: boolean };
      try {
        run = await executeIdempotentMutation<{ id: string }>({
          connection,
          key: c.req.valid('header')['idempotency-key'],
          principal: `${app.appName}:${actorId}`,
          operation: 'crm/leads/captureMail',
          input,
          authorize: async () => { await authorizeCreate(); },
          authorizeReplay: async (result) => {
            await authorizeCreate();
            const { decision, policies } = await requirePolicies(
              c.get('authz'), 'crm.leads', 'view', ['crmLeads']
            );
            const lead = await connection.repository('crmLeads')
              .withPolicy(policies.crmLeads)
              .findOne({ filter: { id: result.id, ownerId: actorId } });
            if (!lead) throw denied(decision);
          },
          execute: async (tx) => {
            const { policies } = await authorizeCreate();
            const repository = tx.repository('crmLeads').withPolicy(policies.crmLeads);
            const existing = await repository.findOne({ filter: {
              ownerId: actorId,
              sourceMailAccountId: input.accountId,
              sourceMailMessageId: input.messageId,
            } });
            if (existing) return { id: databaseString(existing.id, 'crmLeads.id') };
            const created = await tx.repository('crmLeads')
              .withPolicy(allowServerGeneratedCreateFields(policies.crmLeads, [
                'id', 'ownerId', 'sourceMailAccountId',
                'sourceMailMessageId', 'sourceMailSender', 'sourceMailReceivedAt',
              ]) as never)
              .createOne({
                values: {
                  id: randomUUID(),
                  ownerId: actorId,
                  title,
                  labels: ['EMAIL'],
                  sourceMailAccountId: input.accountId,
                  sourceMailMessageId: input.messageId,
                  sourceMailSender: sender,
                  ...(message.receivedAt ? { sourceMailReceivedAt: new Date(message.receivedAt) } : {}),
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
          c.get('authz'), 'crm.leads', 'view', ['crmLeads'],
        );
        const existing = await connection.repository('crmLeads')
          .withPolicy(policies.crmLeads)
          .findOne({ filter: {
            ownerId: actorId,
            sourceMailAccountId: input.accountId,
            sourceMailMessageId: input.messageId,
          } });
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
          path: `/crm/opportunities/leads/${encodeURIComponent(run.data.id)}`,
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
            if (companyId && contact.companyId !== companyId) {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
                domain: 'crm',
                message: 'The contact must belong to the selected company.',
              });
            }
            companyId ??= databaseString(
              contact.companyId,
              'crmContacts.companyId',
            );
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
          const opportunityId = lead.convertedOpportunityId as string | null;
          if (companyId) {
            const company = await tx
              .repository('crmCompanies')
              .withPolicy(taskPolicies.crmCompanies)
              .findOne({ filter: { id: companyId } });
            if (!company) throw denied(taskDecision);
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
          const companyId = lead.companyId as string | null;
          if (!companyId) {
            throw new ApiError({
              status: 'INVALID_ARGUMENT',
              reason: 'CRM_LEAD_COMPANY_REQUIRED',
              domain: 'crm',
              message: 'Select an organization before converting this lead.',
            });
          }
          const company = await tx
            .repository('crmCompanies')
            .withPolicy(opportunityPolicies.crmCompanies)
            .findOne({ filter: { id: companyId } });
          if (!company) throw denied(opportunityDecision);
          const contactId = lead.contactId as string | null;
          if (contactId) {
            const contact = await tx
              .repository('crmContacts')
              .withPolicy(opportunityPolicies.crmContacts)
              .findOne({ filter: { id: contactId } });
            if (!contact) throw denied(opportunityDecision);
            if (contact.companyId !== companyId) {
              throw new ApiError({
                status: 'INVALID_ARGUMENT',
                reason: 'CRM_LEAD_CONTACT_COMPANY_MISMATCH',
                domain: 'crm',
                message: 'The contact must belong to the lead organization.',
              });
            }
          }

          const opportunity = await runtime.create(
            'crmOpportunities',
            {
              id: randomUUID(),
              companyId,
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
                },
              });
          } catch (error) {
            // A concurrent decision won the conditional update; the error
            // below reports which one from a fresh read.
            if (!(error instanceof RepositoryError && error.code === 'RECORD_NOT_FOUND')) {
              throw error;
            }
          }
          const convertedLead = await tx
            .repository('crmLeads')
            .withPolicy(leadPolicies.crmLeads)
            .findOne({ filter: { id: leadId } });
          if (!convertedLead || convertedLead.rejectedAt || convertedLead.convertedOpportunityId !== opportunityId) {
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
          return { leadId, opportunityId };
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
        c.get('authz'), 'crm.leads', 'edit', ['crmLeads']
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
          if (!(error instanceof RepositoryError && error.code === 'RECORD_NOT_FOUND')) {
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


}
