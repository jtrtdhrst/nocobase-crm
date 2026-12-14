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
    ])
    .create(['name', 'industry', 'website', 'phone', 'email', 'address'])
    .update(['name', 'industry', 'website', 'phone', 'email', 'address'])
    .delete(),
);

const companyPickerData = defineDatabasePermission((p) =>
  p.collection('crmCompanies').read(['id', 'name']),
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
    ])
    .create([
      // CRM routes derive internal fields; strict request schemas control which values callers may choose.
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
    ])
    .update(['subject', 'description', 'dueAt', 'status'])
    .delete(),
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
          .grant('companies', companyPickerData),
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
        .grant('companies', companyPickerData),
    )
    .action('edit', (action) => action.title('Edit').grant('tasks', taskData))
    .action('delete', (action) =>
      action.title('Delete').grant('tasks', taskData),
    ),
);
