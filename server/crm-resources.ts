import { defineCompositeResource } from '@nocobase/authorization/core';
import { defineDatabasePermission } from '@nocobase/app-plugin-authorization/server';

/**
 * Application-owned CRM capabilities. Registration in the CRM provider only
 * declares what can be granted; it grants nothing. Role grants remain
 * administrator-managed through User management.
 */

const companyData = defineDatabasePermission((p) =>
  p
    .collection('crmCompanies')
    .read([
      'id',
      'name',
      'industry',
      'website',
      'phone',
      'email',
      'address',
      'ownerId',
      'nip',
      'regon',
      'krs',
      'legalForm',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      'vatLookupStatus',
      'vatLookupStatusChangedAt',
      'vatLookupDate',
      'vatLookupCompletedAt',
      'vatRequestId',
      'vatLookupError',
    ])
    .create([
      'name',
      'industry',
      'website',
      'phone',
      'email',
      'address',
      'nip',
      'regon',
      'krs',
      'legalForm',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      // Private server-maintained fields. The custom company endpoints accept
      // neither field from clients; they are excluded from the read grant.
      'vatLookupSnapshot',
      'vatLookupManualFields',
    ])
    .update([
      'name',
      'industry',
      'website',
      'phone',
      'email',
      'address',
      'nip',
      'regon',
      'krs',
      'legalForm',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      'vatLookupSnapshot',
      'vatLookupManualFields',
    ])
    .delete(),
);

const companyVatLookupData = defineDatabasePermission((p) =>
  p
    .collection('crmCompanies')
    .read([
      'id',
      'name',
      'nip',
      'regon',
      'krs',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      'vatLookupStatus',
      'vatLookupSnapshot',
      'vatLookupManualFields',
    ]),
);

const companyPickerData = defineDatabasePermission((p) =>
  p.collection('crmCompanies').read(['id', 'name']),
);

const opportunityPickerData = defineDatabasePermission((p) =>
  p.collection('crmOpportunities').read(['id', 'companyId', 'title']),
);

const taskPickerData = defineDatabasePermission((p) =>
  p
    .collection('crmTasks')
    .read(['id', 'subject', 'status', 'companyId', 'opportunityId', 'leadId']),
);

const leadFields = [
  'id',
  'title',
  'companyId',
  'contactId',
  'labels',
  'ownerId',
  'convertedOpportunityId',
  'convertedAt',
  'sourceMailAccountId',
  'sourceMailMessageId',
  'sourceMailSender',
  'sourceMailReceivedAt',
  'rejectedAt',
  'intakeSource',
  'intakeSummary',
  'requestedOutcome',
  'prospectStatus',
] as const;

const leadIntakeFields = [
  'intakeSource',
  'intakeSummary',
  'requestedOutcome',
] as const;

const leadData = defineDatabasePermission((p) =>
  p.collection('crmLeads').read(leadFields),
);

const leadPickerData = defineDatabasePermission((p) =>
  p.collection('crmLeads').read(['id', 'title', 'companyId', 'contactId']),
);

const leadCreateData = defineDatabasePermission((p) =>
  p
    .collection('crmLeads')
    .read(['id'])
    .create(['title', 'companyId', 'contactId', 'labels', ...leadIntakeFields]),
);

const leadEditData = defineDatabasePermission((p) =>
  p
    .collection('crmLeads')
    .read(leadFields)
    // Rejecting a lead is an edit decision; the reject route enforces that
    // only an undecided lead can be rejected.
    .update([
      'title',
      'companyId',
      'contactId',
      'labels',
      'rejectedAt',
      ...leadIntakeFields,
      'prospectStatus',
    ]),
);

const leadConvertData = defineDatabasePermission((p) =>
  p
    .collection('crmLeads')
    .read(leadFields)
    .update(['convertedOpportunityId', 'convertedAt', 'prospectStatus']),
);

const relationshipFields = [
  'id',
  'leadId',
  'opportunityId',
  'contactId',
  'companyId',
  'partyRole',
  'ownerId',
] as const;

