import { describe, expect, it } from 'vitest';

import {
  moveOpportunityToStage,
  OPPORTUNITY_OUTCOMES,
  OPPORTUNITY_STAGES,
  transitionsForStageMove,
  type CrmOpportunity,
} from '../../client/pages/crm/model.js';

type ApiClientArg = Parameters<typeof moveOpportunityToStage>[0];

describe('opportunity kanban stage moves', () => {
  it('lists active stages as columns and terminal outcomes separately', () => {
    expect(OPPORTUNITY_STAGES).toEqual([
      'new',
      'qualified',
      'proposal',
      'negotiation',
    ]);
    expect(OPPORTUNITY_OUTCOMES).toEqual(['won', 'lost']);
  });

  it('fires one transition for the next stage', () => {
    expect(transitionsForStageMove('new', 'qualified')).toEqual(['qualify']);
    expect(transitionsForStageMove('negotiation', 'won')).toEqual(['win']);
  });

  it('fires each step when dropping further forward and only wins from Negotiation', () => {
    expect(transitionsForStageMove('new', 'proposal')).toEqual(['qualify', 'propose']);
    expect(transitionsForStageMove('new', 'negotiation')).toEqual([
      'qualify',
      'propose',
      'negotiate',
    ]);
    expect(transitionsForStageMove('new', 'won')).toBeNull();
    expect(transitionsForStageMove('negotiation', 'won')).toEqual(['win']);
  });

  it('fires lose from any open stage', () => {
    expect(transitionsForStageMove('new', 'lost')).toEqual(['lose']);
    expect(transitionsForStageMove('negotiation', 'lost')).toEqual(['lose']);
  });

  it('is a no-op in the same column', () => {
    expect(transitionsForStageMove('qualified', 'qualified')).toEqual([]);
  });

  it('chains multi-stage moves on the version each fire response returns', async () => {
    const opportunity: CrmOpportunity = {
      id: 'opp-1',
      companyId: 'company-1',
      title: 'Kanban demo deal',
      stage: 'new',
      lifecycleVersion: 0,
    };
    const bodies: Array<Record<string, unknown>> = [];
    const api = {
      request: async ({ body }: { body: string }) => {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        bodies.push(parsed);
        // The fire route answers with the lifecycle view: state + version.
        return parsed.transition === 'qualify'
          ? { data: { state: 'qualified', version: 1 } }
          : { data: { state: 'proposal', version: 2 } };
      },
    } as unknown as ApiClientArg;
    await moveOpportunityToStage(api, opportunity, 'proposal');
    expect(bodies).toEqual([
      { transition: 'qualify', expectVersion: 0 },
      { transition: 'propose', expectVersion: 1 },
    ]);
  });

  it('refuses backward moves and moves out of final stages', () => {
    expect(transitionsForStageMove('proposal', 'new')).toBeNull();
    expect(transitionsForStageMove('won', 'lost')).toBeNull();
    expect(transitionsForStageMove('lost', 'new')).toBeNull();
    expect(transitionsForStageMove('new', 'unknown')).toBeNull();
  });
});
