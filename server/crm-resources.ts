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
      'address',
      'ownerId',
      'nip',
      'regon',
      'krs',
      'legalForm',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      'legalName',
      'tradingName',
      'businessStatus',
      'businessStartDate',
      'businessEndDate',
      'primaryPkdCode',
      'pkdCodes',
      'activityAddresses',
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
      'address',
      'nip',
      'regon',
      'krs',
      'legalForm',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      'legalName',
      'tradingName',
      'businessStatus',
      'businessStartDate',
      'businessEndDate',
      'primaryPkdCode',
      'pkdCodes',
      'activityAddresses',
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
      'address',
      'nip',
      'regon',
      'krs',
      'legalForm',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
      'legalName',
      'tradingName',
      'businessStatus',
      'businessStartDate',
      'businessEndDate',
      'primaryPkdCode',
      'pkdCodes',
      'activityAddresses',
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
    .read([
      'id',
      'subject',
      'status',
      'companyId',
      'opportunityId',
      'leadId',
      'projectId',
    ]),
);

const projectPickerData = defineDatabasePermission((p) =>
  p
    .collection('crmProjects')
    .read(['id', 'title', 'status', 'sourceOpportunityId']),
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

/**
 * Delivery projects. A project is created only from a won opportunity by the
 * application's own action, so the create grant is what that action binds; the
 * `/crmProjects/create` route is refused to keep the opportunity the only
 * source.
 */
const projectFields = [
  'id',
  'title',
  'description',
  'sourceOpportunityId',
  'companyId',
  'contactId',
  'ownerId',
  'status',
  'createdAt',
  'updatedAt',
] as const;

const projectData = defineDatabasePermission((p) =>
  p
    .collection('crmProjects')
    .read(projectFields)
    .create([
      'id',
      'title',
      'description',
      'sourceOpportunityId',
      'companyId',
      'contactId',
      'ownerId',
      'status',
      'createdAt',
      'updatedAt',
    ])
    .update(['title', 'description', 'status']),
);

/** What a project action may read from the opportunity it was created from. */
const projectOpportunitySourceData = defineDatabasePermission((p) =>
  p
    .collection('crmOpportunities')
    .read([
      'id',
      'companyId',
      'contactId',
      'title',
      'amountCents',
      'currency',
      'stage',
      'statusChangedAt',
      'ownerId',
    ]),
);

const taskFields = [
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
  'projectId',
  'priority',
  'timeEstimateMinutes',
  'assigneeId',
] as const;

const taskData = defineDatabasePermission((p) =>
  p
    .collection('crmTasks')
    .read(taskFields)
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
      'projectId',
      'priority',
      'timeEstimateMinutes',
      'assigneeId',
    ])
    .update(['subject', 'description', 'dueAt', 'status'])
    .delete(),
);

/**
 * The Planner schedules existing tasks and creates new ones with a planned
 * interval. Blocks are private: the server always scopes reads and writes to
 * the signed-in user, whatever record scope the role grants.
 */
const scheduleBlockFields = [
  'id',
  'taskId',
  'userId',
  'startAt',
  'endAt',
  'timezone',
  'version',
  'createdAt',
  'updatedAt',
] as const;

const scheduleBlockData = defineDatabasePermission((p) =>
  p
    .collection('crmTaskScheduleBlocks')
    .read(scheduleBlockFields)
    .create(scheduleBlockFields)
    .update(['startAt', 'endAt', 'timezone', 'version', 'updatedAt'])
    .delete(),
);

