// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { createStandaloneServer } from '../../server/standalone.js';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const idempotencyKey = () => `${Date.now()}.${randomUUID()}`;
const json = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': key,
  },
  body: JSON.stringify(body),
});
const patch = (body: unknown, key = idempotencyKey()) => ({
  method: 'PATCH',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': key,
  },
  body: JSON.stringify(body),
});
const remove = () => ({
  method: 'DELETE',
  headers: { origin: 'http://localhost' },
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createdId(
  session: Session,
  path: string,
  body: unknown,
): Promise<string> {
  const response = await session.fetch(path, json(body));
  expect(
    response.status,
    `${path} answered ${await response.clone().text()}`,
  ).toBe(200);
  const payload = (await response.json()) as {
    data: { id?: string; record?: { id?: string } };
  };
  const id = payload.data.record?.id ?? payload.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

test('Customer 360 shows every relationship area of one Client Identity and its timeline links to the sources', async ({
  testApp,
}) => {
  const anonymous = await testApp.request('/crmCustomers/company/any/360');
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const companyId = await createdId(admin, '/crmCompanies/create', {
    name: 'Customer 360 company',
    email: 'office@customer360.test',
  });
  const otherCompanyId = await createdId(admin, '/crmCompanies/create', {
    name: 'Another company',
  });
  const contactId = await createdId(admin, '/crmContacts/create', {
    companyId,
    firstName: 'Jan',
    lastName: 'Kowalski',
    email: 'jan@customer360.test',
    title: 'Director',
  });
  const opportunityId = await createdId(admin, '/crmOpportunities/create', {
    title: 'Customer 360 opportunity',
    companyId,
    contactId,
    amountCents: 500000,
    currency: 'PLN',
  });
  const leadId = await createdId(admin, '/crmLeads/create', {
    title: 'Customer 360 lead',
    companyId,
    contactId,
    labels: ['EMAIL'],
  });
  const taskId = await createdId(admin, '/crmTasks/create', {
    subject: 'Customer 360 follow-up',
    companyId,
    opportunityId,
  });

  const noteResponse = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes`,
    json({
      kind: 'decision',
      title: 'Renewal terms accepted',
      body: 'Twelve months.',
      occurredAt: '2026-12-17T09:00:00.000Z',
      contactId,
    }),
  );
  expect(noteResponse.status).toBe(200);
  const noteId = ((await noteResponse.json()) as { data: { id: string } }).data
    .id;

  const matterResponse = await admin.fetch(
    '/crmMatters/create',
    json({
      matterNumber: 'MAT-360',
      title: 'Customer 360 contract matter',
      status: 'open',
      clientCompanyId: companyId,
    }),
  );
  expect(
    matterResponse.status,
    `/crmMatters/create answered ${await matterResponse.clone().text()}`,
  ).toBe(200);
  const matterId = ((await matterResponse.json()) as { data: { id: string } })
    .data.id;

  const form = new FormData();
  form.append(
    'file',
    new File(['Customer 360 attachment bytes'], 'customer-360.txt', {
      type: 'text/plain',
    }),
  );
  const uploadResponse = await admin.fetch(
    `/crmCustomers/company/${companyId}/attachments`,
    {
      method: 'POST',
      headers: { origin: 'http://localhost' },
      body: form,
    },
  );
  expect(uploadResponse.status).toBe(200);
  const uploaded = (await uploadResponse.json()) as {
    data: { id: string; contentUrl: string };
  };
  expect(uploaded.data.contentUrl).toContain(
    `/crmAttachments/${uploaded.data.id}/content`,
  );

  const profileResponse = await admin.fetch(
    `/crmCustomers/company/${companyId}/360`,
  );
  expect(profileResponse.status).toBe(200);
  const profile = (await profileResponse.json()) as {
    data: {
      customer: {
        kind: string;
        label: string;
        company: { id: string };
        contacts: Array<{ id: string }>;
      };
      opportunities: Array<{ id: string }>;
      leads: Array<{ id: string }>;
      tasks: Array<{ id: string }>;
      notes: Array<{ id: string }>;
      matters: Array<{ id: string }>;
      attachments: Array<{ id: string; filename: string }>;
      timeline: Array<{
        id: string;
        kind: string;
        at: string;
        record: { type: string; id: string };
      }>;
    };
  };
  expect(profile.data.customer.kind).toBe('company');
  expect(profile.data.customer.label).toBe('Customer 360 company');
  expect(profile.data.customer.company.id).toBe(companyId);
  expect(profile.data.customer.contacts.map((row) => row.id)).toContain(
    contactId,
  );
  expect(profile.data.opportunities.map((row) => row.id)).toContain(
    opportunityId,
  );
  expect(profile.data.leads.map((row) => row.id)).toContain(leadId);
  expect(profile.data.tasks.map((row) => row.id)).toContain(taskId);
  expect(profile.data.notes.map((row) => row.id)).toContain(noteId);
  expect(profile.data.matters.map((row) => row.id)).toContain(matterId);
  expect(profile.data.attachments.map((row) => row.id)).toContain(
    uploaded.data.id,
  );
  expect(profile.data.attachments[0]?.filename).toBe('customer-360.txt');

  const kinds = new Set(profile.data.timeline.map((entry) => entry.kind));
  expect(kinds).toContain('opportunity.state');
  expect(kinds).toContain('task.state');
  expect(kinds).toContain('matter.opened');
  expect(kinds).toContain('note.decision');
  expect(kinds).toContain('attachment.added');
  for (const entry of profile.data.timeline) {
    expect(entry.at).toBeTruthy();
    expect(entry.record.id).toBeTruthy();
  }
  const times = profile.data.timeline.map((entry) => entry.at);
  expect([...times].sort().reverse()).toEqual(times);

  // The attachment bytes are served only to a signed-in customer reader.
  const anonymousContent = await testApp.request(
    `/crmAttachments/${uploaded.data.id}/content`,
  );
  expect(anonymousContent.status).toBe(401);
  const content = await admin.fetch(
    `/crmAttachments/${uploaded.data.id}/content`,
  );
  expect(content.status).toBe(200);
  expect(await content.text()).toBe('Customer 360 attachment bytes');

  // A matter of another customer cannot be attached to this customer's note.
  const otherMatterResponse = await admin.fetch(
    '/crmMatters/create',
    json({ title: 'Other matter', clientCompanyId: otherCompanyId }),
  );
  expect(otherMatterResponse.status).toBe(200);
  const otherMatterId = (
    (await otherMatterResponse.json()) as { data: { id: string } }
  ).data.id;
  const crossLinked = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes`,
    json({
      kind: 'note',
      title: 'Cross-linked note',
      occurredAt: '2026-12-17T10:00:00.000Z',
      matterId: otherMatterId,
    }),
  );
  expect(crossLinked.status).toBe(403);

  // A note update revalidates the references it points at, like create does.
  const otherContactId = await createdId(admin, '/crmContacts/create', {
    companyId: otherCompanyId,
    firstName: 'Other',
    lastName: 'Person',
  });
  const movedMatter = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes/${noteId}`,
    patch({ matterId: otherMatterId }),
  );
  expect(movedMatter.status).toBe(403);
  const movedContact = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes/${noteId}`,
    patch({ contactId: otherContactId }),
  );
  expect(movedContact.status).toBe(403);

  // The email rule also holds for the values a patch leaves in place.
  const emailWithoutAddress = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes/${noteId}`,
    patch({ kind: 'email' }),
  );
  expect(emailWithoutAddress.status).toBe(400);
  const addressWithoutEmail = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes/${noteId}`,
    patch({ address: 'reply@customer360.test' }),
  );
  expect(addressWithoutEmail.status).toBe(400);
  const validEmail = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes/${noteId}`,
    patch({ kind: 'email', address: 'reply@customer360.test' }),
  );
  expect(validEmail.status).toBe(200);
  const clearedAddress = await admin.fetch(
    `/crmCustomers/company/${companyId}/notes/${noteId}`,
    patch({ kind: 'decision', address: '' }),
  );
  expect(clearedAddress.status).toBe(200);

  // A company-level note is managed from the contact profile of that company,
  // which also shows the company's matters; another contact's note is not.
  const companyNoteId = await createdId(
    admin,
    `/crmCustomers/company/${companyId}/notes`,
    {
      kind: 'note',
      title: 'Company-level note',
      occurredAt: '2026-12-17T11:00:00.000Z',
    },
  );
  const companyNoteFromContact = await admin.fetch(
    `/crmCustomers/contact/${contactId}/notes/${companyNoteId}`,
    patch({ title: 'Company-level note edited from the person' }),
  );
  expect(companyNoteFromContact.status).toBe(200);
  const contactProfileWithMatter = await admin.fetch(
    `/crmCustomers/contact/${contactId}/360`,
  );
  expect(contactProfileWithMatter.status).toBe(200);
  const contactMatters = (await contactProfileWithMatter.json()) as {
    data: { matters: Array<{ id: string }> };
  };
  expect(contactMatters.data.matters.map((row) => row.id)).toContain(matterId);
  const companyNoteDelete = await admin.fetch(
    `/crmCustomers/contact/${contactId}/notes/${companyNoteId}`,
    remove(),
  );
  expect(companyNoteDelete.status).toBe(200);
  const attachmentFromContact = await admin.fetch(
    `/crmCustomers/contact/${contactId}/attachments/${uploaded.data.id}`,
    remove(),
  );
  expect(attachmentFromContact.status).toBe(200);
  const secondContactId = await createdId(admin, '/crmContacts/create', {
    companyId,
    firstName: 'Second',
    lastName: 'Person',
  });
  const secondContactNoteId = await createdId(
    admin,
    `/crmCustomers/contact/${secondContactId}/notes`,
    {
      kind: 'note',
      title: 'Second person note',
      occurredAt: '2026-12-17T12:00:00.000Z',
    },
  );
  const foreignNote = await admin.fetch(
    `/crmCustomers/contact/${contactId}/notes/${secondContactNoteId}`,
    remove(),
  );
  expect(foreignNote.status).toBe(403);

  // The person's profile uses the same Client Identity record.
  const contactProfile = await admin.fetch(
    `/crmCustomers/contact/${contactId}/360`,
  );
  expect(contactProfile.status).toBe(200);
  const contactBody = (await contactProfile.json()) as {
    data: { customer: { kind: string; contact: { id: string } } };
  };
  expect(contactBody.data.customer.kind).toBe('contact');
  expect(contactBody.data.customer.contact.id).toBe(contactId);

  // A signed-in member without the Customer 360 grants reads nothing.
  const username = `customer360${Date.now()}`;
  const userResponse = await admin.fetch(
    '/users',
    json({
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'Customer-360-test-123!',
      roleScopes: { app: ['member'] },
    }),
  );
  expect(userResponse.status).toBe(201);
  const member = await signIn(testApp, {
    username,
    password: 'Customer-360-test-123!',
  });
  const denied = await member.fetch(`/crmCustomers/company/${companyId}/360`);
  expect(denied.status).toBe(403);
  const deniedNote = await member.fetch(
    `/crmCustomers/company/${companyId}/notes`,
    json({
      kind: 'note',
      title: 'Denied note',
      occurredAt: '2026-12-17T10:00:00.000Z',
    }),
  );
  expect(deniedNote.status).toBe(403);
}, 120_000);
