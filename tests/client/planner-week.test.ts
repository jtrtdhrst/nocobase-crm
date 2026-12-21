import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BLOCK_MINUTES,
  SNAP_MINUTES,
  addDays,
  atMinutes,
  dayKey,
  durationMinutes,
  formatWeekRange,
  minutesSinceMidnight,
  onDay,
  overlaps,
  sameDay,
  snapMinutes,
  startOfWeek,
  timeOptions,
  timeValue,
  weekDays,
  weekRange,
  withTime,
} from '../../client/pages/planner/week.js';

describe('planner week arithmetic', () => {
  it('starts the week on Monday, also when the day is Sunday', () => {
    const sunday = new Date(2026, 11, 20, 18, 30);
    const monday = startOfWeek(sunday);
    expect(monday.getDay()).toBe(1);
    expect(dayKey(monday)).toBe('2026-12-14');
    expect(monday.getHours()).toBe(0);
    expect(weekDays(monday)).toHaveLength(7);
    expect(dayKey(weekDays(monday)[6]!)).toBe('2026-12-20');
  });

  it('adds days without losing the wall-clock time', () => {
    const date = new Date(2026, 2, 28, 9, 15);
    const next = addDays(date, 2);
    expect(next.getDate()).toBe(30);
    expect(next.getHours()).toBe(9);
    expect(next.getMinutes()).toBe(15);
  });

  it('snaps minutes to the quarter hour and never goes negative', () => {
    expect(SNAP_MINUTES).toBe(15);
    expect(snapMinutes(0)).toBe(0);
    expect(snapMinutes(7)).toBe(0);
    expect(snapMinutes(8)).toBe(15);
    expect(snapMinutes(537)).toBe(540);
    expect(snapMinutes(-20)).toBe(0);
  });

  it('places a time on a day and reads it back', () => {
    const day = new Date(2026, 11, 15);
    const at = withTime(day, '13:45');
    expect(at.getHours()).toBe(13);
    expect(at.getMinutes()).toBe(45);
    expect(timeValue(at)).toBe('13:45');
    expect(minutesSinceMidnight(at)).toBe(13 * 60 + 45);
    expect(atMinutes(day, 90).getHours()).toBe(1);
    expect(atMinutes(day, 90).getMinutes()).toBe(30);
  });

  it('keeps the wall-clock time when moving a block to another day', () => {
    const source = new Date(2026, 11, 15, 8, 30);
    const moved = onDay(new Date(2026, 11, 17), source);
    expect(sameDay(moved, new Date(2026, 11, 17))).toBe(true);
    expect(timeValue(moved)).toBe('08:30');
  });

  it('covers the week as an instant range', () => {
    const monday = startOfWeek(new Date(2026, 11, 16, 12));
    const { from, to } = weekRange(monday);
    expect(Date.parse(from)).toBe(monday.getTime());
    expect(Date.parse(to) - Date.parse(from)).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('measures durations and detects overlap with the range', () => {
    expect(DEFAULT_BLOCK_MINUTES).toBe(60);
    expect(
      durationMinutes('2026-12-15T09:00:00.000Z', '2026-12-15T09:45:00.000Z'),
    ).toBe(45);
    const rangeStart = new Date('2026-12-15T00:00:00.000Z');
    const rangeEnd = new Date('2026-12-16T00:00:00.000Z');
    expect(
      overlaps(
        '2026-12-15T23:30:00.000Z',
        '2026-12-16T00:30:00.000Z',
        rangeStart,
        rangeEnd,
      ),
    ).toBe(true);
    expect(
      overlaps(
        '2026-12-16T00:00:00.000Z',
        '2026-12-16T01:00:00.000Z',
        rangeStart,
        rangeEnd,
      ),
    ).toBe(false);
  });

  it('offers every quarter hour of the day as a time option', () => {
    const options = timeOptions();
    expect(options).toHaveLength(96);
    expect(options[0]).toBe('00:00');
    expect(options[options.length - 1]).toBe('23:45');
  });

  it('labels a week range in the interface locale', () => {
    const monday = startOfWeek(new Date(2026, 11, 16));
    expect(formatWeekRange(monday, 'en-US')).toContain('2026');
    expect(formatWeekRange(monday, 'pl-PL')).toContain('2026');
  });
});
