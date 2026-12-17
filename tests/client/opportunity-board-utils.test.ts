import { describe, expect, it } from 'vitest';

import {
  getOpportunityActivitySummary,
  sortOpportunitiesByActivity,
  sortOpportunitiesByCloseDate,
  stageCurrencyTotals,
} from '../../client/pages/crm/opportunity-board-utils.js';
import {
  OPPORTUNITY_OUTCOMES,
  OPPORTUNITY_STAGES,
  transitionsForStageMove,
  type CrmOpportunity,
  type CrmTask,
} from '../../client/pages/crm/model.js';

function deal(
  id: string,
  expectedCloseDate: string | null,
  currency = 'PLN',
  amountCents = 10000,
): CrmOpportunity {
  return {
    id,
    title: id,
    companyId: 'company',
    ownerId: 'owner',
    stage: 'new',
    lifecycleVersion: 0,
    expectedCloseDate,
    currency,
    amountCents,
  };
}

describe('Pipedrive-style opportunity pipeline', () => {
  it('places the nearest expected close dates first and undated deals last', () => {
    const rows = [
      deal('no-date', null),
      deal('later', '2030-07-12'),
      deal('invalid', '2030-13-05'),
      deal('earlier', '2030-05-01'),
    ];
    expect(sortOpportunitiesByCloseDate(rows).map((row) => row.id)).toEqual([
      'earlier',
      'later',
      'invalid',
      'no-date',
    ]);
    // Sorting is presentation-only; the source data must not be mutated.
    expect(rows[0]?.id).toBe('no-date');
  });

  it('sums values only within the same currency', () => {
    const totals = stageCurrencyTotals(
      [
        deal('one', null, 'PLN', 10000),
        deal('two', null, 'PLN', 25000),
        deal('three', null, 'USD', 50000),
      ],
      'en-US',
    );
    expect(totals).toHaveLength(2);
    expect(totals[0]).toContain('350');
    expect(totals[0]).toContain('PLN');
    expect(totals[1]).toContain('500');
    expect(totals[1]).toContain('$');
  });

  it('ignores unknown money instead of counting it as zero', () => {
    expect(
      stageCurrencyTotals(
        [
          { ...deal('missing-currency', null), currency: null },
          { ...deal('missing-amount', null), amountCents: null },
        ],
        'en-US',
      ),
    ).toEqual([]);
  });
  it('separates Won and Lost outcomes from active pipeline stages', () => {
    expect(OPPORTUNITY_STAGES).toEqual(['new', 'qualified', 'proposal', 'negotiation']);
    expect(OPPORTUNITY_OUTCOMES).toEqual(['won', 'lost']);
    expect(transitionsForStageMove('negotiation', 'won')).toEqual(['win']);
    expect(transitionsForStageMove('qualified', 'won')).toBeNull();
    expect(transitionsForStageMove('qualified', 'lost')).toEqual(['lose']);
    expect(transitionsForStageMove('proposal', 'qualified')).toBeNull();
  });

  it('prioritizes overdue, due-today, upcoming, then unscheduled/no-activity deals', () => {
    const now = new Date(2030, 4, 10, 12);
    const task = (id: string, dueAt: string | null): CrmTask => ({
      id, subject: id, status: 'open', opportunityId: id, dueAt,
    });
    const rows = [
      deal('no-activity', null),
      deal('upcoming', null),
      deal('today', null),
      deal('overdue', null),
    ];
    const tasks = new Map<string, readonly CrmTask[]>([
      ['upcoming', [task('upcoming', '2030-05-12T10:00:00.000Z')]],
      ['today', [task('today', '2030-05-10T14:00:00.000Z')]],
      ['overdue', [task('overdue', '2030-05-09T10:00:00.000Z')]],
    ]);
    expect(sortOpportunitiesByActivity(rows, tasks, now).map((row) => row.id))
      .toEqual(['overdue', 'today', 'upcoming', 'no-activity']);
  });

  it('ignores completed tasks as the next activity', () => {
    const summary = getOpportunityActivitySummary([
      { id: 'done', subject: 'Finished call', status: 'done' },
    ]);
    expect(summary.kind).toBe('none');
    expect(summary.activeCount).toBe(0);
  });

  it('keeps an open task with no date visible as unscheduled', () => {
    const summary = getOpportunityActivitySummary([
      { id: 'unscheduled', subject: 'Send proposal', status: 'open' },
    ]);
    expect(summary.kind).toBe('unscheduled');
  });

});