const plannerTaskData = defineDatabasePermission((p) =>
  p
    .collection('crmTasks')
    .read(taskFields)
    .create([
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
      'priority',
      'timeEstimateMinutes',
      'assigneeId',
    ])
    .update([
      'subject',
      'description',
      'dueAt',
      'status',
      'statusChangedAt',
      'priority',
      'timeEstimateMinutes',
      'assigneeId',
    ]),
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

/**
 * Customer 360 reads the relationship around one Client Identity and owns
 * the supporting records (notes, legal matters, attachments) that have no
 * module of their own. These permissions grant reads only: the view action
 * must never hand out a write to companies, contacts or pipeline records.
 */
const customerCompanyViewData = defineDatabasePermission((p) =>
  p
    .collection('crmCompanies')
    .read([
      'id',
      'name',
      'industry',
      'website',
      'phone',
      'address',
      'ownerId',
      'nip',
      'regon',
      'krs',
      'vatStatus',
      'workingAddress',
      'residenceAddress',
    ]),
);

const customerContactViewData = defineDatabasePermission((p) =>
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
    ]),
);

const customerOpportunityViewData = defineDatabasePermission((p) =>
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
      'ownerId',
    ]),
);

const customerLeadViewData = defineDatabasePermission((p) =>
  p.collection('crmLeads').read(leadFields),
);

const customerTaskViewData = defineDatabasePermission((p) =>
  p.collection('crmTasks').read(taskFields),
);

const customerTimeEntryViewData = defineDatabasePermission((p) =>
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
    ]),
);

const customerTransitionViewData = defineDatabasePermission((p) =>
  p
    .collection('lifecycleTransitions')
    .read([
      'id',
      'lifecycle',
      'recordId',
      'transition',
      'from',
      'to',
      'actorId',
      'at',
      'version',
    ]),
);

const noteFields = [
  'id',
  'companyId',
  'contactId',
  'opportunityId',
  'leadId',
  'matterId',
  'kind',
  'title',
  'body',
  'direction',
  'address',
  'occurredAt',
  'ownerId',
  'createdAt',
] as const;

const noteViewData = defineDatabasePermission((p) =>
  p.collection('crmNotes').read(noteFields),
);

const noteCreateData = defineDatabasePermission((p) =>
  p
    .collection('crmNotes')
    .read(noteFields)
    .create([
      'id',
      'companyId',
      'contactId',
      'opportunityId',
      'leadId',
      'matterId',
      'kind',
      'title',
      'body',
      'direction',
      'address',
      'occurredAt',
      'ownerId',
      'createdAt',
    ]),
);

const noteEditData = defineDatabasePermission((p) =>
  p
    .collection('crmNotes')
    .read(noteFields)
    .update(['kind', 'title', 'body', 'direction', 'address', 'occurredAt']),
);

const noteDeleteData = defineDatabasePermission((p) =>
  p.collection('crmNotes').read(noteFields).delete(),
);

const attachmentFields = [
  'id',
  'filename',
  'ext',
  'mimeType',
  'size',
  'createdAt',
  'updatedAt',
  'companyId',
  'contactId',
  'ownerId',
] as const;

const attachmentViewData = defineDatabasePermission((p) =>
  p.collection('crmAttachments').read(attachmentFields),
);

const attachmentCreateData = defineDatabasePermission((p) =>
  p
    .collection('crmAttachments')
    .read(attachmentFields)
    .create([
      'id',
      'disk',
      'key',
      'filename',
      'ext',
      'mimeType',
      'size',
      'createdAt',
      'updatedAt',
      'companyId',
      'contactId',
      'ownerId',
    ]),
);

const attachmentDeleteData = defineDatabasePermission((p) =>
  p.collection('crmAttachments').read(attachmentFields).delete(),
);

const reviewFields = [
  'id',
  'companyId',
  'companyName',
  'legacyEmail',
  'status',
  'resolutionContactId',
  'resolvedAt',
  'resolvedBy',
  'decisionNote',
  'createdAt',
] as const;

const reviewViewData = defineDatabasePermission((p) =>
  p.collection('crmCompanyEmailMigrationReview').read(reviewFields),
);

const reviewResolveData = defineDatabasePermission((p) =>
  p
    .collection('crmCompanyEmailMigrationReview')
    .read(reviewFields)
    .update([
      'status',
      'resolutionContactId',
      'resolvedAt',
      'resolvedBy',
      'decisionNote',
    ]),
);