const relationshipData = defineDatabasePermission((p) =>
  p
    .collection('crmClientRelationships')
    .read(relationshipFields)
    .create(['leadId', 'opportunityId', 'contactId', 'companyId', 'partyRole'])
    .update(['partyRole', 'contactId', 'companyId'])
    .delete(),
);

const contactData = defineDatabasePermission((p) =>
  p
    .collection('crmContacts')
    .read([
      'id',
      'companyId',
      'firstName',
      'lastName',
      'email',
      'phone',
      'title',
      'ownerId',
    ])
    .create(['companyId', 'firstName', 'lastName', 'email', 'phone', 'title'])
    .update(['firstName', 'lastName', 'email', 'phone', 'title'])
    .delete(),
);

const contactPickerData = defineDatabasePermission((p) =>
  p
    .collection('crmContacts')
    .read(['id', 'companyId', 'firstName', 'lastName']),
);

const opportunityData = defineDatabasePermission((p) =>
  p
    .collection('crmOpportunities')
    .read([
      'id',
      'companyId',
      'contactId',
      'title',
      'amountCents',
      'expectedCloseDate',
      'currency',
      'stage',
      'statusChangedAt',
      'lifecycleVersion',
      'lifecycleDefinition',
      'ownerId',
    ])
    .create([
      'companyId',
      'contactId',
      'title',
      'amountCents',
      'expectedCloseDate',
      'currency',
    ])
    .update(['title', 'amountCents', 'expectedCloseDate', 'currency'])
    .delete(),
);

const taskData = defineDatabasePermission((p) =>
  p
    .collection('crmTasks')
    .read([
      'id',
      'subject',
      'description',
      'dueAt',
      'status',
      'statusChangedAt',
      'ownerId',
      'companyId',
      'opportunityId',
      'contactId',
      'leadId',
    ])
    .create([
      // The application-owned activity route derives these internal values;
      // its strict request schema controls what the caller may supply.
      'id',
      'subject',
      'description',
      'dueAt',
      'status',
      'statusChangedAt',
      'ownerId',
      'companyId',
      'opportunityId',
      'contactId',
      'leadId',
    ])
    .update(['subject', 'description', 'dueAt', 'status'])
    .delete(),
);

const taskTimeLookupData = defineDatabasePermission((p) =>
  p.collection('crmTasks').read(['id']),
);

const taskTimeEntryData = defineDatabasePermission((p) =>
  p
    .collection('crmTaskTimeEntries')
    .read([
      'id',
      'taskId',
      'userId',
      'startedAt',
      'endedAt',
      'durationSeconds',
      'note',
      'tags',
    ])
    .create(['taskId', 'startedAt', 'endedAt', 'note', 'tags']),
);

export const companyResource = defineCompositeResource(
  'crm.companies',
  (resource) =>
    resource
      .title('Companies')
      .action('view', (action) =>
        action.title('View').grant('companies', companyData),
      )
      .action('create', (action) =>
        action.title('Create').grant('companies', companyData),
      )
      .action('edit', (action) =>
        action.title('Edit').grant('companies', companyData),
      )
      .action('refreshVat', (action) =>
        action
          .title('Refresh VAT data')
          .grant('companies', companyVatLookupData),
      )
      .action('delete', (action) =>
        action.title('Delete').grant('companies', companyData),
      ),
);

export const contactResource = defineCompositeResource(
  'crm.contacts',
  (resource) =>
    resource
      .title('Contacts')
      .action('view', (action) =>
        action.title('View').grant('contacts', contactData),
      )
      .action('create', (action) =>
        action
          .title('Create')
          .grant('contacts', contactData)
          .grant('companies', companyPickerData),
      )
      .action('edit', (action) =>
        action.title('Edit').grant('contacts', contactData),
      )
      .action('delete', (action) =>
        action.title('Delete').grant('contacts', contactData),
      ),
);

