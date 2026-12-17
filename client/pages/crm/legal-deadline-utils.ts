import {
  dateToDateOnly,
  parseDateOnly,
  type CrmLegalDeadline,
} from './model.js';

/** The legal deadline types, in the order the register offers them. */
export const LEGAL_DEADLINE_TYPES = [
  'court_procedural',
  'statute_of_limitations',
  'contractual',
  'document_filing',
  'response_to_demand',
  'execution_obligation',
  'other',
] as const;

export const LEGAL_VERIFICATION_STATUSES = ['unverified', 'verified'] as const;

export const LEGAL_CONFIRMATION_OUTCOMES = ['confirmed', 'rejected'] as const;

/**
 * Whether a critical deadline carries a usable four-eyes confirmation: it was
 * confirmed by someone other than the responsible person.
 */
export function hasSecondPersonConfirmation(
  deadline: Pick<
    CrmLegalDeadline,
    'responsibleId' | 'confirmedById' | 'confirmedAt' | 'confirmationOutcome'
  >,
): boolean {
  return (
    Boolean(deadline.confirmedById) &&
    Boolean(deadline.confirmedAt) &&
    deadline.confirmationOutcome === 'confirmed' &&
    deadline.confirmedById !== deadline.responsibleId
  );
}

export const LEGAL_FULFILLMENT_STATUSES = [
  'open',
  'in_progress',
  'fulfilled',
  'missed',
  'cancelled',
] as const;

export interface DueAtParts {
  /** The day, in the viewer's time zone. */
  readonly date: Date | undefined;
  /** The time as `HH:mm`, in the viewer's time zone. */
  readonly time: string;
}

/** Splits a stored UTC instant into the local day and time a form edits. */
export function dueAtToLocalParts(dueAt: string): DueAtParts {
  const parsed = new Date(dueAt);
  if (Number.isNaN(parsed.getTime())) return { date: undefined, time: '' };
  const date = new Date(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate(),
  );
  const time = [
    String(parsed.getHours()).padStart(2, '0'),
    String(parsed.getMinutes()).padStart(2, '0'),
  ].join(':');
  return { date, time };
}

/**
 * Combines a local day and an `HH:mm` time into the UTC instant the server
 * stores. Returns `null` when either part is missing or invalid, so a caller
 * can refuse the save instead of sending a wrong date.
 */
export function localDueAt(
  date: Date | undefined,
  time: string,
): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  const value = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hours,
    minutes,
  );
  return Number.isNaN(value.getTime()) ? null : value.toISOString();
}

/** The local day key (`YYYY-MM-DD`) a deadline falls on. */
export function dueDateKey(dueAt: string): string {
  const { date } = dueAtToLocalParts(dueAt);
  return dateToDateOnly(date);
}

/** The deadlines of one local day, ordered by time. */
export function deadlinesByDay(
  rows: readonly CrmLegalDeadline[],
): ReadonlyMap<string, readonly CrmLegalDeadline[]> {
  const grouped = new Map<string, CrmLegalDeadline[]>();
  for (const row of rows) {
    const key = dueDateKey(row.dueAt);
    if (!key) continue;
    const list = grouped.get(key);
    if (list) list.push(row);
    else grouped.set(key, [row]);
  }
  for (const list of grouped.values()) {
    list.sort((left, right) => left.dueAt.localeCompare(right.dueAt));
  }
  return grouped;
}

/** The deadlines inside one local month, ordered by time. */
export function deadlinesOfMonth(
  rows: readonly CrmLegalDeadline[],
  month: Date,
): readonly CrmLegalDeadline[] {
  return rows
    .filter((row) => {
      const { date } = dueAtToLocalParts(row.dueAt);
      return (
        date !== undefined &&
        date.getFullYear() === month.getFullYear() &&
        date.getMonth() === month.getMonth()
      );
    })
    .sort((left, right) => left.dueAt.localeCompare(right.dueAt));
}

/** The days of one month that hold at least one deadline, for the calendar marks. */
export function markedDays(rows: readonly CrmLegalDeadline[]): Date[] {
  const days: Date[] = [];
  for (const [key, list] of deadlinesByDay(rows)) {
    if (list.length === 0) continue;
    const day = parseDateOnly(key);
    if (day) days.push(day);
  }
  return days;
}

/** A stored instant as localized date and time, or an em dash when absent. */
export function formatDueAt(
  dueAt: string | null | undefined,
  locale: string,
): string {
  if (!dueAt) return '—';
  const parsed = new Date(dueAt);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}
