import { expect, test } from 'vitest';

import { normalizeGoogleEvent } from '../../server/services/event-normalizer.js';

test('an all-day event keeps its dates and is marked all-day', () => {
  const normalized = normalizeGoogleEvent({
    id: 'all-day',
    status: 'confirmed',
    start: { date: '2026-12-24' },
    end: { date: '2026-12-25' },
  });
  expect(normalized.allDay).toBe(true);
  expect(normalized.startDate).toBe('2026-12-24');
  expect(normalized.endDate).toBe('2026-12-25');
  expect(normalized.startAt).toBeNull();
});

test('a recurring instance keeps its master identity and recurrence rule', () => {
  const normalized = normalizeGoogleEvent({
    id: 'instance-1',
    recurringEventId: 'series-1',
    recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
    start: {
      dateTime: '2026-12-21T09:00:00+01:00',
      timeZone: 'Europe/Warsaw',
    },
    end: { dateTime: '2026-12-21T10:00:00+01:00', timeZone: 'Europe/Warsaw' },
  });
  expect(normalized.providerRecurringEventId).toBe('series-1');
  expect(normalized.recurrence).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO']);
  expect(normalized.timeZone).toBe('Europe/Warsaw');
});

test('Europe/Warsaw wall times survive both sides of the DST change', () => {
  // Winter is UTC+1, summer is UTC+2: the same 09:00 wall time is a different
  // instant, and the mirror stores the instant plus the calendar zone.
  const winter = normalizeGoogleEvent({
    id: 'winter',
    start: { dateTime: '2026-12-20T09:00:00+01:00' },
    end: { dateTime: '2026-12-20T10:00:00+01:00' },
  });
  const summer = normalizeGoogleEvent({
    id: 'summer',
    start: { dateTime: '2026-07-20T09:00:00+02:00' },
    end: { dateTime: '2026-07-20T10:00:00+02:00' },
  });
  expect(winter.startAt?.toISOString()).toBe('2026-12-20T08:00:00.000Z');
  expect(summer.startAt?.toISOString()).toBe('2026-07-20T07:00:00.000Z');
});

test('a cancelled event is a tombstone, not absent data', () => {
  const normalized = normalizeGoogleEvent({ id: 'gone', status: 'cancelled' });
  expect(normalized.deleted).toBe(true);
  expect(normalized.providerStatus).toBe('cancelled');
});
