import { defineCompositeResource } from '@nocobase/authorization/core';
import { defineDatabasePermission } from '@nocobase/app-plugin-authorization/server';

/**
 * Application-owned CRM capabilities. Registration in the CRM provider only
 * declares what can be granted; it grants nothing. Role grants remain
 * administrator-managed through User management.
 */

const companyIdentityFields = ['nip', 'regon', 'krs', 'legalForm'] as const;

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
      ...companyIdentityFields,
    ])
    .create([
      'name',
      'industry',
      'website',
      'phone',
      'email',
      'address',
      ...companyIdentityFields,
    ])
    .update([
      'name',
      'industry',
      'website',
      'phone',
      'email',
      'address',
      ...companyIdentityFields,
    ])
    .delete(),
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
    .update([
      'title',
      'companyId',
      'contactId',
      'labels',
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
    ),
);

export const clientRelationshipResource = defineCompositeResource(
  'crm.clientRelationships',
  (resource) =>
    resource
      .title('Client relationships')
      .action('view', (action) =>
        action
          .title('View')
          .grant('clientRelationships', relationshipData),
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
        action
          .title('Edit')
          .grant('clientRelationships', relationshipData),
      )
      .action('delete', (action) =>
        action
          .title('Delete')
          .grant('clientRelationships', relationshipData),
      ),
);
