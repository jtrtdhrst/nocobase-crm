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
  apiErrorResponses,
  apiValidator,
  dataResponse,
  defineApiRoutes,
  describeRoute,
  executeIdempotentMutation,
} from '@nocobase/app-server/router';
import {
  databaseManagerToken,
  RepositoryError,
  type DatabaseConnection,
  type DatabaseManager,
  type RepositoryRecord,
} from '@nocobase/db';
import type { AuthorizationContext } from '@nocobase/app-plugin-authorization/server';
import { userScopeServiceToken } from '@nocobase/app-plugin-users/server';
import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

/** Planned intervals are at least this long, and short enough to stay one work session. */
const MIN_BLOCK_MS = 15 * 60_000;
const MAX_BLOCK_MS = 24 * 60 * 60_000;
/** The resize snap the client uses; the server accepts any minute within the bounds. */
export const PLANNER_SNAP_MINUTES = 15;
export const PLANNER_DEFAULT_BLOCK_MINUTES = 60;
const MAX_BOARD_RANGE_MS = 92 * 24 * 60 * 60_000;

const TASK_PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
const TASK_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;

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
  'priority',
  'timeEstimateMinutes',
  'assigneeId',
] as const;

const blockFields = [
  'id',
  'taskId',
  'userId',
  'startAt',
  'endAt',
  'timezone',
  'version',
  'createdAt',
  'updatedAt',
] as const;

const blockRecordSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  userId: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  timezone: z.string(),
  version: z.number().int(),
});

const taskRecordSchema = z.object({
  id: z.string(),
  subject: z.string(),
  description: z.string().nullable().optional(),
  dueAt: z.string().nullable().optional(),
  status: z.string(),
  priority: z.string(),
  timeEstimateMinutes: z.number().int().nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  companyId: z.string().nullable().optional(),
  opportunityId: z.string().nullable().optional(),
  contactId: z.string().nullable().optional(),
  leadId: z.string().nullable().optional(),
  ownerId: z.string().optional(),
});

const isValidTimeZone = (value: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidTimeZone, 'Select a valid time zone.');

const blockTimesSchema = {
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  timezone: timezoneSchema,
};

const blockCreateSchema = z.strictObject({
  taskId: z.string().min(1).max(64),
  ...blockTimesSchema,
});

const blockUpdateSchema = z
  .strictObject({
    startAt: z.string().datetime().optional(),
    endAt: z.string().datetime().optional(),
    timezone: timezoneSchema.optional(),
    version: z.number().int().min(1),
  })
  .refine(
    (value) =>
      value.startAt !== undefined ||
      value.endAt !== undefined ||
      value.timezone !== undefined,
    'Provide a new start, end or time zone.',
  );

const taskCreateSchema = z
  .strictObject({
    subject: z.string().trim().min(1).max(255),
    description: z.string().max(5000).optional(),
    dueAt: z.string().datetime().optional(),
    priority: z.enum(TASK_PRIORITIES).default('normal'),
    timeEstimateMinutes: z.number().int().min(1).max(43_200).optional(),
    assigneeId: z.string().min(1).max(64).optional(),
    companyId: z.string().min(1).max(64).optional(),
    opportunityId: z.string().min(1).max(64).optional(),
    contactId: z.string().min(1).max(64).optional(),
    block: z.strictObject(blockTimesSchema).optional(),
  })
  .superRefine((value, context) => {
    if (!value.block) return;
    const duration =
      Date.parse(value.block.endAt) - Date.parse(value.block.startAt);
    if (duration <= 0) {
      context.addIssue({
        code: 'custom',
        message: 'The end time must be after the start time.',
        path: ['block', 'endAt'],
      });
    } else if (duration < MIN_BLOCK_MS) {
      context.addIssue({
        code: 'custom',
        message: 'A scheduled block must last at least 15 minutes.',
        path: ['block', 'endAt'],
      });
    } else if (duration > MAX_BLOCK_MS) {
      context.addIssue({
        code: 'custom',
        message: 'A scheduled block cannot last longer than 24 hours.',
        path: ['block', 'endAt'],
      });
    }
  });

