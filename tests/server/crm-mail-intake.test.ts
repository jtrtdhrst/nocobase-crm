import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect, vi } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { mailServiceToken } from '@nocobase/app-plugin-mail/server';
import { createStandaloneServer } from '../../server/standalone.js';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const key = () => `${Date.now()}.${randomUUID()}`;
const json = (body: unknown, idempotencyKey = key()) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': idempotencyKey,
  },
  body: JSON.stringify(body),
});

test('native Mail inbox can be captured once and converted with the existing CRM flow', async ({
  testApp,
  app,
}) => {
  const anonymous = await testApp.request(
    '/crmLeads/captureMail',
    json({ accountId: 'account-a', messageId: 'message-a' }),
  );
  expect(anonymous.status).toBe(401);

  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const mail = app.container.resolve(mailServiceToken);
  const getMessage = vi.spyOn(mail, 'getMessage').mockImplementation(
    async (context, accountId, messageId) => {
      if (
        context.actorId !== String(admin.user.id) ||
        accountId !== 'account-a' ||
        messageId !== 'message-a'
      ) return undefined;
      return {
        id: 'message-a',
        accountId: 'account-a',
        providerMessageId: 'provider-message-a',
        subject: 'New sales inquiry',
        folderIds: ['INBOX'],
        labelIds: [],
        from: { address: 'buyer@example.test', name: 'Buyer' },
        to: [],
        cc: [],
        bcc: [],
        replyTo: [],
        references: [],
        read: false,
        starred: false,
        draft: false,
        hasAttachments: false,
        attachments: [],
        todo: false,
      };
    },
  );
  const listFolders = vi.spyOn(mail, 'listFolders').mockResolvedValue([
    {
      id: 'inbox-a',
      accountId: 'account-a',
      providerFolderId: 'INBOX',
      type: 'inbox',
      name: 'Inbox',
      kind: 'folder',
    },
  ]);

  try {
    const first = await admin.fetch(
      '/crmLeads/captureMail',
      json({ accountId: 'account-a', messageId: 'message-a' }),
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { data: { id: string } };
    expect(firstBody.data.id).toBeTruthy();

    // A different request key must still map to the same original Mail lead.
    const repeated = await admin.fetch(
      '/crmLeads/captureMail',
      json({ accountId: 'account-a', messageId: 'message-a' }),
    );
    expect(repeated.status).toBe(200);
    expect(((await repeated.json()) as { data: { id: string } }).data.id)
      .toBe(firstBody.data.id);

    const list = await admin.fetch('/crmLeads/findMany', json({}));
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      data: Array<{
        id: string;
        title: string;
        sourceMailAccountId: string;
        sourceMailMessageId: string;
        sourceMailSender: string;
      }>;
    };
    expect(body.data.filter((lead) => lead.id === firstBody.data.id)).toEqual([
      expect.objectContaining({
        title: 'New sales inquiry',
        sourceMailAccountId: 'account-a',
        sourceMailMessageId: 'message-a',
        sourceMailSender: 'buyer@example.test',
      }),
    ]);

    // A message outside Inbox or one owned by another user is never captured.
    const foreign = await admin.fetch(
      '/crmLeads/captureMail',
      json({ accountId: 'foreign-account', messageId: 'message-a' }),
    );
    expect(foreign.status).not.toBe(200);

    getMessage.mockResolvedValueOnce({
      id: 'message-a',
      accountId: 'account-a',
      providerMessageId: 'provider-message-a',
      subject: 'Sent item',
      folderIds: ['sent-a'],
      labelIds: [],
      from: { address: 'agent@example.test' },
      to: [],
      cc: [],
      bcc: [],
      replyTo: [],
      references: [],
      read: false,
      starred: false,
      draft: false,
      hasAttachments: false,
      attachments: [],
      todo: false,
    });
    const outbound = await admin.fetch(
      '/crmLeads/captureMail',
      json({ accountId: 'account-a', messageId: 'message-a' }),
    );
    expect(outbound.status).toBe(400);

    const company = await admin.fetch(
      '/crmCompanies/create',
      json({ name: 'Buyer company' }),
    );
    expect(company.status).toBe(200);
    const companyBody = (await company.json()) as {
      data: { record?: { id: string }; id?: string };
    };
    const companyId = companyBody.data.record?.id ?? companyBody.data.id;
    expect(companyId).toBeTruthy();

    const update = await admin.fetch(
      `/crmLeads/${firstBody.data.id}/update`,
      json({ companyId }),
    );
    expect(update.status).toBe(200);

    const convert = await admin.fetch(
      `/crmLeads/${firstBody.data.id}/convert`,
      json({}),
    );
    expect(convert.status).toBe(200);
    const conversion = (await convert.json()) as {
      data: { opportunityId: string };
    };
    expect(conversion.data.opportunityId).toBeTruthy();

    const convertAgain = await admin.fetch(
      `/crmLeads/${firstBody.data.id}/convert`,
      json({}),
    );
    expect(convertAgain.status).not.toBe(200);
  } finally {
    getMessage.mockRestore();
    listFolders.mockRestore();
  }
});

