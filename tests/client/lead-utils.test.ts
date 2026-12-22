import { describe, expect, it } from 'vitest';

import type { CrmLead } from '../../client/pages/crm/model.js';
import {
  leadHistory,
  leadLabelTone,
  leadLabels,
} from '../../client/pages/crm/lead-utils.js';

const baseLead: CrmLead = {
  id: 'lead-1',
  title: 'Interested in a contract review',
  labels: [],
  ownerId: 'user-1',
};

describe('leadHistory', () => {
  it('lists the recorded milestones newest first', () => {
    expect(
      leadHistory({
        ...baseLead,
        sourceMailReceivedAt: '2026-12-01T08:00:00.000Z',
        convertedAt: '2026-12-03T10:00:00.000Z',
      }),
    ).toEqual([
      { kind: 'converted', at: '2026-12-03T10:00:00.000Z' },
      { kind: 'received', at: '2026-12-01T08:00:00.000Z' },
    ]);
  });

  it('shows a rejection as its own milestone', () => {
    expect(
      leadHistory({ ...baseLead, rejectedAt: '2026-12-02T09:30:00.000Z' }),
    ).toEqual([{ kind: 'rejected', at: '2026-12-02T09:30:00.000Z' }]);
  });

  it('invents no event for a lead without timestamps', () => {
    expect(leadHistory(baseLead)).toEqual([]);
  });

  it('skips a timestamp that cannot be read', () => {
    expect(leadHistory({ ...baseLead, convertedAt: 'not-a-date' })).toEqual([]);
  });
});

describe('leadLabels', () => {
  it('keeps only non-empty strings', () => {
    expect(
      leadLabels({
        ...baseLead,
        labels: ['HOT', ' ', '', 42 as unknown as string, 'WARM'] as string[],
      }),
    ).toEqual(['HOT', 'WARM']);
  });

  it('treats a missing label list as empty', () => {
    expect(leadLabels({ ...baseLead, labels: null })).toEqual([]);
  });
});

describe('leadLabelTone', () => {
  it.each([
    ['HOT LEAD', 'warning'],
    ['cold', 'neutral'],
    ['Warm', 'info'],
    ['website', 'info'],
    ['VIP', 'success'],
  ] as const)('gives %s the %s tone', (label, tone) => {
    expect(leadLabelTone(label)).toBe(tone);
  });
});