export const opportunityResource = defineCompositeResource(
  'crm.opportunities',
  (resource) =>
    resource
      .title('Opportunities')
      .action('view', (action) =>
        action.title('View').grant('opportunities', opportunityData),
      )
      .action('create', (action) =>
        action
          .title('Create')
          .grant('opportunities', opportunityData)
          .grant('companies', companyPickerData)
          .grant('contacts', contactPickerData)
          .grant('clientRelationships', relationshipData),
      )
      .action('edit', (action) =>
        action.title('Edit').grant('opportunities', opportunityData),
      )
      .action('advance', (action) =>
        action.title('Advance stage').grant('opportunities', opportunityData),
      )
      .action('delete', (action) =>
        action.title('Delete').grant('opportunities', opportunityData),
      ),
);

export const taskResource = defineCompositeResource('crm.tasks', (resource) =>
  resource
    .title('Tasks')
    .action('view', (action) => action.title('View').grant('tasks', taskData))
    .action('create', (action) =>
      action
        .title('Create')
        .grant('tasks', taskData)
        .grant('companies', companyPickerData)
        .grant('contacts', contactPickerData)
        .grant('opportunities', opportunityPickerData),
    )
    .action('edit', (action) => action.title('Edit').grant('tasks', taskData))
    .action('trackTime', (action) =>
      action
        .title('Track time')
        .grant('tasks', taskTimeLookupData)
        .grant('timeEntries', taskTimeEntryData),
    )
    .action('delete', (action) =>
      action.title('Delete').grant('tasks', taskData),
    ),
);

const matterFields = [
  'id',
  'matterNumber',
  'title',
  'description',
  'status',
  'clientCompanyId',
  'clientContactId',
  'leadId',
  'opportunityId',
  'ownerId',
  'openedAt',
  'closedAt',
] as const;

const matterData = defineDatabasePermission((p) =>
  p
    .collection('crmMatters')
    .read(matterFields)
    .create([
      'matterNumber',
      'title',
      'description',
      'status',
      'clientCompanyId',
      'clientContactId',
      'leadId',
      'opportunityId',
    ])
    .update([
      'matterNumber',
      'title',
      'description',
      'status',
      'clientCompanyId',
      'clientContactId',
      'leadId',
      'opportunityId',
      'closedAt',
    ])
    .delete(),
);

export const leadResource = defineCompositeResource('crm.leads', (resource) =>
  resource
    .title('Leads')
    .action('view', (action) => action.title('View').grant('leads', leadData))
    .action('viewRelated', (action) =>
      action
        .title('View related')
        .grant('leads', leadData)
        .grant('companies', companyPickerData)
        .grant('contacts', contactPickerData)
        .grant('clientRelationships', relationshipData)
        .grant('tasks', taskPickerData),
    )
    .action('create', (action) =>
      action
        .title('Create')
        .grant('leads', leadCreateData)
        .grant('companies', companyPickerData)
        .grant('contacts', contactPickerData)
        .grant('clientRelationships', relationshipData),
    )
    .action('edit', (action) =>
      action
        .title('Edit')
        .grant('leads', leadEditData)
        .grant('companies', companyPickerData)
        .grant('contacts', contactPickerData)
        .grant('clientRelationships', relationshipData),
    )
    .action('convert', (action) =>
      action.title('Convert').grant('leads', leadConvertData),
    )
    .action('linkTask', (action) =>
      action
        .title('Link task')
        .grant('leads', leadData)
        .grant('tasks', taskPickerData),
    )
    .action('linkMatter', (action) =>
      action
        .title('Link matter')
        .grant('leads', leadData)
        .grant('matters', matterData)
        .grant('companies', companyPickerData)
        .grant('contacts', contactPickerData),
    ),
);

const legalCaseFields = [
  'id',
  'caseNumber',
  'title',
  'status',
  'ownerId',
] as const;

const legalCasePickerData = defineDatabasePermission((p) =>
  p.collection('crmLegalCases').read(legalCaseFields),
);

