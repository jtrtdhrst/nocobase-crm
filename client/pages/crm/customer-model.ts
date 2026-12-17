import type { CrmApiClient } from './model.js';

/** The two Client Identity kinds: Customer 360 opens a company or a person. */
export type CustomerKind = 'company' | 'contact';

export interface CustomerCompany {
  readonly id: string;
  readonly name?: string | null;
  readonly industry?: string | null;
  readonly website?: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly address?: string | null;
  readonly ownerId?: string | null;
  readonly nip?: string | null;
  readonly regon?: string | null;
  readonly krs?: string | null;
  readonly vatStatus?: string | null;
  readonly workingAddress?: string | null;
  readonly residenceAddress?: string | null;
}

export interface CustomerContact {
  readonly id: string;
  readonly companyId?: string | null;
  readonly firstName?: string | null;
  readonly lastName?: string | null;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly title?: string | null;
  readonly ownerId?: string | null;
}

export interface CustomerOpportunity {
  readonly id: string;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly title?: string | null;
  readonly amountCents?: number | null;
  readonly expectedCloseDate?: string | null;
  readonly currency?: string | null;
  readonly stage?: string | null;
  readonly statusChangedAt?: string | null;
  readonly lifecycleVersion?: number | null;
  readonly ownerId?: string | null;
}

export interface CustomerLead {
  readonly id: string;
  readonly title?: string | null;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly labels?: readonly string[] | null;
  readonly ownerId?: string | null;
  readonly convertedOpportunityId?: string | null;
  readonly convertedAt?: string | null;
  readonly sourceMailAccountId?: string | null;
  readonly sourceMailMessageId?: string | null;
  readonly sourceMailSender?: string | null;
  readonly sourceMailReceivedAt?: string | null;
  readonly rejectedAt?: string | null;
}

export interface CustomerTask {
  readonly id: string;
  readonly subject?: string | null;
  readonly description?: string | null;
  readonly dueAt?: string | null;
  readonly status?: string | null;
  readonly statusChangedAt?: string | null;
  readonly ownerId?: string | null;
  readonly companyId?: string | null;
  readonly opportunityId?: string | null;
  readonly contactId?: string | null;
  readonly leadId?: string | null;
}

export interface CustomerTimeEntry {
  readonly id: string;
  readonly taskId: string;
  readonly userId?: string | null;
  readonly startedAt?: string | null;
  readonly endedAt?: string | null;
  readonly durationSeconds?: number | null;
  readonly note?: string | null;
  readonly tags?: readonly string[] | null;
}

export type CustomerNoteKind =
  'note' | 'decision' | 'arrangement' | 'meeting' | 'email';

export interface CustomerNote {
  readonly id: string;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly matterId?: string | null;
  readonly kind?: string | null;
  readonly title?: string | null;
  readonly body?: string | null;
  readonly direction?: string | null;
  readonly address?: string | null;
  readonly occurredAt?: string | null;
  readonly ownerId?: string | null;
  readonly createdAt?: string | null;
}

export interface CustomerMatter {
  readonly id: string;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly title?: string | null;
  readonly reference?: string | null;
  readonly status?: string | null;
  readonly description?: string | null;
  readonly openedAt?: string | null;
  readonly closedAt?: string | null;
  readonly ownerId?: string | null;
  readonly createdAt?: string | null;
}

export interface CustomerAttachment {
  readonly id: string;
  readonly filename: string;
  readonly ext?: string | null;
  readonly mimeType: string;
  readonly size: number | string;
  readonly createdAt: string;
  readonly companyId?: string | null;
  readonly contactId?: string | null;
  readonly ownerId?: string | null;
  readonly contentUrl?: string;
}

export interface CustomerTimelineEntry {
  readonly id: string;
  readonly kind: string;
  readonly at: string;
  readonly record: {
    readonly type: string;
    readonly id: string;
    readonly label: string;
  };
  readonly detail: Readonly<Record<string, string | number | null>>;
}

export interface Customer360 {
  readonly customer: {
    readonly kind: CustomerKind;
    readonly id: string;
    readonly label: string;
    readonly company: CustomerCompany | null;
    readonly contact: CustomerContact | null;
    readonly contacts: readonly CustomerContact[];
  };
  readonly opportunities: readonly CustomerOpportunity[];
  readonly leads: readonly CustomerLead[];
  readonly tasks: readonly CustomerTask[];
  readonly timeEntries: readonly CustomerTimeEntry[];
  readonly notes: readonly CustomerNote[];
  readonly matters: readonly CustomerMatter[];
  readonly attachments: readonly CustomerAttachment[];
  readonly timeline: readonly CustomerTimelineEntry[];
  readonly meta: {
    readonly counts: Readonly<Record<string, number>>;
  };
}

const base = (kind: CustomerKind, id: string): string =>
  `/crmCustomers/${kind}/${encodeURIComponent(id)}`;