const taskUpdateSchema = z
  .strictObject({
    subject: z.string().trim().min(1).max(255).optional(),
    description: z.string().max(5000).nullable().optional(),
    dueAt: z.string().datetime().nullable().optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    timeEstimateMinutes: z
      .number()
      .int()
      .min(1)
      .max(43_200)
      .nullable()
      .optional(),
    assigneeId: z.string().min(1).max(64).nullable().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    'Provide a field to change.',
  );

const boardQuerySchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
});

const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().regex(/^\d{13}\.[0-9a-f-]{36}$/i),
});

const denied = (decision: { effect: string }): AuthorizationDeniedError =>
  new AuthorizationDeniedError(decision as never);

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

function recordId(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value.toString();
  }
  if (typeof value === 'bigint') return value.toString();
  throw new Error('Expected a scalar CRM record identifier.');
}

function persistedDateTime(value: unknown): string {
  const date =
    value instanceof Date
      ? value
      : typeof value === 'string'
        ? new Date(value)
        : undefined;
  if (!date || Number.isNaN(date.getTime())) {
    throw new Error('Expected a valid persisted schedule date.');
  }
  return date.toISOString();
}

function persistedTimezone(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Expected a persisted schedule time zone.');
  }
  return value;
}

function invalidTimeRange(startAt: string, endAt: string): void {
  const duration = Date.parse(endAt) - Date.parse(startAt);
  if (!(duration > 0)) {
    throw new ApiError({
      status: 'INVALID_ARGUMENT',
      reason: 'CRM_SCHEDULE_RANGE_INVALID',
      domain: 'crm',
      message: 'The end time must be after the start time.',
    });
  }
  if (duration < MIN_BLOCK_MS) {
    throw new ApiError({
      status: 'INVALID_ARGUMENT',
      reason: 'CRM_SCHEDULE_TOO_SHORT',
      domain: 'crm',
      message: 'A scheduled block must last at least 15 minutes.',
    });
  }
  if (duration > MAX_BLOCK_MS) {
    throw new ApiError({
      status: 'INVALID_ARGUMENT',
      reason: 'CRM_SCHEDULE_TOO_LONG',
      domain: 'crm',
      message: 'A scheduled block cannot last longer than 24 hours.',
    });
  }
}

const blockNotFound = (): ApiError =>
  new ApiError({
    status: 'NOT_FOUND',
    reason: 'CRM_SCHEDULE_BLOCK_NOT_FOUND',
    domain: 'crm',
    message: 'The scheduled block could not be found.',
  });

const versionConflict = (): ApiError =>
  new ApiError({
    status: 'ABORTED',
    reason: 'CRM_SCHEDULE_VERSION_CONFLICT',
    domain: 'crm',
    message:
      'This block was changed elsewhere. Reload it and try the change again.',
  });

