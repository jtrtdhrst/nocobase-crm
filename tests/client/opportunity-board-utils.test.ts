import { describe, expect, it } from 'vitest';

import {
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
});
