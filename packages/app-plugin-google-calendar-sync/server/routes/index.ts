import {
  authenticationToken,
  type AuthEnv,
} from '@nocobase/app-plugin-authentication';
import type { AppPluginApplication } from '@nocobase/app-server/plugins';
import {
  ApiError,
  apiErrorHandler,
  apiErrorResponse,
  apiValidator,
  dataResponse,
  defineApiRoutes,
  describeRoute,
  emptyResponse,
  type AppApiRouteContribution,
} from '@nocobase/app-server/router';
import { Hono, type Context } from 'hono';
import { z } from 'zod';

import {
  GoogleCalendarSyncError,
  googleCalendarConfigToken,
  googleCalendarSyncServiceToken,
} from '../tokens.js';
import { webhookRateLimit } from './webhook-rate-limit.js';
import {
  AccountIdParam,
  AccountViewSchema,
  CalendarIdParam,
  CalendarViewSchema,
  CreateEventBody,
  CreateMappingBody,
  EventViewSchema,
  IdParam,
  ListEventsQuery,
  MappingViewSchema,
  OAuthCallbackQuery,
  OAuthStartQuery,
  ResolveMappingConflictBody,
  StatusViewSchema,
  SyncResultSchema,
  UpdateCalendarBody,
  UpdateEventBody,
  WebhookHeadersInput,
} from './schemas.js';

const DOMAIN = 'googleCalendarSync';

/** Maps the plugin's domain errors onto the standard API error body. */
function toApiError(error: GoogleCalendarSyncError): ApiError {
  const base = { reason: error.code, domain: DOMAIN, message: error.message };
  switch (error.code) {
    case 'ACCOUNT_NOT_FOUND':
    case 'CALENDAR_NOT_FOUND':
    case 'EVENT_NOT_FOUND':
    case 'MAPPING_NOT_FOUND':
    case 'TARGET_NOT_FOUND':
      return new ApiError({ status: 'NOT_FOUND', ...base });
    case 'OAUTH_STATE_INVALID':
      return new ApiError({ status: 'INVALID_ARGUMENT', ...base });
    case 'WEBHOOK_INVALID':
      return new ApiError({
        status: 'NOT_FOUND',
        reason: 'GOOGLE_CALENDAR_CHANNEL_NOT_FOUND',
        domain: DOMAIN,
        message: 'Unknown or invalid push channel.',
      });
    case 'CONFLICT':
      return new ApiError({ status: 'ABORTED', ...base });
    case 'READ_ONLY_CALENDAR':
    case 'READ_ONLY_EVENT':
    case 'CALENDAR_REQUIRED':
    case 'REAUTH_REQUIRED':
    case 'NOT_CONFIGURED':
    case 'ENCRYPTION_UNAVAILABLE':
    case 'ACCOUNT_NOT_CONNECTED':
      return new ApiError({ status: 'FAILED_PRECONDITION', ...base });
    case 'TARGET_TYPE_UNAVAILABLE':
      return new ApiError({ status: 'INVALID_ARGUMENT', ...base });
    default:
      return new ApiError({ status: 'UNAVAILABLE', ...base });
  }
}

function signedInId(c: Context<AuthEnv>): string {
  const id = c.get('auth')?.user?.id;
  if (!id) {
    throw new ApiError({
      status: 'UNAUTHENTICATED',
      reason: 'SIGN_IN_REQUIRED',
      domain: DOMAIN,
      message: 'Sign in required.',
    });
  }
  return String(id);
}

/** The application path before /api, so an OAuth redirect returns under the deployment base path. */
function applicationBase(url: string): string {
  const path = new URL(url).pathname;
  const index = path.indexOf('/api/');
  return index >= 0 ? path.slice(0, index) : '';
}

const authedErrors = {
  '401': apiErrorResponse(401),
  '500': apiErrorResponse(500),
};

