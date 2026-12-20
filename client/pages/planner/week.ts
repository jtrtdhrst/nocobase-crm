/**
 * Week-view arithmetic for the Planner. Everything works on the browser's
 * local calendar: `Date` local components already follow daylight-saving
 * transitions, so adding a day keeps the wall-clock midnight stable.
 */

export const SNAP_MINUTES = 15;
export const DEFAULT_BLOCK_MINUTES = 60;
export const MIN_BLOCK_MINUTES = 15;
/** Vertical pixels one hour of the grid takes. */
export const HOUR_HEIGHT = 56;
export const MINUTES_PER_DAY = 24 * 60;
export const FALLBACK_TIME_ZONE = 'Europe/Warsaw';

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Monday-first by default, as the Polish locale expects. */
export function startOfWeek(date: Date, weekStartsOn = 1): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  const diff = (result.getDay() - weekStartsOn + 7) % 7;
  result.setDate(result.getDate() - diff);
  return result;
}

export function weekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
}

export function minutesSinceMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function atMinutes(day: Date, minutes: number): Date {
  const result = new Date(day);
  result.setHours(0, 0, 0, 0);
  result.setMinutes(minutes);
  return result;
}

export function snapMinutes(
  minutes: number,
  snap: number = SNAP_MINUTES,
): number {
  return Math.max(0, Math.round(minutes / snap) * snap);
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function dayKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

/** The ISO instants covering one local week. */
export function weekRange(weekStart: Date): { from: string; to: string } {
  return {
    from: weekStart.toISOString(),
    to: addDays(weekStart, 7).toISOString(),
  };
}

export function durationMinutes(startAt: string, endAt: string): number {
  return Math.max(0, (Date.parse(endAt) - Date.parse(startAt)) / 60_000);
}

export function formatTime(date: Date | number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** The hour-scale label, localized (e.g. `9 AM` or `09`). */
export function formatHour(hour: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric' }).format(
    new Date(2000, 0, 1, hour),
  );
}

export function formatWeekRange(weekStart: Date, locale: string): string {
  const end = addDays(weekStart, 6);
  const sameMonth = weekStart.getMonth() === end.getMonth();
  const first = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    ...(sameMonth ? {} : { month: 'short' }),
  }).format(weekStart);
  const last = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(end);
  return `${first} – ${last}`;
}

export function weekdayLabel(day: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(day);
}

export function dayLabel(day: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
  }).format(day);
}

export function dateTimeLabel(date: Date | number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function browserTimeZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && zone.length > 0 ? zone : FALLBACK_TIME_ZONE;
}

/** The 15-minute time options of one day, as `HH:MM` values. */
export function timeOptions(): string[] {
  return Array.from({ length: MINUTES_PER_DAY / SNAP_MINUTES }, (_, index) => {
    const minutes = index * SNAP_MINUTES;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(
      minutes % 60,
    ).padStart(2, '0')}`;
  });
}

/** `HH:MM` of a local date, for a time select. */
export function timeValue(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
}

export function withTime(day: Date, time: string): Date {
  const [hours, minutes] = time.split(':').map(Number);
  const result = new Date(day);
  result.setHours(
    Number.isFinite(hours) ? hours : 0,
    Number.isFinite(minutes) ? minutes : 0,
    0,
    0,
  );
  return result;
}

/** Keeps the wall-clock time of `source` on the calendar day of `day`. */
export function onDay(day: Date, source: Date): Date {
  return withTime(day, timeValue(source));
}

export function overlaps(
  startAt: string,
  endAt: string,
  rangeStart: Date,
  rangeEnd: Date,
): boolean {
  return (
    Date.parse(startAt) < rangeEnd.getTime() &&
    Date.parse(endAt) > rangeStart.getTime()
  );
}
