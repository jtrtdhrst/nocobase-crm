import { createHash, randomUUID } from 'node:crypto';

import type { DatabaseManager } from '@nocobase/db';

import {
  GoogleCalendarSyncError,
  type CalendarMappingTargetAdapter,
  type Clock,
  type CreateEventInput,
  type CreateMappingInput,
  type GoogleCalendarMappingView,
  type MappingConflictResolution,
  type UpdateEventInput,
} from '../tokens.js';
import type { GoogleCalendarClient, GoogleEvent } from './google-client.js';
import { GoogleApiError } from './google-client.js';
import {
  mergeGoogleEventPatch,
  mirrorToGoogleEvent,
  normalizeGoogleEvent,
  toGoogleEvent,
} from './event-normalizer.js';
import type { GoogleOAuthService } from './oauth.js';
import {
  asDate,
  dbId,
  type AccountRow,
  type CalendarRow,
  type EventRow,
  type MappingRow,
} from './rows.js';
import { toMappingView } from './views.js';

export interface GoogleCalendarMappingServiceDeps {
  database: DatabaseManager;
  client: GoogleCalendarClient;
  oauth: GoogleOAuthService;
  clock: Clock;
}

const writable = (calendar: CalendarRow): boolean =>
  calendar.accessRole === 'owner' || calendar.accessRole === 'writer';

const keyHash = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 32);

/**
 * Owns explicit provider-event to domain-object mappings and the writes that
 * cross the boundary. A mapping is the only thing allowed to relate a Google
 * event to a CRM task; a task id is never a Google event id.
 */
export class GoogleCalendarMappingService {
  private readonly adapters = new Map<string, CalendarMappingTargetAdapter>();

  public constructor(private readonly deps: GoogleCalendarMappingServiceDeps) {}

  public registerAdapter(adapter: CalendarMappingTargetAdapter): void {
    this.adapters.set(adapter.targetType, adapter);
  }

  private get events() {
    return this.deps.database.repository<EventRow>('googleCalendarEvents');
  }

  private get mappings() {
    return this.deps.database.repository<MappingRow>(
      'googleCalendarEventMappings',
    );
  }

  private get calendars() {
    return this.deps.database.repository<CalendarRow>(
      'googleCalendarCalendars',
    );
  }

  private get accounts() {
    return this.deps.database.repository<AccountRow>('googleCalendarAccounts');
  }

  /** Applies a pulled provider change to every mapped target. */
  public async applyProviderEvent(event: EventRow): Promise<void> {
    const mappings = await this.mappings.findMany({
      filter: { eventId: dbId(event.id) },
      limit: 100,
    });
    const now = this.deps.clock();
    for (const mapping of mappings) {
      const adapter = this.adapters.get(mapping.targetType);
      if (!adapter) continue;
      if (mapping.providerEtag === event.providerEtag) continue;
      if (!(await adapter.exists(mapping.targetId))) {
        await this.mappings.updateOne({
          filter: { id: dbId(mapping.id) },
          values: {
            conflictState: 'targetMissing',
            providerEtag: event.providerEtag,
            updatedAt: now,
          },
        });
        continue;
      }
      if (event.deleted) {
        // A deleted Google event is a tombstone: the CRM task stays.
        await this.mappings.updateOne({
          filter: { id: dbId(mapping.id) },
          values: {
            conflictState: 'providerDeleted',
            providerEtag: event.providerEtag,
            syncDirection: 'pull',
            updatedAt: now,
          },
        });
        continue;
      }
      const localVersion = await adapter.version(mapping.targetId);
      if (localVersion !== mapping.localVersion) {
        await this.mappings.updateOne({
          filter: { id: dbId(mapping.id) },
          values: {
            conflictState: 'pending',
            conflictPayload: {
              provider: {
                summary: event.summary,
                description: event.description,
                startAt: asDate(event.startAt)?.toISOString() ?? null,
                endAt: asDate(event.endAt)?.toISOString() ?? null,
                etag: event.providerEtag,
              },
              localVersion,
              detectedAt: now.toISOString(),
            },
            updatedAt: now,
          },
        });
        continue;
      }
      await adapter.applyProviderEvent(mapping.targetId, {
        summary: event.summary,
        description: event.description,
        startAt: asDate(event.startAt),
        endAt: asDate(event.endAt),
      });
      await this.mappings.updateOne({
        filter: { id: dbId(mapping.id) },
        values: {
          providerEtag: event.providerEtag,
          localVersion: await adapter.version(mapping.targetId),
          syncDirection: 'pull',
          updatedAt: now,
        },
      });
    }
  }