export const apiRoutes: AppApiRouteContribution<AppPluginApplication> =
  defineApiRoutes(({ container }) => {
    const router = new Hono<AuthEnv>();
    const authentication = container.resolve(authenticationToken);
    const service = () => container.resolve(googleCalendarSyncServiceToken);
    const config = () => container.resolve(googleCalendarConfigToken);

    router.onError((error, c) => {
      if (error instanceof GoogleCalendarSyncError) {
        return apiErrorHandler(toApiError(error), c);
      }
      return apiErrorHandler(error, c);
    });

    // Browser-only OAuth callback: the one-time state row is its CSRF boundary.
    router.get(
      '/googleCalendarSync/oauth/callback',
      describeRoute({
        hide: true,
        tags: ['GoogleCalendarSync'],
        summary: 'Complete the Google OAuth code flow',
        operationId: 'googleCalendarSyncOAuthCallback',
        responses: {
          '302': {
            description: 'Redirects back to the Google Calendar settings.',
          },
          '500': apiErrorResponse(500),
        },
      }),
      apiValidator('query', OAuthCallbackQuery),
      async (c) => {
        const { code, state, error } = c.req.valid('query');
        const settings = `${applicationBase(c.req.url)}${config().settingsPath}`;
        if (error || !code || !state) {
          return c.redirect(
            `${settings}?googleCalendar=error&reason=${encodeURIComponent(
              error ?? 'OAUTH_CODE_MISSING',
            )}`,
          );
        }
        try {
          await service().completeAuthorization({ state, code });
          return c.redirect(`${settings}?googleCalendar=connected`);
        } catch (failure) {
          if (failure instanceof GoogleCalendarSyncError) {
            return c.redirect(
              `${settings}?googleCalendar=error&reason=${encodeURIComponent(
                failure.code,
              )}`,
            );
          }
          throw failure;
        }
      },
    );

    // Google's push endpoint: a public protocol boundary whose credential is
    // the per-channel token, checked against the persisted channel row.
    router.post(
      '/googleCalendarSync/webhook',
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Receive a Google Calendar push notification',
        operationId: 'googleCalendarSyncWebhook',
        security: [],
        responses: {
          '200': dataResponse(
            z.object({ accepted: z.boolean(), duplicate: z.boolean() }),
          ),
          '404': apiErrorResponse(404),
          '500': apiErrorResponse(500),
        },
      }),
      webhookRateLimit(config()),
      apiValidator('header', WebhookHeadersInput),
      async (c) => {
        const headers = c.req.valid('header');
        const result = await service().handleWebhook({
          channelId: headers['x-goog-channel-id'],
          resourceId: headers['x-goog-resource-id'],
          channelToken: headers['x-goog-channel-token'],
          resourceState: headers['x-goog-resource-state'],
          messageNumber: headers['x-goog-message-number'],
        });
        return c.json({
          data: { accepted: true, duplicate: result.duplicate },
        });
      },
    );

    router.get(
      '/googleCalendarSync/status',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Get Google Calendar sync status',
        operationId: 'googleCalendarSyncGetStatus',
        responses: {
          '200': dataResponse(StatusViewSchema),
          ...authedErrors,
        },
      }),
      async (c) => c.json({ data: await service().status(signedInId(c)) }),
    );

    router.get(
      '/googleCalendarSync/accounts',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'List connected Google accounts',
        operationId: 'googleCalendarSyncListAccounts',
        responses: {
          '200': dataResponse(z.array(AccountViewSchema)),
          ...authedErrors,
        },
      }),
      async (c) =>
        c.json({ data: await service().listAccounts(signedInId(c)) }),
    );

    router.post(
      '/googleCalendarSync/oauth/start',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Start the Google OAuth code flow',
        operationId: 'googleCalendarSyncStartOAuth',
        responses: {
          '200': dataResponse(z.object({ authorizationUrl: z.string() })),
          '400': apiErrorResponse(400),
          ...authedErrors,
        },
      }),
      apiValidator('query', OAuthStartQuery),
      async (c) => {
        const { accountId } = c.req.valid('query');
        const result = await service().startAuthorization({
          userId: signedInId(c),
          ...(accountId ? { accountId } : {}),
        });
        return c.json({
          data: { authorizationUrl: result.authorizationUrl },
        });
      },
    );

    router.post(
      '/googleCalendarSync/accounts/:accountId/disconnect',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Disconnect a Google account',
        operationId: 'googleCalendarSyncDisconnectAccount',
        responses: {
          '204': emptyResponse(),
          '404': apiErrorResponse(404),
          ...authedErrors,
        },
      }),
      apiValidator('param', AccountIdParam),
      async (c) => {
        const { accountId } = c.req.valid('param');
        await service().disconnect(signedInId(c), accountId);
        return c.body(null, 204);
      },
    );

    router.get(
      '/googleCalendarSync/calendars',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'List Google calendars',
        operationId: 'googleCalendarSyncListCalendars',
        responses: {
          '200': dataResponse(z.array(CalendarViewSchema)),
          ...authedErrors,
        },
      }),
      async (c) =>
        c.json({ data: await service().listCalendars(signedInId(c)) }),
    );

    router.patch(
      '/googleCalendarSync/calendars/:calendarId',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Change a calendar selection',
        operationId: 'googleCalendarSyncUpdateCalendar',
        responses: {
          '200': dataResponse(CalendarViewSchema),
          '400': apiErrorResponse(400),
          '404': apiErrorResponse(404),
          ...authedErrors,
        },
      }),
      apiValidator('param', CalendarIdParam),
      apiValidator('json', UpdateCalendarBody),
      async (c) => {
        const { calendarId } = c.req.valid('param');
        return c.json({
          data: await service().updateCalendar(
            signedInId(c),
            calendarId,
            c.req.valid('json'),
          ),
        });
      },
    );

    router.post(
      '/googleCalendarSync/calendars/:calendarId/sync',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Synchronize one calendar now',
        operationId: 'googleCalendarSyncSyncCalendar',
        responses: {
          '200': dataResponse(SyncResultSchema),
          '404': apiErrorResponse(404),
          '503': apiErrorResponse(503),
          ...authedErrors,
        },
      }),
      apiValidator('param', CalendarIdParam),
      async (c) => {
        const { calendarId } = c.req.valid('param');
        return c.json({
          data: await service().syncCalendar(signedInId(c), calendarId),
        });
      },
    );

    router.get(
      '/googleCalendarSync/events',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'List mirrored Google events',
        operationId: 'googleCalendarSyncListEvents',
        responses: {
          '200': dataResponse(z.array(EventViewSchema)),
          ...authedErrors,
        },
      }),
      apiValidator('query', ListEventsQuery),
      async (c) =>
        c.json({
          data: await service().listEvents(signedInId(c), c.req.valid('query')),
        }),
    );

    router.post(
      '/googleCalendarSync/events',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Create a Google event',
        operationId: 'googleCalendarSyncCreateEvent',
        responses: {
          '200': dataResponse(EventViewSchema),
          '400': apiErrorResponse(400),
          '404': apiErrorResponse(404),
          ...authedErrors,
        },
      }),
      apiValidator('json', CreateEventBody),
      async (c) => {
        const idempotencyKey = c.req.header('idempotency-key');
        return c.json({
          data: await service().createEvent(
            signedInId(c),
            c.req.valid('json'),
            idempotencyKey,
          ),
        });
      },
    );

    router.patch(
      '/googleCalendarSync/events/:id',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Update a mirrored Google event',
        operationId: 'googleCalendarSyncUpdateEvent',
        responses: {
          '200': dataResponse(EventViewSchema),
          '400': apiErrorResponse(400),
          '404': apiErrorResponse(404),
          '409': apiErrorResponse(409),
          ...authedErrors,
        },
      }),
      apiValidator('param', IdParam),
      apiValidator('json', UpdateEventBody),
      async (c) => {
        const { id } = c.req.valid('param');
        return c.json({
          data: await service().updateEvent(
            signedInId(c),
            id,
            c.req.valid('json'),
          ),
        });
      },
    );

    router.delete(
      '/googleCalendarSync/events/:id',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Delete a Google event',
        operationId: 'googleCalendarSyncDeleteEvent',
        responses: {
          '204': emptyResponse(),
          '404': apiErrorResponse(404),
          ...authedErrors,
        },
      }),
      apiValidator('param', IdParam),
      async (c) => {
        await service().deleteEvent(signedInId(c), c.req.valid('param').id);
        return c.body(null, 204);
      },
    );

    router.post(
      '/googleCalendarSync/tasks/:id/publish',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Publish a CRM task to Google Calendar',
        operationId: 'googleCalendarSyncPublishTask',
        responses: {
          '200': dataResponse(MappingViewSchema),
          '400': apiErrorResponse(400),
          '404': apiErrorResponse(404),
          '409': apiErrorResponse(409),
          ...authedErrors,
        },
      }),
      apiValidator('param', IdParam),
      async (c) =>
        c.json({
          data: await service().publishTask(
            signedInId(c),
            c.req.valid('param').id,
          ),
        }),
    );

    router.post(
      '/googleCalendarSync/mappings',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Map a Google event to a CRM task',
        operationId: 'googleCalendarSyncCreateMapping',
        responses: {
          '200': dataResponse(MappingViewSchema),
          '400': apiErrorResponse(400),
          '404': apiErrorResponse(404),
          ...authedErrors,
        },
      }),
      apiValidator('json', CreateMappingBody),
      async (c) =>
        c.json({
          data: await service().createMapping(
            signedInId(c),
            c.req.valid('json'),
          ),
        }),
    );

    router.delete(
      '/googleCalendarSync/mappings/:id',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Remove an event mapping',
        operationId: 'googleCalendarSyncDeleteMapping',
        responses: {
          '204': emptyResponse(),
          '404': apiErrorResponse(404),
          ...authedErrors,
        },
      }),
      apiValidator('param', IdParam),
      async (c) => {
        await service().deleteMapping(signedInId(c), c.req.valid('param').id);
        return c.body(null, 204);
      },
    );

    router.post(
      '/googleCalendarSync/mappings/:id/push',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Push a mapped task into its Google event',
        operationId: 'googleCalendarSyncPushMapping',
        responses: {
          '200': dataResponse(MappingViewSchema),
          '404': apiErrorResponse(404),
          '409': apiErrorResponse(409),
          ...authedErrors,
        },
      }),
      apiValidator('param', IdParam),
      async (c) =>
        c.json({
          data: await service().pushMapping(
            signedInId(c),
            c.req.valid('param').id,
          ),
        }),
    );

    router.post(
      '/googleCalendarSync/mappings/:id/resolve',
      authentication.required(),
      describeRoute({
        tags: ['GoogleCalendarSync'],
        summary: 'Resolve a mapping conflict',
        operationId: 'googleCalendarSyncResolveMappingConflict',
        responses: {
          '200': dataResponse(MappingViewSchema),
          '400': apiErrorResponse(400),
          '404': apiErrorResponse(404),
          '409': apiErrorResponse(409),
          ...authedErrors,
        },
      }),
      apiValidator('param', IdParam),
      apiValidator('json', ResolveMappingConflictBody),
      async (c) => {
        const { id } = c.req.valid('param');
        return c.json({
          data: await service().resolveMappingConflict(
            signedInId(c),
            id,
            c.req.valid('json').resolution,
          ),
        });
      },
    );

    return new Hono().route('/', router);
  });

const routes: readonly AppApiRouteContribution<AppPluginApplication>[] = [
  apiRoutes,
];

export default routes;
