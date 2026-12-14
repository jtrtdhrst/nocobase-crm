import { defineLifecycle, type LifecycleRecord } from '@nocobase/lifecycle';

/**
 * Opportunity sales pipeline. Stages move only through `runtime.fire()`;
 * forms and CRUD must never write `stage` directly. Task status stays a
 * plain editable field: follow-up work has no protected transitions, so it
 * deliberately has no lifecycle.
 *
 * Movement is free in both directions (owner decision, 2026-12-14): a card
 * dropped on an earlier column steps back, and Won/Lost can be reopened.
 * This definition has no effects, triggers or parameters, so the added
 * reverse transitions do not change the meaning of recorded history; they
 * were added in place instead of as a v2 because existing opportunities are
 * bound to this definition and must get the new policy too.
 */

export type OpportunityStage =
  'new' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost';

export interface CrmOpportunityRecord extends LifecycleRecord {
  stage: OpportunityStage;
  title: string;
}

type OpportunityTypes = {
  record: CrmOpportunityRecord;
  state: OpportunityStage;
  parameters: Record<string, never>;
  services: Record<string, never>;
};

export const opportunityLifecycle = defineLifecycle<OpportunityTypes>({
  name: 'crmOpportunities',
  version: 1,
  definitionField: 'lifecycleDefinition',
  stateField: 'stage',
  initial: 'new',
  states: [
    'new',
    'qualified',
    'proposal',
    'negotiation',
    // Not final: Won and Lost can be reopened by dragging the card back.
    'won',
    'lost',
  ],
  transitions: {
    qualify: { from: 'new', to: 'qualified', manual: true },
    propose: { from: 'qualified', to: 'proposal', manual: true },
    negotiate: { from: 'proposal', to: 'negotiation', manual: true },
    win: { from: 'negotiation', to: 'won', manual: true },
    lose: {
      from: ['new', 'qualified', 'proposal', 'negotiation', 'won'],
      to: 'lost',
      manual: true,
    },
    dequalify: { from: 'qualified', to: 'new', manual: true },
    unpropose: { from: 'proposal', to: 'qualified', manual: true },
    unnegotiate: { from: 'negotiation', to: 'proposal', manual: true },
    unwin: { from: 'won', to: 'negotiation', manual: true },
    reopen: { from: 'lost', to: 'new', manual: true },
  },
});