  public async mappingViewsForEvent(
    eventId: number | string,
  ): Promise<GoogleCalendarMappingView[]> {
    const mappings = await this.mappings.findMany({
      filter: { eventId: dbId(eventId) },
      limit: 100,
    });
    const views: GoogleCalendarMappingView[] = [];
    for (const mapping of mappings) {
      const adapter = this.adapters.get(mapping.targetType);
      views.push(
        toMappingView(
          mapping,
          adapter ? await adapter.label(mapping.targetId) : null,
        ),
      );
    }
    return views;
  }

  public async createMapping(
    userId: string,
    input: CreateMappingInput,
  ): Promise<GoogleCalendarMappingView> {
    const event = await this.loadOwnedEvent(userId, input.eventId);
    const adapter = this.adapters.get(input.targetType);
    if (!adapter) {
      throw new GoogleCalendarSyncError(
        'TARGET_TYPE_UNAVAILABLE',
        `Mapping target ${input.targetType} is not available in this application.`,
      );
    }
    if (!(await adapter.ownedBy(input.targetId, userId))) {
      throw new GoogleCalendarSyncError(
        'TARGET_NOT_FOUND',
        'Mapping target not found.',
      );
    }
    const existing = await this.mappings.findOne({
      filter: {
        eventId: dbId(event.id),
        targetType: input.targetType,
        targetId: input.targetId,
      },
    });
    if (existing) {
      return toMappingView(existing, await adapter.label(existing.targetId));
    }
    const now = this.deps.clock();
    const created = await this.mappings.createOne({
      values: {
        userId,
        eventId: dbId(event.id),
        targetType: input.targetType,
        targetId: input.targetId,
        localKey: randomUUID(),
        providerEventId: event.providerEventId,
        providerEtag: event.providerEtag,
        localVersion: await adapter.version(input.targetId),
        syncDirection: 'pull',
        conflictState: 'none',
        conflictPayload: null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return toMappingView(created.record, await adapter.label(input.targetId));
  }

  public async deleteMapping(userId: string, mappingId: string): Promise<void> {
    const mapping = await this.mappings.findOne({
      filter: { id: dbId(mappingId) },
    });
    if (!mapping || mapping.userId !== userId) {
      throw new GoogleCalendarSyncError(
        'MAPPING_NOT_FOUND',
        'Mapping not found.',
      );
    }
    await this.mappings.deleteOne({ filter: { id: dbId(mapping.id) } });
  }

  /**
   * Settles a pending conflict: `acceptProvider` applies Google's version to
   * the mapped task, `dismiss` keeps the local one. Both clear the conflict so
   * the next sync starts from a fresh version.
   */
  public async resolveMappingConflict(
    userId: string,
    mappingId: string,
    resolution: MappingConflictResolution,
  ): Promise<GoogleCalendarMappingView> {
    const mapping = await this.mappings.findOne({
      filter: { id: dbId(mappingId) },
    });
    if (!mapping || mapping.userId !== userId) {
      throw new GoogleCalendarSyncError(
        'MAPPING_NOT_FOUND',
        'Mapping not found.',
      );
    }
    if (mapping.conflictState !== 'pending') {
      throw new GoogleCalendarSyncError(
        'CONFLICT',
        'This mapping has no pending conflict.',
      );
    }
    const adapter = this.adapters.get(mapping.targetType);
    if (!adapter || !(await adapter.exists(mapping.targetId))) {
      throw new GoogleCalendarSyncError(
        'TARGET_NOT_FOUND',
        'The mapped record no longer exists.',
      );
    }
    const event = await this.events.findOne({
      filter: { id: dbId(mapping.eventId) },
    });
    if (!event) {
      throw new GoogleCalendarSyncError('EVENT_NOT_FOUND', 'Event not found.');
    }
    const now = this.deps.clock();
    if (resolution === 'acceptProvider') {
      await adapter.applyProviderEvent(mapping.targetId, {
        summary: event.summary,
        description: event.description,
        startAt: asDate(event.startAt),
        endAt: asDate(event.endAt),
      });
    }
    const updated = await this.mappings.updateOne({
      filter: { id: dbId(mapping.id) },
      values: {
        conflictState: 'none',
        conflictPayload: null,
        localVersion: await adapter.version(mapping.targetId),
        ...(resolution === 'acceptProvider'
          ? { syncDirection: 'pull', providerEtag: event.providerEtag }
          : {}),
        updatedAt: now,
      },
    });
    return toMappingView(updated.record, await adapter.label(mapping.targetId));
  }

  /** Creates the Google event for a task, or pushes the task into its mapped event. */
  public async publishTask(
    userId: string,
    taskId: string,
  ): Promise<GoogleCalendarMappingView> {
    const adapter = this.adapters.get('crmTask');
    if (!adapter) {
      throw new GoogleCalendarSyncError(
        'TARGET_TYPE_UNAVAILABLE',
        'Task mapping is not available.',
      );
    }
    if (!(await adapter.ownedBy(taskId, userId))) {
      throw new GoogleCalendarSyncError('TARGET_NOT_FOUND', 'Task not found.');
    }
    const mapping = await this.mappings.findOne({
      filter: { userId, targetType: 'crmTask', targetId: taskId },
    });
    if (mapping) return this.pushMappingRow(mapping);

    const payload = await adapter.toProviderEvent(taskId);
    if (!payload) {
      throw new GoogleCalendarSyncError('TARGET_NOT_FOUND', 'Task not found.');
    }
    const calendar = await this.requireWritableCalendar(userId);
    const account = await this.requireAccount(calendar.accountId);
    const accessToken = await this.deps.oauth.accessToken(account);
    const localKey = randomUUID();
    const provider = await this.deps.client.insertEvent(
      accessToken,
      calendar.providerCalendarId,
      toGoogleEvent({
        ...payload,
        extendedProperties: { private: { appMappingKey: localKey } },
      }),
    );
    if (!provider.id) {
      throw new GoogleCalendarSyncError(
        'PROVIDER_ERROR',
        'Google did not return the created event.',
      );
    }
    const stored = await this.storeProviderEvent(
      calendar,
      provider as GoogleEvent & { id: string },
      'push',
    );
    const now = this.deps.clock();
    const created = await this.mappings.createOne({
      values: {
        userId,
        eventId: dbId(stored.id),
        targetType: 'crmTask',
        targetId: taskId,
        localKey,
        providerEventId: stored.providerEventId,
        providerEtag: stored.providerEtag,
        localVersion: await adapter.version(taskId),
        syncDirection: 'push',
        conflictState: 'none',
        conflictPayload: null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return toMappingView(created.record, await adapter.label(taskId));
  }

  public async pushMapping(
    userId: string,
    mappingId: string,
  ): Promise<GoogleCalendarMappingView> {
    const mapping = await this.mappings.findOne({
      filter: { id: dbId(mappingId) },
    });
    if (!mapping || mapping.userId !== userId) {
      throw new GoogleCalendarSyncError(
        'MAPPING_NOT_FOUND',
        'Mapping not found.',
      );
    }
    return this.pushMappingRow(mapping);
  }

  private async pushMappingRow(
    mapping: MappingRow,
  ): Promise<GoogleCalendarMappingView> {
    const adapter = this.adapters.get(mapping.targetType);
    if (!adapter) {
      throw new GoogleCalendarSyncError(
        'TARGET_TYPE_UNAVAILABLE',
        'Mapping target is not available.',
      );
    }
    const event = await this.events.findOne({
      filter: { id: dbId(mapping.eventId) },
    });
    if (!event) {
      throw new GoogleCalendarSyncError('EVENT_NOT_FOUND', 'Event not found.');
    }
    const { calendar, account } = await this.loadContext(event);
    if (!writable(calendar)) {
      throw new GoogleCalendarSyncError(
        'READ_ONLY_CALENDAR',
        'This calendar is read-only.',
      );
    }
    const payload = await adapter.toProviderEvent(mapping.targetId);
    if (!payload) {
      throw new GoogleCalendarSyncError(
        'TARGET_NOT_FOUND',
        'Mapping target not found.',
      );
    }
    const accessToken = await this.deps.oauth.accessToken(account);
    const now = this.deps.clock();
    let provider: GoogleEvent;
    try {
      if (mapping.providerEventId) {
        provider = await this.deps.client.patchEvent(
          accessToken,
          calendar.providerCalendarId,
          mapping.providerEventId,
          toGoogleEvent(payload),
          mapping.providerEtag ?? undefined,
        );
      } else {
        const found = await this.deps.client.listEvents(
          accessToken,
          calendar.providerCalendarId,
          {
            privateExtendedProperty: `appMappingKey=${mapping.localKey}`,
            showDeleted: false,
          },
        );
        const foundEvent = found.items?.find((item) => item.id);
        provider = foundEvent?.id
          ? await this.deps.client.patchEvent(
              accessToken,
              calendar.providerCalendarId,
              foundEvent.id,
              toGoogleEvent(payload),
              foundEvent.etag,
            )
          : await this.deps.client.insertEvent(
              accessToken,
              calendar.providerCalendarId,
              toGoogleEvent({
                ...payload,
                extendedProperties: {
                  private: { appMappingKey: mapping.localKey },
                },
              }),
            );
      }
    } catch (error) {
      if (
        error instanceof GoogleApiError &&
        (error.status === 412 || error.status === 409)
      ) {
        await this.mappings.updateOne({
          filter: { id: dbId(mapping.id) },
          values: {
            conflictState: 'pending',
            conflictPayload: {
              local: {
                summary: payload.summary,
                description: payload.description,
                startAt: payload.startAt.toISOString(),
                endAt: payload.endAt.toISOString(),
              },
              detectedAt: now.toISOString(),
            },
            updatedAt: now,
          },
        });
        throw new GoogleCalendarSyncError(
          'CONFLICT',
          'The Google event changed since the last sync. Resolve the conflict first.',
        );
      }
      throw error;
    }
    if (!provider.id) {
      throw new GoogleCalendarSyncError(
        'PROVIDER_ERROR',
        'Google did not return the written event.',
      );
    }
    const stored = await this.storeProviderEvent(
      calendar,
      provider as GoogleEvent & { id: string },
      'push',
    );
    const updated = await this.mappings.updateOne({
      filter: { id: dbId(mapping.id) },
      values: {
        eventId: dbId(stored.id),
        providerEventId: stored.providerEventId,
        providerEtag: stored.providerEtag,
        localVersion: await adapter.version(mapping.targetId),
        syncDirection: 'push',
        conflictState: 'none',
        conflictPayload: null,
        updatedAt: now,
      },
    });
    return toMappingView(updated.record, await adapter.label(mapping.targetId));
  }

  public async createEvent(
    userId: string,
    input: CreateEventInput,
    idempotencyKey?: string,
  ): Promise<EventRow> {
    const calendar = await this.loadOwnedCalendar(userId, input.calendarId);
    if (!writable(calendar)) {
      throw new GoogleCalendarSyncError(
        'READ_ONLY_CALENDAR',
        'This calendar is read-only.',
      );
    }
    if (input.taskId) {
      const adapter = this.adapters.get('crmTask');
      if (!adapter || !(await adapter.ownedBy(input.taskId, userId))) {
        throw new GoogleCalendarSyncError(
          'TARGET_NOT_FOUND',
          'Task not found.',
        );
      }
    }
    const account = await this.requireAccount(calendar.accountId);
    const accessToken = await this.deps.oauth.accessToken(account);
    const appKey = idempotencyKey ? keyHash(idempotencyKey) : undefined;
    let provider: GoogleEvent | undefined;
    if (appKey) {
      const found = await this.deps.client.listEvents(
        accessToken,
        calendar.providerCalendarId,
        {
          privateExtendedProperty: `appKey=${appKey}`,
          showDeleted: false,
        },
      );
      provider = found.items?.find((item) => item.id);
    }
    if (!provider) {
      provider = await this.deps.client.insertEvent(
        accessToken,
        calendar.providerCalendarId,
        toGoogleEvent({
          summary: input.summary,
          description: input.description,
          location: input.location,
          startAt: new Date(input.start),
          endAt: new Date(input.end),
          timeZone: input.timeZone,
          attendees: input.attendees?.map((email) => ({ email })),
          visibility: input.visibility,
          transparency: input.transparency,
          extendedProperties: {
            private: {
              appOrigin: 'nocobase-crm',
              ...(appKey ? { appKey } : {}),
            },
          },
        }),
      );
    }
    if (!provider.id) {
      throw new GoogleCalendarSyncError(
        'PROVIDER_ERROR',
        'Google did not return the created event.',
      );
    }
    const stored = await this.storeProviderEvent(
      calendar,
      provider as GoogleEvent & { id: string },
      'push',
    );
    if (input.taskId) {
      await this.createMapping(userId, {
        eventId: String(stored.id),
        targetType: 'crmTask',
        targetId: input.taskId,
      });
    }
    return stored;
  }

  public async updateEvent(
    userId: string,
    eventId: string,
    input: UpdateEventInput,
  ): Promise<EventRow> {
    const event = await this.loadOwnedEvent(userId, eventId);
    const { calendar, account } = await this.loadContext(event);
    if (!writable(calendar)) {
      throw new GoogleCalendarSyncError(
        'READ_ONLY_CALENDAR',
        'This calendar is read-only.',
      );
    }
    const mappings = await this.mappings.findMany({
      filter: { eventId: dbId(event.id) },
      limit: 100,
    });
    if (mappings.length === 0 && event.lastSyncDirection !== 'push') {
      throw new GoogleCalendarSyncError(
        'READ_ONLY_EVENT',
        'This event exists only in Google; edit it there or map it to a task first.',
      );
    }
    const accessToken = await this.deps.oauth.accessToken(account);
    const patch: GoogleEvent = {
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
      ...(input.description !== undefined
        ? { description: input.description ?? undefined }
        : {}),
      ...(input.location !== undefined
        ? { location: input.location ?? undefined }
        : {}),
      ...(input.start !== undefined
        ? {
            start: {
              dateTime: new Date(input.start).toISOString(),
              ...(input.timeZone ? { timeZone: input.timeZone } : {}),
            },
          }
        : {}),
      ...(input.end !== undefined
        ? {
            end: {
              dateTime: new Date(input.end).toISOString(),
              ...(input.timeZone ? { timeZone: input.timeZone } : {}),
            },
          }
        : {}),
    };
    let provider: GoogleEvent;
    try {
      provider = await this.deps.client.patchEvent(
        accessToken,
        calendar.providerCalendarId,
        event.providerEventId,
        patch,
        event.providerEtag ?? undefined,
      );
    } catch (error) {
      if (error instanceof GoogleApiError && error.status === 412) {
        const now = this.deps.clock();
        for (const mapping of mappings) {
          await this.mappings.updateOne({
            filter: { id: dbId(mapping.id) },
            values: {
              conflictState: 'pending',
              conflictPayload: {
                local: patch,
                detectedAt: now.toISOString(),
              },
              updatedAt: now,
            },
          });
        }
        throw new GoogleCalendarSyncError(
          'CONFLICT',
          'The Google event changed since it was read. Reload before saving.',
        );
      }
      throw error;
    }
    // A PATCH answer is normally the whole event, but when Google returns only
    // the changed fields, merge them into the mirror instead of nulling out
    // everything the patch does not mention.
    const response = provider.id
      ? (provider as GoogleEvent & { id: string })
      : mergeGoogleEventPatch(mirrorToGoogleEvent(event), provider);
    const stored = await this.storeProviderEvent(calendar, response, 'push');
    const now = this.deps.clock();
    for (const mapping of mappings) {
      await this.mappings.updateOne({
        filter: { id: dbId(mapping.id) },
        values: {
          providerEtag: stored.providerEtag,
          syncDirection: 'push',
          updatedAt: now,
        },
      });
    }
    return stored;
  }

  public async deleteEvent(userId: string, eventId: string): Promise<void> {
    const event = await this.loadOwnedEvent(userId, eventId);
    const { calendar, account } = await this.loadContext(event);
    const mappings = await this.mappings.findMany({
      filter: { eventId: dbId(event.id) },
      limit: 100,
    });
    if (mappings.length === 0 && event.lastSyncDirection !== 'push') {
      throw new GoogleCalendarSyncError(
        'READ_ONLY_EVENT',
        'This event exists only in Google; delete it there.',
      );
    }
    if (!writable(calendar)) {
      throw new GoogleCalendarSyncError(
        'READ_ONLY_CALENDAR',
        'This calendar is read-only.',
      );
    }
    const accessToken = await this.deps.oauth.accessToken(account);
    await this.deps.client.deleteEvent(
      accessToken,
      calendar.providerCalendarId,
      event.providerEventId,
      event.providerEtag ?? undefined,
    );
    const now = this.deps.clock();
    await this.events.updateOne({
      filter: { id: dbId(event.id) },
      values: {
        deleted: true,
        providerStatus: 'cancelled',
        lastSyncDirection: 'push',
        updatedAt: now,
      },
    });
    // The mapping and the CRM task survive the event; only the event is gone.
    for (const mapping of mappings) {
      await this.mappings.updateOne({
        filter: { id: dbId(mapping.id) },
        values: {
          conflictState: 'providerDeleted',
          syncDirection: 'push',
          updatedAt: now,
        },
      });
    }
  }

  /** Stores a provider event in the mirror, keyed by provider identity. */
  public async storeProviderEvent(
    calendar: CalendarRow,
    googleEvent: GoogleEvent & { id: string },
    direction: 'pull' | 'push',
    syncedAt?: Date,
  ): Promise<EventRow> {
    const normalized = normalizeGoogleEvent(googleEvent);
    const now = syncedAt ?? this.deps.clock();
    const existing = await this.events.findOne({
      filter: {
        accountId: dbId(calendar.accountId),
        calendarId: dbId(calendar.id),
        providerEventId: normalized.providerEventId,
      },
    });
    const values = {
      ...normalized,
      accountId: Number(calendar.accountId),
      calendarId: Number(calendar.id),
      userId: calendar.userId,
      lastSyncDirection: direction,
      lastSyncedAt: now,
      updatedAt: now,
    };
    if (existing) {
      return (
        await this.events.updateOne({
          filter: { id: dbId(existing.id) },
          values,
        })
      ).record;
    }
    return (
      await this.events.createOne({
        values: { ...values, createdAt: now },
      })
    ).record;
  }

  private async loadOwnedEvent(
    userId: string,
    eventId: string,
  ): Promise<EventRow> {
    const event = await this.events.findOne({
      filter: { id: dbId(eventId) },
    });
    if (!event || event.userId !== userId) {
      throw new GoogleCalendarSyncError('EVENT_NOT_FOUND', 'Event not found.');
    }
    return event;
  }

  private async loadOwnedCalendar(
    userId: string,
    calendarId: string,
  ): Promise<CalendarRow> {
    const calendar = await this.calendars.findOne({
      filter: { id: dbId(calendarId) },
    });
    if (!calendar || calendar.userId !== userId) {
      throw new GoogleCalendarSyncError(
        'CALENDAR_NOT_FOUND',
        'Calendar not found.',
      );
    }
    return calendar;
  }

  private async requireWritableCalendar(userId: string): Promise<CalendarRow> {
    const calendars = await this.calendars.findMany({
      filter: { userId, enabled: true },
      limit: 200,
    });
    const chosen =
      calendars.find(
        (calendar) => calendar.defaultWritable && writable(calendar),
      ) ??
      calendars.find((calendar) => writable(calendar)) ??
      null;
    if (!chosen) {
      throw new GoogleCalendarSyncError(
        'CALENDAR_REQUIRED',
        'Select a writable Google calendar first.',
      );
    }
    return chosen;
  }

  private async requireAccount(
    accountId: number | string,
  ): Promise<AccountRow> {
    const account = await this.accounts.findOne({
      filter: { id: dbId(accountId) },
    });
    if (!account || account.status === 'disconnected') {
      throw new GoogleCalendarSyncError(
        'ACCOUNT_NOT_CONNECTED',
        'The Google account is not connected.',
      );
    }
    return account;
  }

  private async loadContext(event: EventRow): Promise<{
    calendar: CalendarRow;
    account: AccountRow;
  }> {
    const calendar = await this.calendars.findOne({
      filter: { id: dbId(event.calendarId) },
    });
    if (!calendar) {
      throw new GoogleCalendarSyncError(
        'CALENDAR_NOT_FOUND',
        'Calendar not found.',
      );
    }
    const account = await this.requireAccount(event.accountId);
    return { calendar, account };
  }
}
