import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  signIn,
  DEFAULT_ADMIN_CREDENTIALS,
} from '@nocobase/app-plugin-authentication/testing';
import { createStandaloneServer } from '../../server/standalone.js';

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
  },
  body: JSON.stringify(body),
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createCompany(session: Session): Promise<string> {
  const response = await session.fetch(
    '/crmCompanies/create',
    json({ name: 'Acme Kanban Ltd' }),
  );
  expect(response.status).toBeLessThan(300);
  const body = (await response.json()) as { data: { record: { id: string } } };
  return body.data.record.id;
}

async function createOpportunity(
  session: Session,
  companyId: string,
): Promise<Record<string, unknown>> {
  const response = await session.fetch(
    '/crmOpportunities/create',
    json({
      title: 'Kanban demo deal',
      companyId,
      amountCents: 125000,
      currency: 'PLN',
    }),
  );
  expect(response.status).toBeLessThan(300);
  const body = (await response.json()) as {
    data: Record<string, unknown> & { record?: Record<string, unknown> };
  };
  return body.data.record ?? body.data;
}

async function fire(
  session: Session,
  id: string,
  transition: string,
  expectVersion?: number,
) {
  return session.fetch(
    `/crmOpportunities/${id}/fire`,
    json({
      transition,
      ...(expectVersion === undefined ? {} : { expectVersion }),
    }),
  );
}

async function fireView(
  response: Response,
): Promise<{ stage: string; version: number }> {
  const body = (await response.json()) as {
    data: {
      state?: string;
      version?: number;
      record?: { stage?: string; lifecycleVersion?: number };
    };
  };
  return {
    stage: (body.data.state ?? body.data.record?.stage) as string,
    version: (body.data.version ??
      body.data.record?.lifecycleVersion) as number,
  };
}

async function readStage(session: Session, id: string): Promise<string> {
  const response = await session.fetch('/crmOpportunities/findMany', json({}));
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: Array<Record<string, unknown>>;
  };
  const row = body.data.find((item) => item.id === id);
  expect(row).toBeTruthy();
  return row?.stage as string;
}

test('fires each pipeline step in order and persists the dropped stage', async ({
  testApp,
}) => {
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const companyId = await createCompany(admin);
  const opportunity = await createOpportunity(admin, companyId);
  expect(opportunity.stage).toBe('new');
  const id = opportunity.id as string;

  // A kanban drop from New onto Proposal fires qualify, then propose, each
  // pinned to the version the previous response returned.
  const qualify = await fire(
    admin,
    id,
    'qualify',
    opportunity.lifecycleVersion as number,
  );
  expect(qualify.status).toBe(200);
  const qualified = await fireView(qualify);
  expect(qualified.stage).toBe('qualified');

  const propose = await fire(admin, id, 'propose', qualified.version);
  expect(propose.status).toBe(200);
  const proposed = await fireView(propose);
  expect(proposed.stage).toBe('proposal');
  expect(await readStage(admin, id)).toBe('proposal');

  // Backward moves step back one stage at a time and persist.
  const unpropose = await fire(admin, id, 'unpropose', proposed.version);
  expect(unpropose.status).toBe(200);
  const qualifiedAgain = await fireView(unpropose);
  expect(qualifiedAgain.stage).toBe('qualified');

  const dequalify = await fire(admin, id, 'dequalify', qualifiedAgain.version);
  expect(dequalify.status).toBe(200);
  expect(await readStage(admin, id)).toBe('new');

  // Dropping on Lost fires lose, and a lost opportunity can reopen.
  const backNew = await fireView(dequalify);
  const lose = await fire(admin, id, 'lose', backNew.version);
  expect(lose.status).toBe(200);
  expect(await readStage(admin, id)).toBe('lost');
  const lostView = await fireView(lose);
  const reopen = await fire(admin, id, 'reopen', lostView.version);
  expect(reopen.status).toBe(200);
  expect(await readStage(admin, id)).toBe('new');

  // Won is not final either: it can step back, and can move to Lost.
  let view = await fireView(reopen);
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const step = await fire(admin, id, transition, view.version);
    expect(step.status).toBe(200);
    view = await fireView(step);
  }
  expect(view.stage).toBe('won');
  const unwin = await fire(admin, id, 'unwin', view.version);
  expect(unwin.status).toBe(200);
  expect(await readStage(admin, id)).toBe('negotiation');
  const negotiationView = await fireView(unwin);
  const winAgain = await fire(admin, id, 'win', negotiationView.version);
  expect(winAgain.status).toBe(200);
  const wonView = await fireView(winAgain);
  const loseFromWon = await fire(admin, id, 'lose', wonView.version);
  expect(loseFromWon.status).toBe(200);
  expect(await readStage(admin, id)).toBe('lost');
}, 180_000);
