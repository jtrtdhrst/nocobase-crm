import {
  authenticationToken,
  type AuthEnv,
} from '@nocobase/app-plugin-authentication';
import {
  authorizationToken,
  type AuthorizationEnv,
} from '@nocobase/app-plugin-authorization';
import { settingsGuard } from '@nocobase/app-plugin-authorization/server/route-kit';
import type { AppPluginApplication } from '@nocobase/app-server/plugins';
import {
  ApiError,
  apiErrorHandler,
  apiErrorResponses,
  apiValidator,
  dataResponse,
  defineApiRoutes,
  describeRoute,
  type AppApiRouteContribution,
} from '@nocobase/app-server/router';
import { Hono } from 'hono';
import { z } from 'zod';

import {
  PrivacyGuardDeniedError,
  aiDataPrivacyGuardServiceToken,
  AI_PRIVACY_GUARD_SETTINGS_ID,
} from '../tokens.js';

const PolicyInput = z.strictObject({
  collection: z.string().trim().min(1).max(128),
  field: z.string().trim().min(1).max(256),
  action: z.enum(['ALLOW', 'OMIT', 'REDACT', 'PARTIAL_MASK']),
  agentId: z.string().max(128).nullable().optional(),
  toolId: z.string().max(128).nullable().optional(),
  maskSuffix: z.number().int().min(0).max(64).nullable().optional(),
  enabled: z.boolean().optional(),
});

const PolicyUpdate = PolicyInput.partial().refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one field to update.',
);

const TestInput = z.strictObject({
  collection: z.string().trim().min(1).max(128),
  records: z.array(z.record(z.string(), z.unknown())).min(1).max(20),
});

const IdParam = z.object({ id: z.coerce.number().int().positive() });

const AuditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const apiRoutes: AppApiRouteContribution<AppPluginApplication> =
  defineApiRoutes(({ container }) => {
    const router = new Hono<AuthEnv & AuthorizationEnv>();
    const authentication = container.resolve(authenticationToken);
    const authorization = container.resolve(authorizationToken);
    const guard = () => container.resolve(aiDataPrivacyGuardServiceToken);
    router.onError(apiErrorHandler);
    router.use(
      '/aiPrivacyGuard/*',
      authentication.required(),
      authorization.middleware(),
    );

    const allowed = (action: 'read' | 'configure') =>
      settingsGuard(AI_PRIVACY_GUARD_SETTINGS_ID, action);

    const denied = (error: unknown): never => {
      if (error instanceof PrivacyGuardDeniedError) {
        throw new ApiError({
          status: 'PERMISSION_DENIED',
          reason: 'AI_PRIVACY_DENIED',
          domain: 'aiPrivacyGuard',
          message: 'AI privacy guard denied this request.',
        });
      }
      throw error;
    };

    router.get(
      '/aiPrivacyGuard/policies',
      allowed('read'),
      describeRoute({
        tags: ['AI privacy guard'],
        summary: 'List AI field-disclosure policies',
        operationId: 'aiPrivacyGuardListPolicies',
        responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
      }),
      async (c) => c.json({ data: await guard().listPolicies() }),
    );

    router.post(
      '/aiPrivacyGuard/policies',
      allowed('configure'),
      describeRoute({
        tags: ['AI privacy guard'],
        summary: 'Create an AI field-disclosure policy',
        operationId: 'aiPrivacyGuardCreatePolicy',
        responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
      }),
      apiValidator('json', PolicyInput),
      async (c) => {
        try {
          return c.json({
            data: await guard().createPolicy(c.req.valid('json')),
          });
        } catch (error) {
          return denied(error);
        }
      },
    );

    router.put(
      '/aiPrivacyGuard/policies/:id',
      allowed('configure'),
      describeRoute({
        tags: ['AI privacy guard'],
        summary: 'Update an AI field-disclosure policy',
        operationId: 'aiPrivacyGuardUpdatePolicy',
        responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
      }),
      apiValidator('param', IdParam),
      apiValidator('json', PolicyUpdate),
      async (c) => {
        try {
          const { id } = c.req.valid('param');
          return c.json({
            data: await guard().updatePolicy(id, c.req.valid('json')),
          });
        } catch (error) {
          return denied(error);
        }
      },
    );

    router.delete(
      '/aiPrivacyGuard/policies/:id',
      allowed('configure'),
      describeRoute({
        tags: ['AI privacy guard'],
        summary: 'Delete an AI field-disclosure policy',
        operationId: 'aiPrivacyGuardDeletePolicy',
        responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
      }),
      apiValidator('param', IdParam),
      async (c) => {
        const { id } = c.req.valid('param');
        await guard().deletePolicy(id);
        return c.json({ data: { id } });
      },
    );

    router.get(
      '/aiPrivacyGuard/auditEvents',
      allowed('read'),
      describeRoute({
        tags: ['AI privacy guard'],
        summary: 'List redacted AI privacy audit events',
        operationId: 'aiPrivacyGuardListAuditEvents',
        responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
      }),
      apiValidator('query', AuditQuery),
      async (c) => {
        const { limit } = c.req.valid('query');
        return c.json({ data: await guard().listAuditEvents(limit) });
      },
    );

    router.post(
      '/aiPrivacyGuard/testSanitize',
      allowed('read'),
      describeRoute({
        tags: ['AI privacy guard'],
        summary: 'Test AI sanitization against synthetic records',
        operationId: 'aiPrivacyGuardTestSanitize',
        responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
      }),
      apiValidator('json', TestInput),
      async (c) => {
        const { collection, records } = c.req.valid('json');
        try {
          const actor = c.get('auth');
          const result = await guard().sanitizeRecords({
            collection,
            records,
            context: {
              actorUserId: String(actor?.user?.id ?? ''),
              toolId: 'testSanitize',
              correlationId: crypto.randomUUID(),
            },
          });
          // Forward only records; keep summary/correlationId server-side.
          return c.json({ data: { records: result.records } });
        } catch (error) {
          return denied(error);
        }
      },
    );

    return new Hono().route('/', router);
  });

const routes: readonly AppApiRouteContribution<AppPluginApplication>[] = [
  apiRoutes,
];

export default routes;
