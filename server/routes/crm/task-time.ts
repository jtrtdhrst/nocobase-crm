import type { AuthorizationEnv } from '@nocobase/app-plugin-authorization';
import type { Application } from '@nocobase/app-server/application';
import type { AuthEnv } from '@nocobase/app-plugin-authentication';
import {
  ApiError,
  apiErrorResponses,
  apiValidator,
  dataResponse,
  describeRoute,
  executeIdempotentMutation,
} from '@nocobase/app-server/router';
import type { DatabaseConnection } from '@nocobase/db';

import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  allowServerGeneratedCreateFields,
  denied,
  idempotencyHeaderSchema,
  requirePolicies,
  signedInId,
} from './shared.js';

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


export function registerCrmTaskTimeRoutes(
  router: Hono<AuthEnv & AuthorizationEnv>,
  dependencies: {
    app: Application;
    connection: DatabaseConnection;
  },
): void {
  const { app, connection } = dependencies;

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


}
