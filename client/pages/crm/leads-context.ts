import type {
  CrmApiClient,
  CrmCompany,
  CrmContact,
  CrmLead,
  CrmTask,
} from './model.js';

export interface LeadsInboxOutletContext {
  readonly companies: readonly CrmCompany[];
  readonly contacts: readonly CrmContact[];
  readonly api: CrmApiClient;
  readonly leads: readonly CrmLead[];
  readonly loading: boolean;
  readonly errorStatus?: number;
  readonly refreshLeads: () => Promise<void>;
}

export interface LeadDetailOutletContext extends LeadsInboxOutletContext {
  readonly lead: CrmLead;
  readonly tasks: readonly CrmTask[];
  readonly tasksLoading: boolean;
  readonly tasksError: boolean;
  readonly refreshTasks: () => Promise<void>;
}