export default defineApiRoutes(async (app: Application) => {
  const database: DatabaseManager = app.container.resolve(databaseManagerToken);
  const connection = database.connection();
  const auth = app.container.resolve(authenticationToken);
  const authorization = app.container.resolve(authorizationToken);
  const userScopes = app.container.resolve(userScopeServiceToken);

  const router = new Hono<AuthEnv & AuthorizationEnv>();
  router.use('/planner/*', auth.required(), authorization.middleware());

  const info = (
    operationId: string,
    summary: string,
    responseSchema: z.ZodType = z.unknown(),
  ) =>
    describeRoute({
      tags: ['CRM Planner'],
      summary,
      operationId,
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      'x-agent-read-opt-out':
        'Personal schedules are private to their owner and are not exposed to agents.',
      responses: {
        200: dataResponse(responseSchema),
        ...apiErrorResponses,
      },
    });

  const signedInId = (c: {
    get(key: 'auth'): { user: { id: string } };
  }): string => String(c.get('auth').user.id);

  const assertAssignee = async (assigneeId: string): Promise<void> => {
    const resolved = await userScopes.resolve(
      [{ type: 'users', params: { userIds: [assigneeId] } }],
      { connection },
    );
    if (!resolved.includes(assigneeId)) {
      throw new ApiError({
        status: 'INVALID_ARGUMENT',
        reason: 'CRM_ASSIGNEE_NOT_FOUND',
        domain: 'crm',
        message: 'Select an existing, enabled assignee.',
      });
    }
  };

  const assertRelatedRecords = async (
    tx: DatabaseConnection,
    policies: Record<string, never>,
    decision: { effect: string },
    input: {
      readonly companyId?: string;
      readonly opportunityId?: string;
      readonly contactId?: string;
    },
  ): Promise<void> => {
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
  };

  const overlappingBlocks = async (
    actorId: string,
    policy: unknown,
    startAt: string,
    endAt: string,
    excludeId?: string,
  ): Promise<RepositoryRecord[]> =>
    connection
      .repository('crmTaskScheduleBlocks')
      .withPolicy(policy as never)
      .findMany({
        filter: (filter) =>
          filter.and([
            filter.string('userId').eq(actorId),
            filter.date('startAt').before(endAt),
            filter.date('endAt').after(startAt),
            ...(excludeId ? [filter.string('id').ne(excludeId)] : []),
          ]),
        limit: 20,
      });

  router.get(
    '/planner/board',
    info(
      'crmPlannerBoard',
      'Read the Planner backlog and the signed-in user’s schedule blocks',
      z.object({
        tasks: z.array(taskRecordSchema),
        blocks: z.array(blockRecordSchema),
        serverTime: z.string(),
      }),
    ),
    apiValidator('query', boardQuerySchema),
    async (c) => {
      const actorId = signedInId(c);
      const { from, to } = c.req.valid('query');
      const range = Date.parse(to) - Date.parse(from);
      if (!(range > 0) || range > MAX_BOARD_RANGE_MS) {
        throw new ApiError({
          status: 'INVALID_ARGUMENT',
          reason: 'CRM_PLANNER_RANGE_INVALID',
          domain: 'crm',
          message: 'Select a valid date range of at most 92 days.',
        });
      }
      const view = await requirePolicies(c.get('authz'), 'crm.tasks', 'view', [
        'crmTasks',
      ]);
      const schedule = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'schedule',
        ['crmTasks', 'crmTaskScheduleBlocks'],
      );
      const [tasks, blocks] = await Promise.all([
        connection
          .repository('crmTasks')
          .withPolicy(view.policies.crmTasks)
          .findMany({
            limit: 500,
            select: (select) => select.fields(...taskFields),
          }),
        connection
          .repository('crmTaskScheduleBlocks')
          .withPolicy(schedule.policies.crmTaskScheduleBlocks)
          .findMany({
            filter: (filter) =>
              filter.and([
                filter.string('userId').eq(actorId),
                filter.date('startAt').before(to),
                filter.date('endAt').after(from),
              ]),
            sort: (sort) => sort.field('startAt').asc(),
            limit: 2000,
            select: (select) => select.fields(...blockFields),
          }),
      ]);
      return c.json({
        data: { tasks, blocks, serverTime: new Date().toISOString() },
      });
    },
  );

  router.post(
    '/planner/tasks',
    info(
      'crmPlannerTaskCreate',
      'Create a CRM task, optionally with its first scheduled block',
      z.object({
        task: taskRecordSchema,
        block: blockRecordSchema.nullable(),
      }),
    ),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', taskCreateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const input = c.req.valid('json');
      const run = await executeIdempotentMutation<{
        task: RepositoryRecord;
        block: RepositoryRecord | null;
      }>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: 'crm/planner/tasks/create',
        input,
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.tasks', 'create', [
            'crmTasks',
            'crmCompanies',
            'crmContacts',
            'crmOpportunities',
          ]);
          if (input.block) {
            await requirePolicies(c.get('authz'), 'crm.tasks', 'schedule', [
              'crmTasks',
              'crmTaskScheduleBlocks',
            ]);
          }
          if (input.assigneeId) await assertAssignee(input.assigneeId);
        },
        authorizeReplay: async (result) => {
          const { policies } = await requirePolicies(
            c.get('authz'),
            'crm.tasks',
            'view',
            ['crmTasks'],
          );
          const visible = await connection
            .repository('crmTasks')
            .withPolicy(policies.crmTasks)
            .findOne({ filter: { id: recordId(result.task.id) } });
          if (!visible) throw denied({ effect: 'deny' });
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.tasks',
            'create',
            ['crmTasks', 'crmCompanies', 'crmContacts', 'crmOpportunities'],
          );
          await assertRelatedRecords(tx, policies, decision, input);
          const now = new Date();
          const task = await tx
            .repository('crmTasks')
            .withPolicy(policies.crmTasks)
            .createOne({
              values: {
                id: randomUUID(),
                subject: input.subject,
                ...(input.description
                  ? { description: input.description }
                  : {}),
                ...(input.dueAt ? { dueAt: new Date(input.dueAt) } : {}),
                ...(input.companyId ? { companyId: input.companyId } : {}),
                ...(input.opportunityId
                  ? { opportunityId: input.opportunityId }
                  : {}),
                ...(input.contactId ? { contactId: input.contactId } : {}),
                priority: input.priority,
                ...(input.timeEstimateMinutes
                  ? { timeEstimateMinutes: input.timeEstimateMinutes }
                  : {}),
                ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
                ownerId: actorId,
                status: 'open',
                statusChangedAt: now,
              },
            });
          if (!input.block) return { task: task.record, block: null };
          invalidTimeRange(input.block.startAt, input.block.endAt);
          const { policies: schedulePolicies } = await requirePolicies(
            c.get('authz'),
            'crm.tasks',
            'schedule',
            ['crmTasks', 'crmTaskScheduleBlocks'],
          );
          const block = await tx
            .repository('crmTaskScheduleBlocks')
            .withPolicy(schedulePolicies.crmTaskScheduleBlocks)
            .createOne({
              values: {
                id: randomUUID(),
                taskId: recordId(task.record.id),
                userId: actorId,
                startAt: new Date(input.block.startAt),
                endAt: new Date(input.block.endAt),
                timezone: input.block.timezone,
                version: 1,
                createdAt: now,
                updatedAt: now,
              },
            });
          return { task: task.record, block: block.record };
        },
      });
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: run.data });
    },
  );

  router.patch(
    '/planner/tasks/:id',
    info(
      'crmPlannerTaskUpdate',
      'Edit planning fields of a CRM task',
      taskRecordSchema,
    ),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    apiValidator('json', taskUpdateSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const input = c.req.valid('json');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'edit',
        ['crmTasks'],
      );
      if (input.assigneeId) await assertAssignee(input.assigneeId);
      const repository = connection
        .repository('crmTasks')
        .withPolicy(policies.crmTasks);
      const existing = await repository.findOne({ filter: { id } });
      if (!existing) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'CRM_TASK_NOT_FOUND',
          domain: 'crm',
          message: 'The task could not be found.',
        });
      }
      const statusChanged =
        input.status !== undefined && input.status !== existing.status;
      const record = await repository.updateOne({
        filter: { id },
        values: {
          ...input,
          ...(statusChanged ? { statusChangedAt: new Date() } : {}),
        } as never,
      });
      return c.json({ data: record.record });
    },
  );

  router.post(
    '/planner/scheduleBlocks',
    info(
      'crmPlannerScheduleBlockCreate',
      'Schedule a visible CRM task',
      z.object({
        block: blockRecordSchema,
        overlaps: z.array(blockRecordSchema),
      }),
    ),
    apiValidator('header', idempotencyHeaderSchema),
    apiValidator('json', blockCreateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const input = c.req.valid('json');
      invalidTimeRange(input.startAt, input.endAt);
      const run = await executeIdempotentMutation<RepositoryRecord>({
        connection,
        key: c.req.valid('header')['idempotency-key'],
        principal: `${app.appName}:${actorId}`,
        operation: 'crm/planner/scheduleBlocks/create',
        input,
        authorize: async () => {
          await requirePolicies(c.get('authz'), 'crm.tasks', 'schedule', [
            'crmTasks',
            'crmTaskScheduleBlocks',
          ]);
        },
        authorizeReplay: async (result) => {
          const { policies } = await requirePolicies(
            c.get('authz'),
            'crm.tasks',
            'schedule',
            ['crmTasks', 'crmTaskScheduleBlocks'],
          );
          const visible = await connection
            .repository('crmTasks')
            .withPolicy(policies.crmTasks)
            .findOne({ filter: { id: recordId(result.taskId) } });
          if (!visible) throw denied({ effect: 'deny' });
        },
        execute: async (tx) => {
          const { decision, policies } = await requirePolicies(
            c.get('authz'),
            'crm.tasks',
            'schedule',
            ['crmTasks', 'crmTaskScheduleBlocks'],
          );
          const task = await tx
            .repository('crmTasks')
            .withPolicy(policies.crmTasks)
            .findOne({ filter: { id: input.taskId } });
          if (!task) throw denied(decision);
          const now = new Date();
          const created = await tx
            .repository('crmTaskScheduleBlocks')
            .withPolicy(policies.crmTaskScheduleBlocks)
            .createOne({
              values: {
                id: randomUUID(),
                taskId: input.taskId,
                userId: actorId,
                startAt: new Date(input.startAt),
                endAt: new Date(input.endAt),
                timezone: input.timezone,
                version: 1,
                createdAt: now,
                updatedAt: now,
              },
            });
          return created.record;
        },
      });
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'schedule',
        ['crmTasks', 'crmTaskScheduleBlocks'],
      );
      const overlaps = await overlappingBlocks(
        actorId,
        policies.crmTaskScheduleBlocks,
        input.startAt,
        input.endAt,
        recordId(run.data.id),
      );
      c.header('Idempotency-Replayed', String(run.replayed));
      return c.json({ data: { block: run.data, overlaps } });
    },
  );

  router.patch(
    '/planner/scheduleBlocks/:id',
    info(
      'crmPlannerScheduleBlockUpdate',
      'Move or resize one of the signed-in user’s schedule blocks',
      z.object({
        block: blockRecordSchema,
        overlaps: z.array(blockRecordSchema),
      }),
    ),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    apiValidator('json', blockUpdateSchema),
    async (c) => {
      const actorId = signedInId(c);
      const { id } = c.req.valid('param');
      const input = c.req.valid('json');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'schedule',
        ['crmTasks', 'crmTaskScheduleBlocks'],
      );
      const blocks = connection
        .repository('crmTaskScheduleBlocks')
        .withPolicy(policies.crmTaskScheduleBlocks);
      const existing = await blocks.findOne({
        filter: { id, userId: actorId },
      });
      if (!existing) throw blockNotFound();
      const visibleTask = await connection
        .repository('crmTasks')
        .withPolicy(policies.crmTasks)
        .findOne({ filter: { id: recordId(existing.taskId) } });
      if (!visibleTask) throw blockNotFound();
      if (Number(existing.version) !== input.version) throw versionConflict();

      const startAt = input.startAt ?? persistedDateTime(existing.startAt);
      const endAt = input.endAt ?? persistedDateTime(existing.endAt);
      invalidTimeRange(startAt, endAt);

      const updatedAt = new Date();
      const updated = await blocks.updateMany({
        filter: { id, userId: actorId, version: input.version },
        values: {
          startAt: new Date(startAt),
          endAt: new Date(endAt),
          timezone: input.timezone ?? persistedTimezone(existing.timezone),
          version: input.version + 1,
          updatedAt,
        },
      });
      if (updated.updatedCount !== 1) throw versionConflict();
      const block = await blocks.findOne({ filter: { id, userId: actorId } });
      if (!block) throw blockNotFound();
      const overlaps = await overlappingBlocks(
        actorId,
        policies.crmTaskScheduleBlocks,
        startAt,
        endAt,
        id,
      );
      return c.json({ data: { block, overlaps } });
    },
  );

  router.delete(
    '/planner/scheduleBlocks/:id',
    info(
      'crmPlannerScheduleBlockDelete',
      'Remove one schedule block without touching its task',
      z.object({ id: z.string() }),
    ),
    apiValidator('param', z.object({ id: z.string().min(1).max(64) })),
    async (c) => {
      const actorId = signedInId(c);
      const { id } = c.req.valid('param');
      const { policies } = await requirePolicies(
        c.get('authz'),
        'crm.tasks',
        'schedule',
        ['crmTasks', 'crmTaskScheduleBlocks'],
      );
      const blocks = connection
        .repository('crmTaskScheduleBlocks')
        .withPolicy(policies.crmTaskScheduleBlocks);
      const existing = await blocks.findOne({
        filter: { id, userId: actorId },
      });
      if (!existing) throw blockNotFound();
      try {
        await blocks.deleteOne({ filter: { id, userId: actorId } });
      } catch (error) {
        if (error instanceof RepositoryError) throw blockNotFound();
        throw error;
      }
      return c.json({ data: { id } });
    },
  );

  router.onError((error, c) => apiErrorHandler(error, c));

  return new Hono().route('/', router);
});