// Resolving a legacy address may write it to the chosen person, but never
// replaces an email that person already has.
const reviewContactData = defineDatabasePermission((p) =>
  p
    .collection('crmContacts')
    .read(['id', 'companyId', 'email'])
    .update(['email']),
);

/**
 * The technical queue left by the company-email migration. It is a separate
 * capability from the CRM company model: a role gets it only by explicit
 * grant, and the regular company endpoints never read or write it.
 */
export const companyEmailMigrationResource = defineCompositeResource(
  'crm.companyEmailMigration',
  (resource) =>
    resource
      .title('Company email migration')
      .action('view', (action) =>
        action.title('View').grant('reviews', reviewViewData),
      )
      .action('resolve', (action) =>
        action
          .title('Resolve')
          .grant('reviews', reviewResolveData)
          .grant('contacts', reviewContactData),
      ),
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

export const projectResource = defineCompositeResource(
  'crm.projects',
  (resource) =>
    resource
      .title('Projects')
      .action('view', (action) =>
        action
          .title('View')
          .grant('projects', projectData)
          .grant('opportunities', projectOpportunitySourceData)
          .grant('companies', companyPickerData)
          .grant('contacts', contactPickerData)
          .grant('tasks', taskPickerData),
      )
      .action('create', (action) =>
        action
          .title('Create')
          .grant('projects', projectData)
          .grant('opportunities', projectOpportunitySourceData)
          .grant('companies', companyPickerData)
          .grant('contacts', contactPickerData),
      )
      .action('edit', (action) =>
        action.title('Edit').grant('projects', projectData),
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
        .grant('opportunities', opportunityPickerData)
        .grant('projects', projectPickerData),
    )
    .action('edit', (action) => action.title('Edit').grant('tasks', taskData))
    .action('schedule', (action) =>
      action
        .title('Plan schedule')
        .grant('tasks', plannerTaskData)
        .grant('scheduleBlocks', scheduleBlockData)
        .grant('companies', companyPickerData)
        .grant('opportunities', opportunityPickerData)
        .grant('contacts', contactPickerData),
    )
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

// Customer 360 reads the client relationship around one company or person and
// owns the notes and attachments that support it. Legal matters stay in the
// Matters module: the profile reads them and links to them, it does not edit
// them through a second write path.
const customerMatterViewData = defineDatabasePermission((p) =>
  p.collection('crmMatters').read(matterFields),
);

export const customerResource = defineCompositeResource(
  'crm.customers',
  (resource) =>
    resource
      .title('Customer 360')
      .action('view', (action) =>
        action
          .title('View')
          .grant('companies', customerCompanyViewData)
          .grant('contacts', customerContactViewData)
          .grant('opportunities', customerOpportunityViewData)
          .grant('leads', customerLeadViewData)
          .grant('tasks', customerTaskViewData)
          .grant('timeEntries', customerTimeEntryViewData)
          .grant('transitions', customerTransitionViewData)
          .grant('notes', noteViewData)
          .grant('matters', customerMatterViewData)
          .grant('attachments', attachmentViewData),
      )
      .action('create', (action) =>
        action
          .title('Create')
          .grant('companies', customerCompanyViewData)
          .grant('contacts', customerContactViewData)
          .grant('notes', noteCreateData)
          .grant('matters', customerMatterViewData)
          .grant('attachments', attachmentCreateData),
      )
      .action('edit', (action) =>
        action
          .title('Edit')
          .grant('companies', customerCompanyViewData)
          .grant('contacts', customerContactViewData)
          .grant('notes', noteEditData)
          .grant('matters', customerMatterViewData),
      )
      .action('delete', (action) =>
        action
          .title('Delete')
          .grant('companies', customerCompanyViewData)
          .grant('contacts', customerContactViewData)
          .grant('notes', noteDeleteData)
          .grant('attachments', attachmentDeleteData),
      ),
);
