import { defineLifecycle, type LifecycleRecord } from '@nocobase/lifecycle';

/**
 * Opportunity sales pipeline. Stages move only through `runtime.fire()`;
 * forms and CRUD must never write `stage` directly. Task status stays a
 * plain editable field: follow-up work has no protected transitions, so it
 * deliberately has no lifecycle.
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
  // Stable process identity: every version keeps these fields so records
  // bound to an older version stay readable.
  key: 'crmOpportunities',
  version: 1,
  collection: 'crmOpportunities',
  definitionField: 'lifecycleDefinition',
  versionField: 'lifecycleVersion',
  stateField: 'stage',
  initial: 'new',
  states: [
    'new',
    'qualified',
    'proposal',
    'negotiation',
    { name: 'won', final: true },
    { name: 'lost', final: true },
  ],
  transitions: {
    qualify: { from: 'new', to: 'qualified', manual: true },
    propose: { from: 'qualified', to: 'proposal', manual: true },
    negotiate: { from: 'proposal', to: 'negotiation', manual: true },
    win: { from: 'negotiation', to: 'won', manual: true },
    lose: {
      from: ['new', 'qualified', 'proposal', 'negotiation'],
      to: 'lost',
      manual: true,
    },
  },
});
