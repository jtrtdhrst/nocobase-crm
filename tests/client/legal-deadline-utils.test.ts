import { describe, expect, it } from 'vitest';
import {
  atRiskDeadlines,
  deadlinesByDay,
  deadlinesOfMonth,
  dueAtToLocalParts,
  dueDateKey,
  dueDistanceLabel,
  formatDueAt,
  hasSecondPersonConfirmation,
  localDueAt,
  markedDays,
  myAtRiskDeadlines,
  riskCounts,
  summarizeDeadlineRisk,
} from '../../client/pages/crm/legal-deadline-utils.js';
import type {
  CrmLegalDeadline,
  CrmLegalDeadlineRisk,
} from '../../client/pages/crm/model.js';

function risk(
  level: CrmLegalDeadlineRisk['level'],
  flags: CrmLegalDeadlineRisk['flags'] = [],
): CrmLegalDeadlineRisk {
  return { level, flags, hoursUntilDue: null };
}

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

describe('legal deadline risk helpers', () => {
  const now = new Date('2026-12-17T12:00:00.000Z');

  it('orders at-risk deadlines by urgency and then by due time', () => {
    const rows = [
      deadline('safe', '2026-12-17T13:00:00.000Z', { risk: risk('none') }),
      deadline('attention', '2026-12-20T09:00:00.000Z', {
        risk: risk('attention', ['missingVerification']),
      }),
      deadline('warning-later', '2026-12-19T09:00:00.000Z', {
        risk: risk('warning', ['approaching']),
      }),
      deadline('warning-sooner', '2026-12-18T09:00:00.000Z', {
        risk: risk('warning', ['approaching']),
      }),
      deadline('critical', '2026-12-16T09:00:00.000Z', {
        risk: risk('critical', ['overdue']),
      }),
    ];
    expect(atRiskDeadlines(rows).map((row) => row.id)).toEqual([
      'critical',
      'warning-sooner',
      'warning-later',
      'attention',
    ]);
    // The input order survives: the view never mutates the register.
    expect(rows.map((row) => row.id)[0]).toBe('safe');
  });

  it('keeps only the signed-in person’s at-risk deadlines', () => {
    const rows = [
      deadline('mine', '2026-12-16T09:00:00.000Z', {
        responsibleId: 'user-1',
        risk: risk('critical', ['overdue']),
      }),
      deadline('theirs', '2026-12-16T09:00:00.000Z', {
        responsibleId: 'user-2',
        risk: risk('critical', ['overdue']),
      }),
      deadline('safe', '2026-12-30T09:00:00.000Z', {
        responsibleId: 'user-1',
        risk: risk('none'),
      }),
    ];
    expect(myAtRiskDeadlines(rows, 'user-1').map((row) => row.id)).toEqual([
      'mine',
    ]);
    expect(myAtRiskDeadlines(rows, '')).toEqual([]);
  });

  it('describes the distance to the due time in the reader’s words', () => {
    expect(dueDistanceLabel('2026-12-20T12:00:00.000Z', now, 'en-US')).toBe(
      'in 3 days',
    );
    expect(dueDistanceLabel('2026-12-15T12:00:00.000Z', now, 'en-US')).toBe(
      '2 days ago',
    );
    expect(dueDistanceLabel('2026-12-17T15:00:00.000Z', now, 'en-US')).toBe(
      'in 3 hours',
    );
    expect(dueDistanceLabel('not-a-date', now, 'en-US')).toBe('');
  });
});

describe('legal deadline risk counts', () => {
  it('reports non-due-soon risk as other, never as due soon', () => {
    const rows = [
      deadline('overdue', '2026-12-10T09:00:00.000Z', {
        risk: risk('critical', ['overdue', 'missingVerification']),
      }),
      deadline('soon', '2026-12-19T09:00:00.000Z', {
        risk: risk('warning', ['approaching']),
      }),
      deadline('unverified', '2027-01-20T09:00:00.000Z', {
        risk: risk('attention', ['missingVerification']),
      }),
      deadline('unassigned', '2027-01-20T09:00:00.000Z', {
        risk: risk('critical', ['missingResponsible']),
      }),
    ];
    expect(riskCounts(rows)).toEqual({
      total: 4,
      overdue: 1,
      approaching: 1,
      other: 2,
    });
  });

  it('summarizes exactly the rows it is given', () => {
    const rows = [
      deadline('critical', '2026-12-10T09:00:00.000Z', {
        risk: risk('critical', ['overdue', 'unfulfilled']),
        fulfillmentStatus: 'open',
      }),
      deadline('verified', '2027-01-20T09:00:00.000Z', {
        risk: risk('none'),
        verificationStatus: 'verified',
        fulfillmentStatus: 'fulfilled',
      }),
    ];
    expect(summarizeDeadlineRisk(rows)).toMatchObject({
      total: 2,
      atRisk: 1,
      critical: 1,
      fulfilled: 1,
      flags: { overdue: 1, unfulfilled: 1 },
      byLevel: { none: 1, critical: 1 },
      byFulfillmentStatus: { open: 1, fulfilled: 1 },
    });
    // A filtered subset gets its own counts, not the register's.
    expect(summarizeDeadlineRisk(rows.slice(1))).toMatchObject({
      total: 1,
      atRisk: 0,
      byLevel: { none: 1 },
    });
  });
});
