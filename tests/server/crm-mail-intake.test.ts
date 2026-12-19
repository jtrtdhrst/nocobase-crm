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
      json({ companyId, prospectStatus: 'qualified' }),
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

const messageC = { ...inboxMessage, id: 'message-c', subject: 'Reject me' };
const messageD = { ...inboxMessage, id: 'message-d', subject: 'Race inquiry' };

const draftMessage = { ...inboxMessage, id: 'draft-b', draft: true };
const sentMessage = { ...inboxMessage, id: 'sent-b', folderIds: ['SENT'] };
const junkMessage = { ...inboxMessage, id: 'junk-b', folderIds: ['JUNK'] };

test('concurrent capture stays unique, junk is excluded, and decisions are terminal', async ({
  testApp,
  app,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const mail = app.container.resolve(mailServiceToken);

  const getMessage = vi.spyOn(mail, 'getMessage').mockImplementation(
    async (context, accountId, messageId) => {
      if (context.actorId !== String(admin.user.id)) return undefined;
      if (accountId === 'account-b' && messageId === 'message-b') return inboxMessage as any;
      if (accountId === 'account-b' && messageId === 'message-c') return messageC as any;
      if (accountId === 'account-b' && messageId === 'message-d') return messageD as any;
      if (accountId === 'account-b' && messageId === 'draft-b') return draftMessage as any;
      if (accountId === 'account-b' && messageId === 'sent-b') return sentMessage as any;
      if (accountId === 'account-b' && messageId === 'junk-b') return junkMessage as any;
      return undefined;
    },
  );
  const listFolders = vi.spyOn(mail, 'listFolders').mockResolvedValue([
    { id: 'inbox-b', accountId: 'account-b', providerFolderId: 'INBOX', type: 'inbox', name: 'Inbox', kind: 'folder' },
    { id: 'sent-b', accountId: 'account-b', providerFolderId: 'SENT', type: 'sent', name: 'Sent', kind: 'folder' },
    { id: 'junk-b', accountId: 'account-b', providerFolderId: 'JUNK', type: 'junk', name: 'Junk', kind: 'folder' },
  ]);

  const createCompany = async () => {
    const company = await admin.fetch('/crmCompanies/create', json({ name: 'Buyer 2 company' }));
    expect(company.status).toBe(200);
    const companyBody = (await company.json()) as {
      data: { record?: { id: string }; id?: string };
    };
    return companyBody.data.record?.id ?? companyBody.data.id;
  };
  const findLead = async (leadId: string) => {
    const response = await admin.fetch('/crmLeads/findMany', json({}));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: Array<{ id: string; convertedOpportunityId: string | null; rejectedAt: string | null }>;
    };
    return body.data.find((lead) => lead.id === leadId);
  };
  const countOpportunities = async (opportunityId: string) => {
    const response = await admin.fetch('/crmOpportunities/findMany', json({}));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: Array<{ id: string }> };
    return body.data.filter((opportunity) => opportunity.id === opportunityId).length;
  };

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

    // Prepare a company and give the captured lead one.
    const companyId = await createCompany();
    const update = await admin.fetch(
      `/crmLeads/${firstId}/update`,
      json({ companyId, prospectStatus: 'qualified' }),
    );
    expect(update.status).toBe(200);

    // Concurrent conversion yields one opportunity.
    const [convertA, convertB] = await Promise.all([
      admin.fetch(`/crmLeads/${firstId}/convert`, json({})),
      admin.fetch(`/crmLeads/${firstId}/convert`, json({})),
    ]);
    const convertStatuses = [convertA.status, convertB.status].sort();
    expect(convertStatuses).toEqual([200, 409]);
    const success = convertA.status === 200 ? convertA : convertB;
    const loser = convertA.status === 200 ? convertB : convertA;
    const conversion = (await success.json()) as { data: { opportunityId: string } };
    expect(conversion.data.opportunityId).toBeTruthy();
    expect(((await loser.json()) as { error?: unknown }).error).toBeTruthy();
    const lead = await findLead(firstId);
    expect(lead?.convertedOpportunityId).toBe(conversion.data.opportunityId);
    expect(lead?.rejectedAt).toBeNull();
    expect(await countOpportunities(conversion.data.opportunityId)).toBe(1);

    // Converting an already converted lead is refused.
    const convertAgain = await admin.fetch(`/crmLeads/${firstId}/convert`, json({}));
    expect(convertAgain.status).not.toBe(200);

    // A rejected lead cannot be converted.
    const captureReject = await admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'message-c' }));
    expect(captureReject.status).toBe(200);
    const rejectLeadId = ((await captureReject.json()) as { data: { id: string } }).data.id;
    const rejectResponse = await admin.fetch(`/crmLeads/${rejectLeadId}/reject`, json({}));
    expect(rejectResponse.status).toBe(200);
    // Rejecting again is idempotent.
    const rejectAgain = await admin.fetch(`/crmLeads/${rejectLeadId}/reject`, json({}));
    expect(rejectAgain.status).toBe(200);
    const rejectConverted = await admin.fetch(`/crmLeads/${rejectLeadId}/convert`, json({}));
    expect(rejectConverted.status).not.toBe(200);
    const rejectedLead = await findLead(rejectLeadId);
    expect(rejectedLead?.rejectedAt).toBeTruthy();
    expect(rejectedLead?.convertedOpportunityId).toBeNull();

    // Converting and rejecting the same undecided lead concurrently:
    // exactly one decision lands, the lead ends terminal.
    const captureRace = await admin.fetch('/crmLeads/captureMail', json({ accountId: 'account-b', messageId: 'message-d' }));
    expect(captureRace.status).toBe(200);
    const raceLeadId = ((await captureRace.json()) as { data: { id: string } }).data.id;
    const raceUpdate = await admin.fetch(
      `/crmLeads/${raceLeadId}/update`,
      json({ companyId, prospectStatus: 'qualified' }),
    );
    expect(raceUpdate.status).toBe(200);
    const raceConvertPromise = admin.fetch(`/crmLeads/${raceLeadId}/convert`, json({}));
    const raceRejectPromise = admin.fetch(`/crmLeads/${raceLeadId}/reject`, json({}));
    const [raceConvert, raceReject] = await Promise.all([raceConvertPromise, raceRejectPromise]);
    const raceStatuses = [raceConvert.status, raceReject.status].sort();
    expect(raceStatuses).toEqual([200, 400]);
    if (raceConvert.status === 200) {
      expect(raceReject.status).toBe(400);
      const raceConversion = (await raceConvert.json()) as { data: { opportunityId: string } };
      const raceLead = await findLead(raceLeadId);
      expect(raceLead?.convertedOpportunityId).toBe(raceConversion.data.opportunityId);
      expect(raceLead?.rejectedAt).toBeNull();
      expect(await countOpportunities(raceConversion.data.opportunityId)).toBe(1);
    } else {
      expect(raceConvert.status).toBe(400);
      expect(raceReject.status).toBe(200);
      const raceLead = await findLead(raceLeadId);
      expect(raceLead?.rejectedAt).toBeTruthy();
      expect(raceLead?.convertedOpportunityId).toBeNull();
    }
  } finally {
    getMessage.mockRestore();
    listFolders.mockRestore();
  }
});
