import type {
  GoogleEvent,
  GoogleEventAttendee,
  GoogleEventDateTime,
} from './google-client.js';
import { asDate, type EventRow } from './rows.js';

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

/**
 * Rebuilds a provider event resource from a mirrored row, so a partial PATCH
 * answer can be merged into it instead of replacing the whole mirror.
 */
export function mirrorToGoogleEvent(
  row: EventRow,
): GoogleEvent & { id: string } {
  const startAt = asDate(row.startAt);
  const endAt = asDate(row.endAt);
  const providerUpdatedAt = asDate(row.providerUpdatedAt);
  const timeZone = row.timeZone ?? undefined;
  return {
    id: row.providerEventId,
    ...(row.providerEtag ? { etag: row.providerEtag } : {}),
    status: row.providerStatus,
    ...(providerUpdatedAt ? { updated: providerUpdatedAt.toISOString() } : {}),
    ...(row.providerRecurringEventId
      ? { recurringEventId: row.providerRecurringEventId }
      : {}),
    ...(row.summary !== null ? { summary: row.summary } : {}),
    ...(row.description !== null ? { description: row.description } : {}),
    ...(row.location !== null ? { location: row.location } : {}),
    start: row.allDay
      ? { ...(row.startDate ? { date: row.startDate } : {}), timeZone }
      : { ...(startAt ? { dateTime: startAt.toISOString() } : {}), timeZone },
    end: row.allDay
      ? { ...(row.endDate ? { date: row.endDate } : {}), timeZone }
      : { ...(endAt ? { dateTime: endAt.toISOString() } : {}), timeZone },
    ...(Array.isArray(row.recurrence)
      ? { recurrence: row.recurrence as string[] }
      : {}),
    ...(Array.isArray(row.attendees)
      ? { attendees: row.attendees as GoogleEventAttendee[] }
      : {}),
    ...(row.visibility !== null ? { visibility: row.visibility } : {}),
    ...(row.transparency !== null ? { transparency: row.transparency } : {}),
  };
}

/**
 * Overlays the fields a PATCH answer actually carries onto the previous
 * resource: absent keys mean unchanged, and start/end merge field by field.
 */
export function mergeGoogleEventPatch(
  base: GoogleEvent & { id: string },
  patch: GoogleEvent,
): GoogleEvent & { id: string } {
  const merged: GoogleEvent & { id: string } = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (key === 'start' || key === 'end') {
      merged[key] = mergeEventDateTime(base[key], value as GoogleEventDateTime);
    } else {
      (merged as unknown as Record<string, unknown>)[key] = value;
    }
  }
  return merged;
}

function mergeEventDateTime(
  base: GoogleEventDateTime | undefined,
  patch: GoogleEventDateTime,
): GoogleEventDateTime {
  const merged: GoogleEventDateTime = { ...base, ...patch };
  // `date` and `dateTime` are mutually exclusive in the provider resource.
  if (patch.dateTime !== undefined) delete merged.date;
  if (patch.date !== undefined) delete merged.dateTime;
  return merged;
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