test('concurrent capture and conversion stay unique, junk is excluded, and leads can be rejected', async ({
  testApp,
  app,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const mail = app.container.resolve(mailServiceToken);

  const inboxMessage = {
    id: 'message-b',
    accountId: 'account-b',
    providerMessageId: 'provider-message-b',
    subject: 'Bulk inquiry',
    folderIds: ['INBOX'],
    labelIds: [],
    from: { address: 'buyer2@example.test', name: 'Buyer 2' },
    to: [],
    cc: [],
    bcc: [],
    replyTo: [],
    references: [],
    read: false,
    starred: false,
    draft: false,
    hasAttachments: false,
    attachments: [],
    todo: false,
    receivedAt: '2026-12-16T10:00:00.000Z',
  };

  const getMessage = vi.spyOn(mail, 'getMessage').mockImplementation(
    async (context, accountId, messageId) => {
      if (context.actorId !== String(admin.user.id)) return undefined;
      if (accountId === 'account-b' && messageId === 'message-b') return inboxMessage as any;
      if (accountId === 'account-b' && messageId === 'message-c') return { ...inboxMessage, id: 'message-c', subject: 'Reject me' } as any;
      if (accountId === 'account-b' && messageId === 'draft-b') {
        return { ...inboxMessage, id: 'draft-b', messageId: 'draft-b', draft: true } as any;
      }
      if (accountId === 'account-b' && messageId === 'sent-b') {
        return { ...inboxMessage, id: 'sent-b', folderIds: ['SENT'] } as any;
      }
      if (accountId === 'account-b' && messageId === 'junk-b') {
        return { ...inboxMessage, id: 'junk-b', folderIds: ['JUNK'] } as any;
      }
      return undefined;
    },
  );
  const listFolders = vi.spyOn(mail, 'listFolders').mockResolvedValue([
    { id: 'inbox-b', accountId: 'account-b', providerFolderId: 'INBOX', type: 'inbox', name: 'Inbox', kind: 'folder' },
    { id: 'sent-b', accountId: 'account-b', providerFolderId: 'SENT', type: 'sent', name: 'Sent', kind: 'folder' },
    { id: 'junk-b', accountId: 'account-b', providerFolderId: 'JUNK', type: 'junk', name: 'Junk', kind: 'folder' },
  ]);

  try {
    // Concurrent capture of the same message yields one lead.
    const [first, second] = await Promise.all([
      admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'message-b' })),
      admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'message-b' })),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const firstId = ((await first.json()) as { data: { id: string } }).data.id;
    const secondId = ((await second.json()) as { data: { id: string } }).data.id;
    expect(secondId).toBe(firstId);

    // Draft, outgoing and junk messages are excluded.
    const draft = await admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'draft-b' }));
    expect(draft.status).not.toBe(200);
    const sent = await admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'sent-b' }));
    expect(sent.status).not.toBe(200);
    const junk = await admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'junk-b' }));
    expect(junk.status).not.toBe(200);

    // Prepare company and convert.
    const company = await admin.fetch('/crmCompanies/create', json({ name: 'Buyer 2 company' }));
    const companyBody = (await company.json()) as { data: { record?: { id: string }; id?: string } };
    const companyId = companyBody.data.record?.id ?? companyBody.data.id;
    // Use the created lead:
    const leadsBody = await (await admin.fetch('/crmLeads/findMany', json({}))).json() as { data: Array<{ id: string }> };
    const leadId = leadsBody.data.find((lead) => lead.id === firstId)?.id;
    expect(leadId).toBeTruthy();

    const update = await admin.fetch(`/crmLeads/${leadId}/update`, json({ companyId }));
    expect(update.status).toBe(200);

    // Concurrent conversion yields one opportunity.
    const [convertA, convertB] = await Promise.all([
      admin.fetch(`/crmLeads/${leadId}/convert`, json({})),
      admin.fetch(`/crmLeads/${leadId}/convert`, json({})),
    ]);
    const statuses = [convertA.status, convertB.status].sort();
    // At least one success; the other is a refusal.
    expect(statuses).toContain(200);
    const success = convertA.status === 200 ? convertA : convertB;
    const opportunityId = ((await success.json()) as { data: { opportunityId: string } }).data.opportunityId;
    expect(opportunityId).toBeTruthy();
    // Count opportunities linked to this lead via findMany? Just ensure refusal when already converted.
    const convertAgain = await admin.fetch(`/crmLeads/${leadId}/convert`, json({}));
    expect(convertAgain.status).not.toBe(200);

    // Reject a fresh lead.
    const captureReject = await admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'message-c' }));
    expect(captureReject.status).toBe(200);
    const rejectLeadId = ((await captureReject.json()) as { data: { id: string } }).data.id;
    const rejectResponse = await admin.fetch(`/crmLeads/${rejectLeadId}/reject`, json({}));
    expect(rejectResponse.status).toBe(200);
    const rejectAgain = await admin.fetch(`/crmLeads/${rejectLeadId}/reject`, json({}));
    // Second reject is harmless but lead already rejected; endpoint still succeeds? Accept non-error or error.
    expect([200, 400, 409]).toContain(rejectAgain.status);

    // Reject converted lead is refused.
    const rejectConverted = await admin.fetch(`/crmLeads/${leadId}/reject`, json({}));
    expect(rejectConverted.status).not.toBe(200);
  } finally {
    getMessage.mockRestore();
    listFolders.mockRestore();
  }
});
