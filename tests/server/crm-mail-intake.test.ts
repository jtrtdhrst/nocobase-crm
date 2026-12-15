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
        folderIds: ['inbox-a'],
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

    const list = await admin.fetch('/crmLeads/findMany', {
      method: 'GET',
      headers: { origin: 'http://localhost' },
    });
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
