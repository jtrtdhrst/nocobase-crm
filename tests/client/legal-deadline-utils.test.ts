import { describe, expect, it } from 'vitest';
import {
  deadlinesByDay,
  deadlinesOfMonth,
  dueAtToLocalParts,
  dueDateKey,
  formatDueAt,
  hasSecondPersonConfirmation,
  localDueAt,
  markedDays,
} from '../../client/pages/crm/legal-deadline-utils.js';
import type { CrmLegalDeadline } from '../../client/pages/crm/model.js';

function deadline(
  id: string,
  dueAt: string,
  overrides: Partial<CrmLegalDeadline> = {},
): CrmLegalDeadline {
  return {
    id,
    title: `Deadline ${id}`,
    type: 'court_procedural',
    dueAt,
    caseId: 'case-1',
    responsibleId: 'user-1',
    verificationStatus: 'unverified',
    fulfillmentStatus: 'open',
    isCritical: false,
    ownerId: 'user-1',
    createdAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

describe('legal deadline date handling', () => {
  it('round-trips a local day and time through the stored instant', () => {
    const date = new Date(2026, 11, 17);
    const stored = localDueAt(date, '14:45');
    expect(stored).toBe(new Date(2026, 11, 17, 14, 45).toISOString());
    const parts = dueAtToLocalParts(stored as string);
    expect(parts.date?.getFullYear()).toBe(2026);
    expect(parts.date?.getMonth()).toBe(11);
    expect(parts.date?.getDate()).toBe(17);
    expect(parts.time).toBe('14:45');
  });

  it('refuses a missing day, an impossible time or an invalid date', () => {
    expect(localDueAt(undefined, '09:00')).toBeNull();
    expect(localDueAt(new Date(2026, 11, 17), '')).toBeNull();
    expect(localDueAt(new Date(2026, 11, 17), '24:00')).toBeNull();
    expect(localDueAt(new Date(2026, 11, 17), '09:60')).toBeNull();
    expect(localDueAt(new Date(Number.NaN), '09:00')).toBeNull();
    expect(dueAtToLocalParts('not-a-date')).toEqual({
      date: undefined,
      time: '',
    });
    expect(dueDateKey('not-a-date')).toBe('');
  });

  it('groups deadlines by local day in time order', () => {
    const morning = new Date(2026, 11, 17, 9, 0).toISOString();
    const afternoon = new Date(2026, 11, 17, 15, 0).toISOString();
    const nextDay = new Date(2026, 11, 18, 10, 0).toISOString();
    const grouped = deadlinesByDay([
      deadline('afternoon', afternoon),
      deadline('next', nextDay),
      deadline('morning', morning),
    ]);
    expect([...grouped.keys()]).toEqual(['2026-12-17', '2026-12-18']);
    expect(grouped.get('2026-12-17')?.map((row) => row.id)).toEqual([
      'morning',
      'afternoon',
    ]);
  });

  it('lists one month and marks its days once each', () => {
    const december = new Date(2026, 11, 1);
    const rows = [
      deadline('a', new Date(2026, 11, 2, 9, 0).toISOString()),
      deadline('b', new Date(2026, 11, 2, 12, 0).toISOString()),
      deadline('c', new Date(2026, 11, 20, 9, 0).toISOString()),
      deadline('d', new Date(2027, 0, 3, 9, 0).toISOString()),
    ];
    expect(deadlinesOfMonth(rows, december).map((row) => row.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(
      markedDays(rows).map((day) =>
        [
          day.getFullYear(),
          String(day.getMonth() + 1).padStart(2, '0'),
          String(day.getDate()).padStart(2, '0'),
        ].join('-'),
      ),
    ).toEqual(['2026-12-02', '2026-12-20', '2027-01-03']);
  });

  it('formats an instant and falls back to a dash', () => {
    expect(formatDueAt(null, 'en-US')).toBe('—');
    expect(formatDueAt('not-a-date', 'en-US')).toBe('—');
    expect(
      formatDueAt(new Date(2026, 11, 17, 9, 30).toISOString(), 'en-US'),
    ).toContain('2026');
  });

  it('accepts only a confirmation by a second person as four-eyes proof', () => {
    const confirmed = {
      responsibleId: 'user-1',
      confirmedById: 'user-2',
      confirmedAt: '2026-12-17T09:00:00.000Z',
      confirmationOutcome: 'confirmed',
    };
    expect(hasSecondPersonConfirmation(confirmed)).toBe(true);
    expect(
      hasSecondPersonConfirmation({ ...confirmed, confirmedById: 'user-1' }),
    ).toBe(false);
    expect(
      hasSecondPersonConfirmation({ ...confirmed, confirmedById: null }),
    ).toBe(false);
    expect(
      hasSecondPersonConfirmation({ ...confirmed, confirmedAt: null }),
    ).toBe(false);
    expect(
      hasSecondPersonConfirmation({ ...confirmed, confirmationOutcome: null }),
    ).toBe(false);
    expect(
      hasSecondPersonConfirmation({
        ...confirmed,
        confirmationOutcome: 'rejected',
      }),
    ).toBe(false);
  });
});
