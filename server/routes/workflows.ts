import {
  authorizationToken,
  type AuthorizationEnv,
} from '@nocobase/app-plugin-authorization';
import { AuthorizationDeniedError } from '@nocobase/authorization/core';
import type { Application } from '@nocobase/app-server/application';
import {
  ApiError,
  apiErrorHandler,
  apiErrorResponse,
  apiErrorResponses,
  apiValidator,
  dataResponse,
  defineApiRoutes,
  describeRoute,
  listResponse,
} from '@nocobase/app-server/router';
import {
  authenticationToken,
  type AuthEnv,
} from '@nocobase/app-plugin-authentication';
import { databaseManagerToken } from '@nocobase/db';
import {
  LifecycleError,
  lifecycleErrorFields,
  type LifecycleRuntime,
} from '@nocobase/lifecycle';
import { Hono } from 'hono';
import { z } from 'zod';

import { COMPANY_VAT_LIFECYCLE } from '../lifecycles/company-vat.js';
import { crmLifecycleRuntimeToken } from '../providers/crm.js';

function toStringValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  if (value == null) return '';
  return JSON.stringify(value);
}
const WORKFLOW_READ = 'workflow-management';
const WORKFLOW_ADMIN = 'workflow-management-admin';

const definitionParams = z.object({ key: z.string().min(1).max(128) });
const definitionQuery = z.object({
  version: z.coerce.number().int().min(1).optional(),
});
const executionQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  lifecycle: z.string().min(1).max(128).optional(),
  order: z.enum(['newest', 'oldest']).default('newest'),
});
const executionParams = z.object({
  lifecycle: z.string().min(1).max(128),
  id: z.string().min(1).max(64),
});
const retryParams = executionParams.extend({
  runId: z.string().min(1).max(64),
});
const retryBody = z.strictObject({
  force: z.boolean().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});

type WorkflowContext = AuthEnv & AuthorizationEnv;

function denied(decision: { effect: string }): AuthorizationDeniedError {
  return new AuthorizationDeniedError(decision as never);
}

function lifecycleApiError(error: unknown): unknown {
  if (!(error instanceof LifecycleError)) return error;
  const fields = lifecycleErrorFields(error);
  return fields ? new ApiError({ ...fields, domain: 'workflows' }) : error;
}

function lifecycleRecordCollection(key: string): {
  readonly collection: 'crmCompanies' | 'crmOpportunities';
  readonly resourceId: 'crm.companies' | 'crm.opportunities';
  readonly fields: readonly string[];
} {
  if (key === COMPANY_VAT_LIFECYCLE) {
    return {
      collection: 'crmCompanies',
      resourceId: 'crm.companies',
      fields: ['id', 'name', 'nip', 'vatLookupStatus'],
    };
  }
  if (key === 'crmOpportunities') {
    return {
      collection: 'crmOpportunities',
      resourceId: 'crm.opportunities',
      fields: ['id', 'title', 'stage'],
    };
  }
  throw new ApiError({
    status: 'NOT_FOUND',
    reason: 'WORKFLOW_NOT_FOUND',
    domain: 'workflows',
    message: 'Workflow not found.',
  });
}

function recordLabel(key: string, record: Record<string, unknown>): string {
  if (key === COMPANY_VAT_LIFECYCLE) {
    const name = typeof record.name === 'string' ? record.name : '';
    const nip = typeof record.nip === 'string' ? record.nip : '';
    return nip ? `${name} (${nip})` : name;
  }
  return typeof record.title === 'string' ? record.title : '';
}

