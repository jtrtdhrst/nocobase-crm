import { z } from 'zod';

import type {
  GoogleCalendarAccountView,
  GoogleCalendarEventView,
  GoogleCalendarMappingView,
  GoogleCalendarStatusView,
  GoogleCalendarView,
} from '../tokens.js';

export const MappingViewSchema: z.ZodType<GoogleCalendarMappingView> = z
  .object({
    id: z.string(),
    eventId: z.string(),
    targetType: z.enum(['crmTask', 'scheduleBlock']),
    targetId: z.string(),
    targetLabel: z.string().nullable(),
    syncDirection: z.string(),
    conflictState: z.string(),
    conflictPayload: z.record(z.string(), z.unknown()).nullable(),
    localVersion: z.string(),
    providerEtag: z.string().nullable(),
  })
  .meta({ ref: 'GoogleCalendarMapping' });

export const AccountViewSchema: z.ZodType<GoogleCalendarAccountView> = z
  .object({
    id: z.string(),
    email: z.string(),
    status: z.string(),
    grantedScopes: z.array(z.string()),
    lastErrorCode: z.string().nullable(),
    calendarCount: z.number(),
  })
  .meta({ ref: 'GoogleCalendarAccount' });

export const CalendarViewSchema: z.ZodType<GoogleCalendarView> = z
  .object({
    id: z.string(),
    accountId: z.string(),
    accountEmail: z.string(),
    summary: z.string().nullable(),
    timeZone: z.string().nullable(),
    accessRole: z.string(),
    selected: z.boolean(),
    enabled: z.boolean(),
    defaultWritable: z.boolean(),
    syncStatus: z.string(),
    lastSyncAt: z.string().nullable(),
    lastError: z.string().nullable(),
    watchExpiresAt: z.string().nullable(),
    retryCount: z.number(),
    nextRetryAt: z.string().nullable(),
  })
  .meta({ ref: 'GoogleCalendar' });

export const EventViewSchema: z.ZodType<GoogleCalendarEventView> = z
  .object({
    id: z.string(),
    calendarId: z.string(),
    providerEventId: z.string(),
    providerStatus: z.string(),
    providerEtag: z.string().nullable(),
    summary: z.string().nullable(),
    description: z.string().nullable(),
    location: z.string().nullable(),
    start: z.string().nullable(),
    end: z.string().nullable(),
    allDay: z.boolean(),
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
    timeZone: z.string().nullable(),
    deleted: z.boolean(),
    visibility: z.string().nullable(),
    transparency: z.string().nullable(),
    updatedAt: z.string().nullable(),
    mappings: z.array(MappingViewSchema),
  })
  .meta({ ref: 'GoogleCalendarEvent' });

export const StatusViewSchema: z.ZodType<GoogleCalendarStatusView> = z
  .object({
    configured: z.boolean(),
    accounts: z.number(),
    calendars: z.number(),
    enabledCalendars: z.number(),
    pendingCalendars: z.number(),
    errorCalendars: z.number(),
    activeWatches: z.number(),
    lastSyncAt: z.string().nullable(),
  })
  .meta({ ref: 'GoogleCalendarStatus' });

const oauthStartSchema = z.object({ authorizationUrl: z.string() });
export const OAuthStartSchema: z.ZodType<
  z.output<typeof oauthStartSchema>,
  z.input<typeof oauthStartSchema>
> = oauthStartSchema;

const syncResultSchema = z.object({
  applied: z.number(),
  mode: z.enum(['full', 'incremental']),
});
export const SyncResultSchema: z.ZodType<
  z.output<typeof syncResultSchema>,
  z.input<typeof syncResultSchema>
> = syncResultSchema;

const updateCalendarBody = z
  .strictObject({
    selected: z.boolean().optional(),
    enabled: z.boolean().optional(),
    defaultWritable: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field.',
  });
export const UpdateCalendarBody: z.ZodType<
  z.output<typeof updateCalendarBody>,
  z.input<typeof updateCalendarBody>
> = updateCalendarBody;

