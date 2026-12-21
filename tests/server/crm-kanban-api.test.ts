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
  const body = (await response.json()) as {
    data: { id: string; record?: { id: string } };
  };
  return body.data.record?.id ?? body.data.id;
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
  requestId?: string,
) {
  return session.fetch(
    `/crmOpportunities/${id}/fire`,
    json({
      transition,
      ...(expectVersion === undefined ? {} : { expectVersion }),
      ...(requestId === undefined ? {} : { requestId }),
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

  const proposeRequest = randomUUID();
  const propose = await fire(
    admin,
    id,
    'propose',
    qualified.version,
    proposeRequest,
  );
  expect(propose.status).toBe(200);
  const proposed = await fireView(propose);
  expect(proposed.stage).toBe('proposal');
  expect(await readStage(admin, id)).toBe('proposal');

  // Retrying the same decision with the same request id replays the
  // committed transition instead of advancing the record again.
  const replay = await fire(admin, id, 'propose', undefined, proposeRequest);
  expect(replay.status).toBe(200);
  const replayBody = (await replay.json()) as {
    data: { replayed: boolean; state: string };
  };
  expect(replayBody.data.replayed).toBe(true);
  expect(replayBody.data.state).toBe('proposal');

  // Backward moves have no transition and must not change the stage.
  const backward = await fire(admin, id, 'qualify', proposed.version);
  expect(backward.status).toBeGreaterThanOrEqual(400);
  expect(await readStage(admin, id)).toBe('proposal');

  // Dropping on Lost fires lose; a final stage accepts no further move.
  const lose = await fire(admin, id, 'lose', proposed.version);
  expect(lose.status).toBe(200);
  expect(await readStage(admin, id)).toBe('lost');
  const afterFinal = await fire(admin, id, 'qualify');
  expect(afterFinal.status).toBeGreaterThanOrEqual(400);
  expect(await readStage(admin, id)).toBe('lost');
});
