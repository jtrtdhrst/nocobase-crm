import type { StatusTone } from '#components/status-tone';

import { dateToDateOnly, parseDateOnly, type CrmTask } from './model.js';

/** The meaning each task status shows, shared by the list and the board. */
const TASK_STATUS_TONES: Readonly<Record<string, StatusTone>> = {
  open: 'info',
  in_progress: 'warning',
  done: 'success',
  completed: 'success',
  cancelled: 'neutral',
};

export function taskStatusTone(status: string | null | undefined): StatusTone {
  return (status && TASK_STATUS_TONES[status]) || 'neutral';
}

/** A legacy row without an activity type is an ordinary task. */
export function taskActivityType(task: Pick<CrmTask, 'activityType'>): string {
  return task.activityType ?? 'task';
}

/** A final status: a task in it is no longer waiting for work. */
export function isTaskClosed(status: string): boolean {
  return status === 'done' || status === 'completed' || status === 'cancelled';
}

/** The calendar day of a stored due timestamp, read locally and safely for legacy date-only values. */
function dueAtDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value.slice(0, 10)
    : dateToDateOnly(date);
}

/**
 * The stored timestamp of a chosen calendar day. Local noon keeps the day the
 * user picked stable in every time zone the application is read from.
 */
export function dateOnlyToDueAt(value: string): string | undefined {
  const date = parseDateOnly(value);
  if (!date) return undefined;
  date.setHours(12, 0, 0, 0);
  return date.toISOString();
}

/** The calendar day a stored due timestamp falls on, for the DatePicker. */
export function dueAtToDateOnly(value: string | null | undefined): string {
  return value ? dueAtDay(value) : '';
}

/** A due timestamp for the interface language; null when there is none. */
export function formatTaskDueAt(
  value: string | null | undefined,
  language: string,
): string | null {
  if (!value) return null;
  const date = parseDateOnly(value) ?? new Date(value);
  return Number.isNaN(date.getTime())
    ? value.slice(0, 10) || null
    : new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date);
}

/** An open task whose day has passed. */
export function isTaskOverdue(
  task: Pick<CrmTask, 'dueAt' | 'status'>,
  now: Date = new Date(),
): boolean {
  if (!task.dueAt || isTaskClosed(task.status)) return false;
  return dueAtDay(task.dueAt) < dateToDateOnly(now);
}