const legalCaseManageData = defineDatabasePermission((p) =>
  p
    .collection('crmLegalCases')
    .read(legalCaseFields)
    .create(['id', 'caseNumber', 'title', 'status', 'ownerId']),
);

const legalDeadlineFields = [
  'id',
  'title',
  'type',
  'dueAt',
  'caseId',
  'source',
  'calculationBasis',
  'responsibleId',
  'verificationStatus',
  'fulfillmentStatus',
  'notes',
  'isCritical',
  'confirmedById',
  'confirmedAt',
  'confirmationOutcome',
  'confirmationNote',
  'ownerId',
  'createdAt',
] as const;

const legalDeadlineEditFields = [
  'title',
  'type',
  'dueAt',
  'caseId',
  'source',
  'calculationBasis',
  'responsibleId',
  'verificationStatus',
  'fulfillmentStatus',
  'notes',
  'isCritical',
] as const;

const legalDeadlineData = defineDatabasePermission((p) =>
  p
    .collection('crmLegalDeadlines')
    .read(legalDeadlineFields)
    // The application-owned create route derives these values; its strict
    // request schema controls what the caller may supply.
    .create(legalDeadlineFields)
    .update(legalDeadlineEditFields)
    .delete(),
);

const legalDeadlineEventFields = [
  'id',
  'deadlineId',
  'field',
  'fromValue',
  'toValue',
  'changedById',
  'changedAt',
] as const;

// The audit trail is written by the deadline update route only; the register
// grants reading it, never changing it.
const legalDeadlineEventData = defineDatabasePermission((p) =>
  p.collection('crmLegalDeadlineEvents').read(legalDeadlineEventFields),
);

export const legalDeadlineResource = defineCompositeResource(
  'crm.legalDeadlines',
  (resource) =>
    resource
      .title('Legal deadlines')
      .action('view', (action) =>
        action
          .title('View')
          .grant('deadlines', legalDeadlineData)
          .grant('events', legalDeadlineEventData)
          .grant('cases', legalCasePickerData),
      )
      .action('create', (action) =>
        action
          .title('Create')
          .grant('deadlines', legalDeadlineData)
          .grant('cases', legalCaseManageData),
      )
      .action('edit', (action) =>
        action
          .title('Edit')
          .grant('deadlines', legalDeadlineData)
          .grant('events', legalDeadlineEventData)
          .grant('cases', legalCasePickerData),
      )
      .action('delete', (action) =>
        action.title('Delete').grant('deadlines', legalDeadlineData),
      ),
);

export const clientRelationshipResource = defineCompositeResource(
  'crm.clientRelationships',
  (resource) =>
    resource
      .title('Client relationships')
      .action('view', (action) =>
        action.title('View').grant('clientRelationships', relationshipData),
      )
      .action('create', (action) =>
        action
          .title('Create')
          .grant('clientRelationships', relationshipData)
          .grant('leads', leadPickerData)
          .grant('opportunities', opportunityPickerData)
          .grant('companies', companyPickerData)
          .grant('contacts', contactPickerData),
      )
      .action('edit', (action) =>
        action.title('Edit').grant('clientRelationships', relationshipData),
      )
      .action('delete', (action) =>
        action.title('Delete').grant('clientRelationships', relationshipData),
      ),
);

export const matterResource = defineCompositeResource(
  'crm.matters',
  (resource) =>
    resource
      .title('Legal matters')
      .action('view', (action) =>
        action.title('View').grant('matters', matterData),
      )
      .action('create', (action) =>
        action
          .title('Create')
          .grant('matters', matterData)
          .grant('companies', companyPickerData)
          .grant('contacts', contactPickerData)
          .grant('leads', leadPickerData)
          .grant('opportunities', opportunityPickerData),
      )
      .action('edit', (action) =>
        action.title('Edit').grant('matters', matterData),
      )
      .action('delete', (action) =>
        action.title('Delete').grant('matters', matterData),
      ),
);
