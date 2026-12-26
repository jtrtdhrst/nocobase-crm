import {
  dateToDateOnly,
  parseDateOnly,
  type CrmLegalDeadline,
  type CrmLegalRiskFlag,
  type CrmLegalRiskLevel,
  type CrmLegalRiskSummary,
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

/** Risk levels from most to least urgent, for ordering the at-risk view. */
export const RISK_LEVEL_ORDER: Readonly<Record<CrmLegalRiskLevel, number>> = {
  critical: 3,
  warning: 2,
  attention: 1,
  none: 0,
};

/** A risk level as the tone of its badge. */
export const RISK_LEVEL_TONES: Readonly<
  Record<CrmLegalRiskLevel, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  critical: 'warning',
  warning: 'info',
  attention: 'neutral',
  none: 'success',
};

/** A verification status as the tone of its badge. */
export const VERIFICATION_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = { unverified: 'warning', verified: 'success' };

/** A fulfillment status as the tone of its badge. */
export const FULFILLMENT_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  open: 'info',
  in_progress: 'warning',
  fulfilled: 'success',
  missed: 'warning',
  cancelled: 'neutral',
};

/** A risk condition as the tone of its badge. */
export const RISK_FLAG_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  overdue: 'warning',
  approaching: 'info',
  unfulfilled: 'warning',
  missingVerification: 'neutral',
  missingResponsible: 'warning',
};

/** The assessed risk of a deadline; an unassessed record is treated as safe. */
export function riskLevelOf(deadline: CrmLegalDeadline): CrmLegalRiskLevel {
  return deadline.risk?.level ?? 'none';
}

/** Whether a deadline carries any risk the server flagged. */
export function isAtRisk(deadline: CrmLegalDeadline): boolean {
  return riskLevelOf(deadline) !== 'none';
}

/**
 * The at-risk deadlines, most urgent first and then nearest due, which is the
 * order the at-risk view and the reminder indicators read.
 */
export function atRiskDeadlines(
  rows: readonly CrmLegalDeadline[],
): CrmLegalDeadline[] {
  return rows
    .filter(isAtRisk)
    .slice()
    .sort((left, right) => {
      const urgency =
        RISK_LEVEL_ORDER[riskLevelOf(right)] -
        RISK_LEVEL_ORDER[riskLevelOf(left)];
      if (urgency !== 0) return urgency;
      return left.dueAt.localeCompare(right.dueAt);
    });
}

/** The at-risk deadlines a given person is responsible for. */
export function myAtRiskDeadlines(
  rows: readonly CrmLegalDeadline[],
  userId: string,
): CrmLegalDeadline[] {
  if (!userId) return [];
  return atRiskDeadlines(rows).filter((row) => row.responsibleId === userId);
}

/**
 * How far the due time is from now, in words for the reader's language:
 * "in 3 days", "2 hours ago", "today". Empty when the date is invalid.
 */
export function dueDistanceLabel(
  dueAt: string,
  now: Date,
  locale: string,
): string {
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return '';
  const milliseconds = due.getTime() - now.getTime();
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  if (Math.abs(milliseconds) < day) {
    // Truncate so "5 hours ago" never reads as "6 hours ago" early.
    return format.format(Math.trunc(milliseconds / hour), 'hour');
  }
  return format.format(Math.trunc(milliseconds / day), 'day');
}

/** The at-risk deadlines of one person, split by why they are urgent. */
export interface DeadlineRiskCounts {
  readonly total: number;
  readonly overdue: number;
  readonly approaching: number;
  /**
   * At risk for another reason than the due date - missing verification,
   * missing responsible person or an unfulfilled obligation - so they are
   * never reported as due soon.
   */
  readonly other: number;
}

/** Splits at-risk deadlines into overdue, due soon and everything else. */
export function riskCounts(
  rows: readonly CrmLegalDeadline[],
): DeadlineRiskCounts {
  let overdue = 0;
  let approaching = 0;
  for (const row of rows) {
    const flags = row.risk?.flags ?? [];
    // Overdue and approaching are exclusive: a past due date is overdue.
    if (flags.includes('overdue')) overdue += 1;
    else if (flags.includes('approaching')) approaching += 1;
  }
  return {
    total: rows.length,
    overdue,
    approaching,
    other: rows.length - overdue - approaching,
  };
}

/**
 * The register counts for exactly the rows given, so the at-risk indicators
 * and breakdowns always describe the same rows as the table below them. The
 * server returns the same shape for the whole register.
 */
export function summarizeDeadlineRisk(
  rows: readonly CrmLegalDeadline[],
): CrmLegalRiskSummary {
  const flags: Record<CrmLegalRiskFlag, number> = {
    overdue: 0,
    approaching: 0,
    unfulfilled: 0,
    missingVerification: 0,
    missingResponsible: 0,
  };
  const byLevel: Record<CrmLegalRiskLevel, number> = {
    none: 0,
    attention: 0,
    warning: 0,
    critical: 0,
  };
  const byFulfillmentStatus: Record<string, number> = {};
  let fulfilled = 0;
  for (const row of rows) {
    const level = riskLevelOf(row);
    for (const flag of row.risk?.flags ?? []) flags[flag] += 1;
    byLevel[level] += 1;
    byFulfillmentStatus[row.fulfillmentStatus] =
      (byFulfillmentStatus[row.fulfillmentStatus] ?? 0) + 1;
    if (row.fulfillmentStatus === 'fulfilled') fulfilled += 1;
  }
  return {
    total: rows.length,
    atRisk: rows.length - byLevel.none,
    critical: byLevel.critical,
    warning: byLevel.warning,
    attention: byLevel.attention,
    fulfilled,
    flags,
    byLevel,
    byFulfillmentStatus,
  };
}
