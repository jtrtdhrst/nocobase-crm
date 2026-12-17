import { describe, expect, it } from 'vitest';

import {
  closeDateState,
  formatDateOnly,
  opportunitySummary,
  sortOpportunitiesByCloseDate,
  stageCurrencyTotals,
} from '../../client/pages/crm/opportunity-board-utils.js';
import type { CrmOpportunity } from '../../client/pages/crm/model.js';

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

  it('formats a close date for the interface language and rejects invalid ones', () => {
    expect(formatDateOnly('2030-05-01', 'en-US')).toBe('May 1, 2030');
    expect(formatDateOnly('2030-13-05', 'en-US')).toBeNull();
    expect(formatDateOnly(null, 'en-US')).toBeNull();
  });

  it('reads an open close date against today, and none for a final stage', () => {
    const today = new Date(2030, 4, 1);
    expect(
      closeDateState({ stage: 'new', expectedCloseDate: '2030-04-30' }, today),
    ).toBe('overdue');
    expect(
      closeDateState({ stage: 'new', expectedCloseDate: '2030-05-01' }, today),
    ).toBe('today');
    expect(
      closeDateState({ stage: 'new', expectedCloseDate: '2030-05-02' }, today),
    ).toBe('upcoming');
    expect(
      closeDateState({ stage: 'won', expectedCloseDate: '2030-04-30' }, today),
    ).toBeNull();
    expect(
      closeDateState({ stage: 'new', expectedCloseDate: null }, today),
    ).toBeNull();
  });

  it('summarizes the pipeline while keeping each currency apart', () => {
    const summary = opportunitySummary(
      [
        { ...deal('open', null, 'PLN', 10000), stage: 'new' },
        { ...deal('won', null, 'PLN', 25000), stage: 'won' },
        { ...deal('lost', null, 'USD', 50000), stage: 'lost' },
      ],
      'en-US',
    );
    expect(summary).toMatchObject({ total: 3, active: 1, won: 1, lost: 1 });
    expect(summary.openValue).toHaveLength(1);
    expect(summary.openValue[0]).toContain('100');
    expect(summary.wonValue).toHaveLength(1);
    expect(summary.wonValue[0]).toContain('250');
  });
});