const createEventBody = z.strictObject({
  calendarId: z.string().min(1).max(64),
  summary: z.string().trim().min(1).max(255),
  description: z.string().max(8000).nullable().optional(),
  location: z.string().max(500).nullable().optional(),
  start: z.iso.datetime(),
  end: z.iso.datetime(),
  timeZone: z.string().max(64).nullable().optional(),
  attendees: z.array(z.email().max(255)).max(100).optional(),
  visibility: z.enum(['default', 'public', 'private']).optional(),
  transparency: z.enum(['opaque', 'transparent']).optional(),
  taskId: z.string().max(64).nullable().optional(),
});
export const CreateEventBody: z.ZodType<
  z.output<typeof createEventBody>,
  z.input<typeof createEventBody>
> = createEventBody;

const updateEventBody = z
  .strictObject({
    summary: z.string().trim().min(1).max(255).optional(),
    description: z.string().max(8000).nullable().optional(),
    location: z.string().max(500).nullable().optional(),
    start: z.iso.datetime().optional(),
    end: z.iso.datetime().optional(),
    timeZone: z.string().max(64).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field.',
  });
export const UpdateEventBody: z.ZodType<
  z.output<typeof updateEventBody>,
  z.input<typeof updateEventBody>
> = updateEventBody;

const listEventsQuery = z.object({
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  includeDeleted: z.stringbool().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
export const ListEventsQuery: z.ZodType<
  z.output<typeof listEventsQuery>,
  z.input<typeof listEventsQuery>
> = listEventsQuery;

const createMappingBody = z.strictObject({
  eventId: z.string().min(1).max(64),
  targetType: z.enum(['crmTask', 'scheduleBlock']),
  targetId: z.string().min(1).max(64),
});
export const CreateMappingBody: z.ZodType<
  z.output<typeof createMappingBody>,
  z.input<typeof createMappingBody>
> = createMappingBody;

const resolveMappingConflictBody = z.strictObject({
  resolution: z.enum(['acceptProvider', 'dismiss']),
});
export const ResolveMappingConflictBody: z.ZodType<
  z.output<typeof resolveMappingConflictBody>,
  z.input<typeof resolveMappingConflictBody>
> = resolveMappingConflictBody;

const idParam = z.object({ id: z.string().min(1).max(64) });
export const IdParam: z.ZodType<
  z.output<typeof idParam>,
  z.input<typeof idParam>
> = idParam;

const calendarIdParam = z.object({
  calendarId: z.string().min(1).max(64),
});
export const CalendarIdParam: z.ZodType<
  z.output<typeof calendarIdParam>,
  z.input<typeof calendarIdParam>
> = calendarIdParam;

const accountIdParam = z.object({
  accountId: z.string().min(1).max(64),
});
export const AccountIdParam: z.ZodType<
  z.output<typeof accountIdParam>,
  z.input<typeof accountIdParam>
> = accountIdParam;

const oauthStartQuery = z.object({
  accountId: z.string().min(1).max(64).optional(),
});
export const OAuthStartQuery: z.ZodType<
  z.output<typeof oauthStartQuery>,
  z.input<typeof oauthStartQuery>
> = oauthStartQuery;

const oauthCallbackQuery = z.object({
  code: z.string().min(1).max(4096).optional(),
  state: z.string().min(1).max(512).optional(),
  error: z.string().max(255).optional(),
});
export const OAuthCallbackQuery: z.ZodType<
  z.output<typeof oauthCallbackQuery>,
  z.input<typeof oauthCallbackQuery>
> = oauthCallbackQuery;

const webhookHeadersInput = z.object({
  'x-goog-channel-id': z.string().max(255).optional(),
  'x-goog-resource-id': z.string().max(255).optional(),
  'x-goog-channel-token': z.string().max(1024).optional(),
  'x-goog-resource-state': z.string().max(32).optional(),
  'x-goog-message-number': z.string().max(32).optional(),
});
export const WebhookHeadersInput: z.ZodType<
  z.output<typeof webhookHeadersInput>,
  z.input<typeof webhookHeadersInput>
> = webhookHeadersInput;
