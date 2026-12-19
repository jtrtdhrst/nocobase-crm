import type {
  GoogleEvent,
  GoogleEventAttendee,
} from './google-client.js';

/** The provider event fields this plugin mirrors and may write back. */
export interface NormalizedGoogleEvent {
  providerEventId: string;
  providerRecurringEventId: string | null;
  providerEtag: string | null;
  providerStatus: string;
  providerUpdatedAt: Date | null;
  summary: string | null;
  description: string | null;
  location: string | null;
  startAt: Date | null;
  endAt: Date | null;
  startDate: string | null;
  endDate: string | null;
  allDay: boolean;
  timeZone: string | null;
  recurrence: string[] | null;
  attendees: GoogleEventAttendee[] | null;
  visibility: string | null;
  transparency: string | null;
  /** A cancelled provider event is a tombstone, not absent data. */
  deleted: boolean;
}

const toDate = (value: string | undefined): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const text = (value: string | undefined): string | null =>
  value === undefined || value === '' ? null : value;

/** Maps one Google event resource onto the mirror's flat shape. */
export function normalizeGoogleEvent(
  event: GoogleEvent & { id: string },
): NormalizedGoogleEvent {
  const allDay = Boolean(event.start?.date || event.end?.date);
  return {
    providerEventId: event.id,
    providerRecurringEventId: event.recurringEventId ?? null,
    providerEtag: event.etag ?? null,
    providerStatus: event.status ?? 'confirmed',
    providerUpdatedAt: toDate(event.updated),
    summary: text(event.summary),
    description: text(event.description),
    location: text(event.location),
    startAt: toDate(event.start?.dateTime),
    endAt: toDate(event.end?.dateTime),
    startDate: event.start?.date ?? null,
    endDate: event.end?.date ?? null,
    allDay,
    timeZone: event.start?.timeZone ?? event.end?.timeZone ?? null,
    recurrence: event.recurrence ?? null,
    attendees: event.attendees ?? null,
    visibility: text(event.visibility),
    transparency: text(event.transparency),
    deleted: event.status === 'cancelled',
  };
}

export interface WritableEventInput {
  summary: string;
  description?: string | null;
  location?: string | null;
  startAt: Date;
  endAt: Date;
  timeZone?: string | null;
  attendees?: GoogleEventAttendee[] | null;
  visibility?: 'default' | 'public' | 'private' | null;
  transparency?: 'opaque' | 'transparent' | null;
  recurrence?: string[] | null;
  extendedProperties?: GoogleEvent['extendedProperties'];
}

/** Builds the provider request body for a locally owned event. */
export function toGoogleEvent(input: WritableEventInput): GoogleEvent {
  return {
    summary: input.summary,
    ...(input.description !== undefined
      ? { description: input.description ?? undefined }
      : {}),
    ...(input.location !== undefined
      ? { location: input.location ?? undefined }
      : {}),
    start: {
      dateTime: input.startAt.toISOString(),
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
    },
    end: {
      dateTime: input.endAt.toISOString(),
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
    },
    ...(input.attendees ? { attendees: input.attendees } : {}),
    ...(input.visibility ? { visibility: input.visibility } : {}),
    ...(input.transparency ? { transparency: input.transparency } : {}),
    ...(input.recurrence ? { recurrence: input.recurrence } : {}),
    ...(input.extendedProperties
      ? { extendedProperties: input.extendedProperties }
      : {}),
  };
}