export async function getCustomer360(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  signal?: AbortSignal,
): Promise<Customer360> {
  const body = await api.request<{ data?: Customer360 }>({
    path: `${base(kind, id)}/360`,
    method: 'GET',
    ...(signal ? { signal } : {}),
  });
  if (!body?.data?.customer) {
    throw new Error('The Customer 360 response was incomplete.');
  }
  return body.data;
}

export interface CustomerNoteInput {
  readonly kind: CustomerNoteKind;
  readonly title: string;
  readonly body?: string;
  readonly occurredAt: string;
  readonly direction?: 'inbound' | 'outbound';
  readonly address?: string;
  readonly contactId?: string;
  readonly matterId?: string;
}

export async function createCustomerNote(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  values: CustomerNoteInput,
): Promise<string> {
  const body = await api.request<{ data?: { id?: string } }>({
    path: `${base(kind, id)}/notes`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
  const noteId = body?.data?.id;
  if (typeof noteId !== 'string') {
    throw new Error('The note response was incomplete.');
  }
  return noteId;
}

export async function updateCustomerNote(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  noteId: string,
  values: Partial<CustomerNoteInput>,
): Promise<void> {
  await api.request({
    path: `${base(kind, id)}/notes/${encodeURIComponent(noteId)}`,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
}

export async function deleteCustomerNote(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  noteId: string,
): Promise<void> {
  await api.request({
    path: `${base(kind, id)}/notes/${encodeURIComponent(noteId)}`,
    method: 'DELETE',
  });
}

export interface CustomerMatterInput {
  readonly title: string;
  readonly reference?: string;
  readonly status?: 'open' | 'pending' | 'closed';
  readonly description?: string;
  readonly openedAt?: string;
  readonly closedAt?: string | null;
}

export async function createCustomerMatter(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  values: CustomerMatterInput,
): Promise<string> {
  const body = await api.request<{ data?: { id?: string } }>({
    path: `${base(kind, id)}/matters`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
  const matterId = body?.data?.id;
  if (typeof matterId !== 'string') {
    throw new Error('The legal matter response was incomplete.');
  }
  return matterId;
}

export async function updateCustomerMatter(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  matterId: string,
  values: Partial<CustomerMatterInput>,
): Promise<void> {
  await api.request({
    path: `${base(kind, id)}/matters/${encodeURIComponent(matterId)}`,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
}

export async function deleteCustomerMatter(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  matterId: string,
): Promise<void> {
  await api.request({
    path: `${base(kind, id)}/matters/${encodeURIComponent(matterId)}`,
    method: 'DELETE',
  });
}

export async function uploadCustomerAttachment(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  file: File,
  signal?: AbortSignal,
): Promise<CustomerAttachment> {
  const body = new FormData();
  body.append('file', file);
  const response = await api.request<{ data?: CustomerAttachment }>({
    path: `${base(kind, id)}/attachments`,
    method: 'POST',
    body,
    ...(signal ? { signal } : {}),
  });
  if (!response?.data?.id) {
    throw new Error('The attachment response was incomplete.');
  }
  return response.data;
}

export async function deleteCustomerAttachment(
  api: CrmApiClient,
  kind: CustomerKind,
  id: string,
  attachmentId: string,
): Promise<void> {
  await api.request({
    path: `${base(kind, id)}/attachments/${encodeURIComponent(attachmentId)}`,
    method: 'DELETE',
  });
}

/** A person's full name, or the company name when no person is given. */
export function customerDisplayName(customer: {
  readonly company?: CustomerCompany | null;
  readonly contact?: CustomerContact | null;
}): string {
  if (customer.contact) {
    const name = [customer.contact.firstName, customer.contact.lastName]
      .filter((part): part is string => Boolean(part))
      .join(' ');
    if (name) return name;
  }
  return customer.company?.name ?? '';
}

/**
 * Where a related record opens. CRM modules keep their own pages; the records
 * Customer 360 owns open in a drawer over the profile so the way back stays
 * the profile.
 */
export function customerRecordPath(
  kind: CustomerKind,
  customerId: string,
  recordType: string,
  recordId: string,
  detail?: Readonly<Record<string, string | number | null>>,
): string {
  switch (recordType) {
    case 'opportunity':
      return `/crm/opportunities/${encodeURIComponent(recordId)}/drawer`;
    case 'lead':
      return `/crm/opportunities/leads/${encodeURIComponent(recordId)}`;
    case 'task':
      return `/crm/tasks?taskId=${encodeURIComponent(recordId)}`;
    case 'timeEntry': {
      const taskId = detail?.taskId;
      return typeof taskId === 'string'
        ? `/crm/tasks?taskId=${encodeURIComponent(taskId)}`
        : '/crm/tasks';
    }
    case 'note':
    case 'matter':
    case 'attachment':
      return `/crm/customers/${kind}/${encodeURIComponent(customerId)}/record/${recordType}/${encodeURIComponent(recordId)}`;
    default:
      return `/crm/customers/${kind}/${encodeURIComponent(customerId)}`;
  }
}