export default defineApiRoutes((app: Application) => {
  const authorization = app.container.resolve(authorizationToken);
  const auth = app.container.resolve(authenticationToken);
  const database = app.container.resolve(databaseManagerToken);
  const connection = database.connection();
  const runtime: LifecycleRuntime = app.container.resolve(
    crmLifecycleRuntimeToken,
  );

  const workflows = new Hono<WorkflowContext>();
  workflows.use('*', auth.required(), authorization.middleware());

  const requireSetting = async (
    authz: WorkflowContext['Variables']['authz'],
    id: string,
    action: string,
  ): Promise<void> => {
    const decision = await authz.authorize({
      resource: { type: 'settings', id },
      action,
    });
    if (decision.effect === 'deny') throw denied(decision);
  };

  const requireWorkflowRead = (authz: WorkflowContext['Variables']['authz']) =>
    requireSetting(authz, WORKFLOW_READ, 'read');

  const requireWorkflowAdmin = (authz: WorkflowContext['Variables']['authz']) =>
    requireSetting(authz, WORKFLOW_ADMIN, 'update');

  const visibleRecords = async (
    authz: WorkflowContext['Variables']['authz'],
    lifecycle: string,
  ): Promise<Map<string, Record<string, unknown>>> => {
    const descriptor = lifecycleRecordCollection(lifecycle);
    const decision = await authz.authorize({
      resource: { type: 'composite', id: descriptor.resourceId },
      action: 'view',
    });
    const policy = decision.conditions?.database?.[descriptor.collection];
    if (decision.effect === 'deny' || !policy) return new Map();
    const records = connection
      .repository(descriptor.collection)
      .withPolicy(policy as never)
      .findMany({
        select: (select) => select.fields(...descriptor.fields),
      });
    const result = new Map<string, Record<string, unknown>>();
    for await (const record of records) {
      result.set(toStringValue((record as { id: unknown }).id), record);
    }
    return result;
  };

  const described = (operationId: string, summary: string, schema: z.ZodType) =>
    describeRoute({
      tags: ['Workflows'],
      summary,
      operationId,
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      'x-agent-read-opt-out':
        'Workflow administration and execution history are reserved for signed-in application users.',
      responses: {
        200: dataResponse(schema),
        ...apiErrorResponses,
      },
    });

  workflows.get(
    '/definitions',
    describeRoute({
      tags: ['Workflows'],
      summary: 'List registered workflow definitions',
      operationId: 'listWorkflowDefinitions',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      'x-agent-read-opt-out':
        'Workflow administration and execution history are reserved for signed-in application users.',
      responses: {
        200: listResponse(z.unknown()),
        ...apiErrorResponses,
      },
    }),
    async (context) => {
      await requireWorkflowRead(context.get('authz'));
      const groups = runtime.groups();
      const lifecycleNames = groups.flatMap((group) =>
        group.versions.map((version) => version.name),
      );
      const visibleByGroup = new Map(
        await Promise.all(
          groups.map(
            async (group) =>
              [
                group.key,
                await visibleRecords(context.get('authz'), group.key),
              ] as const,
          ),
        ),
      );
      const groupedRuns = lifecycleNames.length
        ? await connection.repository('lifecycleTransitions').groupBy({
            by: ['lifecycle', 'recordId'],
            filter: (filter) =>
              filter.or(
                lifecycleNames.map((name) =>
                  filter.string('lifecycle').eq(name),
                ),
              ),
            aggregate: (aggregate) => ({
              latestAt: aggregate.max('at'),
            }),
          })
        : [];
      const rows = groups.map((group) => {
        const visible = visibleByGroup.get(group.key) ?? new Map();
        const activity = groupedRuns.filter(
          (run) =>
            group.versions.some((version) => version.name === run.lifecycle) &&
            visible.has(String(run.recordId as string)),
        );
        const latestAt = activity
          .map((run) => run.latestAt)
          .filter(
            (at): at is string | Date =>
              typeof at === 'string' || at instanceof Date,
          )
          .map((at) => new Date(at).toISOString())
          .sort()
          .at(-1);
        return {
          key: group.key,
          latest: group.latest,
          versions: group.versions,
          description: runtime.describe(group.latest),
          executionCount: activity.length,
          latestAt: latestAt ?? null,
        };
      });
      return context.json({ data: rows, meta: { total: rows.length } });
    },
  );

  workflows.get(
    '/definitions/:key',
    described(
      'getWorkflowDefinition',
      'Get a registered workflow definition and diagram',
      z.unknown(),
    ),
    apiValidator('param', definitionParams),
    apiValidator('query', definitionQuery),
    async (context) => {
      await requireWorkflowRead(context.get('authz'));
      const { key } = context.req.valid('param');
      const { version } = context.req.valid('query');
      let group;
      try {
        group = runtime.group(key);
      } catch {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'WORKFLOW_NOT_FOUND',
          domain: 'workflows',
          message: 'Workflow not found.',
        });
      }
      const selected = version
        ? group.versions.find((item) => item.version === version)
        : group.versions.find((item) => item.name === group.latest);
      if (!selected) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'WORKFLOW_VERSION_NOT_FOUND',
          domain: 'workflows',
          message: 'Workflow version not found.',
        });
      }
      return context.json({
        data: {
          key: group.key,
          latest: group.latest,
          versions: group.versions,
          description: runtime.describe(selected.name),
          parameters: runtime.parameters(selected.name),
        },
      });
    },
  );

  workflows.get(
    '/executions',
    described(
      'listWorkflowExecutions',
      'List persisted workflow executions',
      z.array(z.unknown()),
    ),
    apiValidator('query', executionQuery),
    async (context) => {
      await requireWorkflowRead(context.get('authz'));
      const { page, pageSize, lifecycle, order } = context.req.valid('query');
      const groups = runtime
        .groups()
        .filter((group) => (lifecycle ? group.key === lifecycle : true));
      for (const group of groups) lifecycleRecordCollection(group.key);
      const visibleByGroup = new Map(
        await Promise.all(
          groups.map(
            async (group) =>
              [
                group.key,
                await visibleRecords(context.get('authz'), group.key),
              ] as const,
          ),
        ),
      );
      const names = groups.flatMap((group) =>
        group.versions.map((version) => version.name),
      );
      const groupedRuns = names.length
        ? await connection.repository('lifecycleTransitions').groupBy({
            by: ['lifecycle', 'recordId'],
            filter: (filter) =>
              filter.or(
                names.map((name) => filter.string('lifecycle').eq(name)),
              ),
            aggregate: (aggregate) => ({
              latestId: aggregate.max('id'),
              latestAt: aggregate.max('at'),
            }),
          })
        : [];
      const byVersion = new Map(
        groups.flatMap((group) =>
          group.versions.map((item) => [item.name, group] as const),
        ),
      );
      const sorted = groupedRuns
        .map((run) => ({
          ...run,
          group: byVersion.get(toStringValue(run.lifecycle)),
        }))
        .filter(
          (run) =>
            run.group &&
            run.latestId != null &&
            visibleByGroup.get(run.group.key)?.has(toStringValue(run.recordId)),
        )
        .sort((left, right) => {
          const byDate = toStringValue(left.latestAt).localeCompare(
            toStringValue(right.latestAt),
          );
          const ascending =
            byDate ||
            toStringValue(left.recordId).localeCompare(
              toStringValue(right.recordId),
            );
          return order === 'newest' ? -ascending : ascending;
        });
      const total = sorted.length;
      const selected = sorted.slice((page - 1) * pageSize, page * pageSize);
      const latestIds = selected.map((run) => toStringValue(run.latestId));
      const latestEntries = latestIds.length
        ? await connection.repository('lifecycleTransitions').findMany({
            filter: (filter) =>
              filter.or(latestIds.map((id) => filter.number('id').eq(id))),
            select: (select) =>
              select.fields(
                'id',
                'lifecycle',
                'recordId',
                'transition',
                'from',
                'to',
                'at',
              ),
          })
        : [];
      const entryById = new Map(
        latestEntries.map((entry) => [String(entry.id as string), entry]),
      );
      const rows = selected.flatMap((run) => {
        const entry = entryById.get(toStringValue(run.latestId));
        if (!entry || !run.group) return [];
        const businessRecord = visibleByGroup
          .get(run.group.key)
          ?.get(toStringValue(run.recordId));
        if (!businessRecord) return [];
        return [
          {
            id: `${run.group.key}:${run.recordId as string}`,
            lifecycle: run.group.key,
            definition: toStringValue(run.lifecycle),
            definitionVersion:
              run.group.versions.find((item) => item.name === run.lifecycle)
                ?.version ?? 1,
            recordId: toStringValue(run.recordId),
            recordLabel: recordLabel(run.group.key, businessRecord),
            state: entry.to,
            latestTransition: entry.transition,
            createdAt: new Date(toStringValue(run.latestAt)).toISOString(),
          },
        ];
      });
      return context.json({
        data: rows,
        meta: { page, pageSize, total },
      });
    },
  );

  workflows.get(
    '/executions/:lifecycle/:id',
    described(
      'getWorkflowExecution',
      'Get a workflow execution with history and effect outcomes',
      z.unknown(),
    ),
    apiValidator('param', executionParams),
    async (context) => {
      await requireWorkflowRead(context.get('authz'));
      const { lifecycle, id } = context.req.valid('param');
      const descriptor = lifecycleRecordCollection(lifecycle);
      const access = await context.get('authz').authorize({
        resource: {
          type: 'composite',
          id: descriptor.resourceId,
        },
        action: 'view',
      });
      const policies = access.conditions?.database;
      const policy = policies?.[descriptor.collection];
      if (access.effect === 'deny' || !policy) throw denied(access);
      const businessRecord = await connection
        .repository(descriptor.collection)
        .withPolicy(policy as never)
        .findOne({
          filter: { id },
          select: (select) => select.fields(...descriptor.fields),
        });
      if (!businessRecord) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'WORKFLOW_EXECUTION_NOT_FOUND',
          domain: 'workflows',
          message: 'Workflow execution not found.',
        });
      }
      try {
        const name = await runtime.boundLifecycle(lifecycle, id);
        const view = await runtime.view(name, id, {
          id: String(context.get('auth')?.user?.id ?? ''),
        });
        const history = await runtime.history(name, id);
        return context.json({
          data: {
            lifecycle,
            definition: name,
            description: runtime.describe(name),
            record: Object.fromEntries(
              descriptor.fields.map((field) => [
                field,
                (businessRecord as Record<string, unknown>)[field] ?? null,
              ]),
            ),
            state: view.state,
            version: view.version,
            transitions: history.transitions.map((entry) => ({
              id: entry.id,
              version: entry.version,
              at: entry.at,
              transition: entry.transition,
              from: entry.from,
              to: entry.to,
              actorId: entry.actorId,
            })),
            effects: history.effectRuns.map((run) => ({
              id: run.id,
              effect: run.effect,
              status: run.status,
              attempts: run.attempts,
              maxAttempts: run.maxAttempts,
              error: run.error,
            })),
          },
        });
      } catch (error) {
        throw lifecycleApiError(error);
      }
    },
  );

  workflows.post(
    '/executions/:lifecycle/:id/effectRuns/:runId/retry',
    describeRoute({
      tags: ['Workflows'],
      summary: 'Retry a failed workflow effect',
      operationId: 'retryWorkflowEffect',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      responses: {
        200: dataResponse(z.unknown()),
        ...apiErrorResponses,
        404: apiErrorResponse(404),
      },
    }),
    apiValidator('param', retryParams),
    apiValidator('json', retryBody),
    async (context) => {
      await requireWorkflowAdmin(context.get('authz'));
      const { lifecycle, id, runId } = context.req.valid('param');
      const descriptor = lifecycleRecordCollection(lifecycle);
      const access = await context.get('authz').authorize({
        resource: { type: 'composite', id: descriptor.resourceId },
        action: 'view',
      });
      const policy = access.conditions?.database?.[descriptor.collection];
      if (access.effect === 'deny' || !policy) throw denied(access);
      const visible = await connection
        .repository(descriptor.collection)
        .withPolicy(policy as never)
        .findOne({ filter: { id }, select: (select) => select.fields('id') });
      if (!visible) throw denied(access);
      const definition = await runtime.boundLifecycle(lifecycle, id);
      const runs = await runtime.listEffectRuns({
        lifecycle: definition,
        recordId: id,
        limit: 100,
      });
      if (!runs.some((run) => toStringValue(run.id) === runId)) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'WORKFLOW_EFFECT_NOT_FOUND',
          domain: 'workflows',
          message: 'Workflow effect not found.',
        });
      }
      const input = context.req.valid('json');
      const result = await runtime.retryRun(runId, input);
      return context.json({ data: result ?? null });
    },
  );

  workflows.onError((error, context) =>
    apiErrorHandler(lifecycleApiError(error), context),
  );

  const router = new Hono();
  router.route('/workflows', workflows);
  return router;
});
