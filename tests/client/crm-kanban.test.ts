import { describe, expect, it } from 'vitest';

import {
  OPPORTUNITY_STAGES,
  transitionsForStageMove,
} from '../../client/pages/crm/model.js';

describe('opportunity kanban stage moves', () => {
  it('lists every pipeline stage as a column', () => {
    expect(OPPORTUNITY_STAGES).toEqual([
      'new',
      'qualified',
      'proposal',
      'negotiation',
      'won',
      'lost',
    ]);
  });

  it('fires one transition for the next stage', () => {
    expect(transitionsForStageMove('new', 'qualified')).toEqual(['qualify']);
    expect(transitionsForStageMove('negotiation', 'won')).toEqual(['win']);
  });

  it('fires each step when dropping further forward', () => {
    expect(transitionsForStageMove('new', 'proposal')).toEqual(['qualify', 'propose']);
    expect(transitionsForStageMove('new', 'won')).toEqual([
      'qualify',
      'propose',
      'negotiate',
      'win',
    ]);
  });

  it('fires lose from any open stage', () => {
    expect(transitionsForStageMove('new', 'lost')).toEqual(['lose']);
    expect(transitionsForStageMove('negotiation', 'lost')).toEqual(['lose']);
  });

  it('is a no-op in the same column', () => {
    expect(transitionsForStageMove('qualified', 'qualified')).toEqual([]);
  });

  it('refuses backward moves and moves out of final stages', () => {
    expect(transitionsForStageMove('proposal', 'new')).toBeNull();
    expect(transitionsForStageMove('won', 'lost')).toBeNull();
    expect(transitionsForStageMove('lost', 'new')).toBeNull();
    expect(transitionsForStageMove('new', 'unknown')).toBeNull();
  });
});
