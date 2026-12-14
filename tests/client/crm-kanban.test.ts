import { describe, expect, it } from 'vitest';

import {
  moveOpportunityToStage,
  OPPORTUNITY_STAGES,
  transitionsForStageMove,
  type CrmOpportunity,
} from '../../client/pages/crm/model.js';

type ApiClientArg = Parameters<typeof moveOpportunityToStage>[0];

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
    expect(transitionsForStageMove('new', 'proposal')).toEqual([
      'qualify',
      'propose',
    ]);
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

  it('chains backward moves on the version each fire response returns', async () => {
    const opportunity: CrmOpportunity = {
      id: 'opp-1',
      companyId: 'company-1',
      title: 'Kanban demo deal',
      stage: 'proposal',
      lifecycleVersion: 5,
    };
    const bodies: Array<Record<string, unknown>> = [];
    const api = {
      request: async ({ body }: { body: string }) => {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        bodies.push(parsed);
        return parsed.transition === 'unpropose'
          ? { data: { state: 'qualified', version: 6 } }
          : { data: { state: 'new', version: 7 } };
      },
    } as unknown as ApiClientArg;
    await moveOpportunityToStage(api, opportunity, 'new');
    expect(bodies).toEqual([
      { transition: 'unpropose', expectVersion: 5 },
      { transition: 'dequalify', expectVersion: 6 },
    ]);
  });

  it('fires each step backward when dropping on an earlier stage', () => {
    expect(transitionsForStageMove('proposal', 'qualified')).toEqual([
      'unpropose',
    ]);
    expect(transitionsForStageMove('proposal', 'new')).toEqual([
      'unpropose',
      'dequalify',
    ]);
    expect(transitionsForStageMove('won', 'negotiation')).toEqual(['unwin']);
    expect(transitionsForStageMove('won', 'new')).toEqual([
      'unwin',
      'unnegotiate',
      'unpropose',
      'dequalify',
    ]);
  });

  it('moves out of won and lost instead of refusing them', () => {
    expect(transitionsForStageMove('won', 'lost')).toEqual(['lose']);
    expect(transitionsForStageMove('lost', 'new')).toEqual(['reopen']);
    expect(transitionsForStageMove('lost', 'proposal')).toEqual([
      'reopen',
      'qualify',
      'propose',
    ]);
    expect(transitionsForStageMove('lost', 'won')).toEqual([
      'reopen',
      'qualify',
      'propose',
      'negotiate',
      'win',
    ]);
  });

  it('refuses only unknown stages', () => {
    expect(transitionsForStageMove('new', 'unknown')).toBeNull();
    expect(transitionsForStageMove('unknown', 'new')).toBeNull();
  });
});
