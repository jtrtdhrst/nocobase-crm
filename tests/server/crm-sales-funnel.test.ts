import { randomUUID } from 'node:crypto';

// @vitest-environment node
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
const headers = (key = idempotencyKey()) => ({
  'content-type': 'application/json',
  origin: 'http://localhost',
  'Idempotency-Key': key,
});
const json = (body: unknown, key = idempotencyKey()) => ({
  method: 'POST',
  headers: headers(key),
  body: JSON.stringify(body),
});
const get = () => ({
  method: 'GET',
  headers: { origin: 'http://localhost' },
});

type Session = Awaited<ReturnType<typeof signIn>>;

async function createCompany(session: Session, name: string): Promise<string> {
  const response = await session.fetch('/crmCompanies/create', json({ name }));
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { record?: { id?: string }; id?: string };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createContact(
  session: Session,
  companyId: string,
): Promise<string> {
  const response = await session.fetch(
    '/crmContacts/create',
    json({ companyId, firstName: 'Ada', lastName: 'Funnel' }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { record?: { id?: string }; id?: string };
  };
  const id = body.data.record?.id ?? body.data.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createLead(
  session: Session,
  values: {
    title: string;
    companyId: string;
    contactId: string;
  },
): Promise<string> {
  const response = await session.fetch(
    '/crmLeads/create',
    json({ ...values, labels: [] }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as { data: { id: string } };
  return body.data.id;
}

async function createOpportunity(
  session: Session,
  values: { title: string; companyId: string },
): Promise<{ id: string; stage: string; version: number }> {
  const response = await session.fetch(
    '/crmOpportunities/create',
    json(values),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: {
      record?: { id: string; stage: string; lifecycleVersion: number };
      id?: string;
      stage?: string;
      lifecycleVersion?: number;
    };
  };
  const record = body.data.record ?? body.data;
  return {
    id: String(record.id),
    stage: String(record.stage ?? 'new'),
    version: Number(record.lifecycleVersion ?? 0),
  };
}

async function fire(
  session: Session,
  id: string,
  transition: string,
  expectVersion?: number,
): Promise<Response> {
  return session.fetch(
    `/crmOpportunities/${id}/fire`,
    json({
      transition,
      ...(expectVersion === undefined ? {} : { expectVersion }),
    }),
  );
}

async function fireResult(
  response: Response,
): Promise<{ stage: string; version: number; projectId?: string }> {
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: {
      state?: string;
      version?: number;
      projectId?: string;
      record?: { stage?: string; lifecycleVersion?: number };
    };
  };
  return {
    stage: String(body.data.state ?? body.data.record?.stage),
    version: Number(body.data.version ?? body.data.record?.lifecycleVersion),
    ...(body.data.projectId ? { projectId: body.data.projectId } : {}),
  };
}

async function findRows(
  session: Session,
  repository: string,
  filter: Record<string, unknown> = {},
): Promise<Array<Record<string, unknown>>> {
  const response = await session.fetch(
    `/${repository}/findMany`,
    json(Object.keys(filter).length > 0 ? { filter } : {}),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: Array<Record<string, unknown>>;
  };
  return body.data;
}

/** Projects are read through their own list route, which has no generic repository action. */
async function findProjects(
  session: Session,
  filter: Record<string, unknown> = {},
): Promise<Array<Record<string, unknown>>> {
  const response = await session.fetch('/crmProjects/list', get());
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: { projects: Array<Record<string, unknown>> };
  };
  return body.data.projects.filter((project) =>
    Object.entries(filter).every(([field, value]) => project[field] === value),
  );
}

/** Moves a fresh opportunity to won and returns the project the win opened. */
async function winOpportunity(
  session: Session,
  id: string,
  version: number,
): Promise<{ projectId: string; version: number }> {
  let current = version;
  for (const transition of ['qualify', 'propose', 'negotiate']) {
    const result = await fireResult(
      await fire(session, id, transition, current),
    );
    current = result.version;
  }
  const won = await fireResult(await fire(session, id, 'win', current));
  expect(won.stage).toBe('won');
  expect(won.projectId).toBeTruthy();
  return { projectId: won.projectId as string, version: won.version };
}

test(
  'a qualified lead opens an opportunity, and winning opens exactly one project',
  { timeout: 120_000 },
  async ({ testApp }) => {
    const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
    const companyId = await createCompany(admin, 'Funnel company');
    const contactId = await createContact(admin, companyId);
    const leadId = await createLead(admin, {
      title: 'Funnel lead',
      companyId,
      contactId,
    });

    // An unqualified lead never converts, even through the direct API.
    const refused = await admin.fetch(`/crmLeads/${leadId}/convert`, {
      method: 'POST',
      headers: headers(),
    });
    expect(refused.status).toBe(400);
    expect(
      ((await refused.json()) as { error?: { reason?: string } }).error?.reason,
    ).toBe('CRM_LEAD_NOT_QUALIFIED');

    const qualified = await admin.fetch(
      `/crmLeads/${leadId}/update`,
      json({ prospectStatus: 'qualified' }),
    );
    expect(qualified.status).toBe(200);
    const converted = await admin.fetch(`/crmLeads/${leadId}/convert`, {
      method: 'POST',
      headers: headers(),
    });
    expect(converted.status).toBe(200);
    const conversion = (await converted.json()) as {
      data: { leadId: string; opportunityId: string };
    };
    expect(conversion.data.leadId).toBe(leadId);
    const opportunityId = conversion.data.opportunityId;
    const [opportunity] = await findRows(admin, 'crmOpportunities', {
      id: opportunityId,
    });
    expect(opportunity).toMatchObject({ companyId, contactId, stage: 'new' });

    // An active opportunity cannot open a project.
    const beforeWin = await admin.fetch(
      `/crmOpportunities/${opportunityId}/create-project`,
      json({}),
    );
    expect(beforeWin.status).toBe(400);
    expect(
      ((await beforeWin.json()) as { error?: { reason?: string } }).error
        ?.reason,
    ).toBe('CRM_OPPORTUNITY_NOT_WON');
    expect(
      await findProjects(admin, { sourceOpportunityId: opportunityId }),
    ).toHaveLength(0);

    const won = await winOpportunity(
      admin,
      opportunityId,
      Number(opportunity?.lifecycleVersion ?? 0),
    );
    const projects = await findProjects(admin, {
      sourceOpportunityId: opportunityId,
    });
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({
      id: won.projectId,
      companyId,
      contactId,
      ownerId: opportunity?.ownerId,
      status: 'planned',
      title: 'Funnel lead',
    });

    // A repeated create request answers with the existing project.
    const repeat = await admin.fetch(
      `/crmOpportunities/${opportunityId}/create-project`,
      json({}),
    );
    expect(repeat.status).toBe(200);
    const repeated = (await repeat.json()) as {
      data: { projectId: string; created: boolean };
    };
    expect(repeated.data).toEqual({
      opportunityId,
      projectId: won.projectId,
      created: false,
    });
    expect(
      await findProjects(admin, { sourceOpportunityId: opportunityId }),
    ).toHaveLength(1);

    // A delivery task belongs to the project and leaves the sales stage alone.
    const task = await admin.fetch(
      '/crmTasks/create',
      json({ subject: 'Deliver the funnel', projectId: won.projectId }),
    );
    expect(task.status).toBe(200);
    const taskBody = (await task.json()) as {
      data: {
        id?: string;
        projectId?: string;
        opportunityId?: string | null;
        record?: {
          id: string;
          projectId?: string;
          opportunityId?: string | null;
        };
      };
    };
    const taskRecord = taskBody.data.record ?? taskBody.data;
    expect(taskRecord.projectId).toBe(won.projectId);
    expect(taskRecord.opportunityId ?? null).toBeNull();
    const [afterTask] = await findRows(admin, 'crmOpportunities', {
      id: opportunityId,
    });
    expect(afterTask?.stage).toBe('won');

    // Winning does not open a legal matter.
    expect(await findRows(admin, 'crmMatters', {})).toHaveLength(0);
  },
);

test(
  'a lost opportunity opens no project, and a refused win changes nothing',
  { timeout: 120_000 },
  async ({ testApp }) => {
    const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
    const companyId = await createCompany(admin, 'Lost company');
    const opportunity = await createOpportunity(admin, {
      title: 'Lost deal',
      companyId,
    });
    const lose = await fireResult(
      await fire(admin, opportunity.id, 'lose', opportunity.version),
    );
    expect(lose.stage).toBe('lost');
    const createFromLost = await admin.fetch(
      `/crmOpportunities/${opportunity.id}/create-project`,
      json({}),
    );
    expect(createFromLost.status).toBe(400);
    expect(
      await findProjects(admin, {
        sourceOpportunityId: opportunity.id,
      }),
    ).toHaveLength(0);

    // A stale expected version refuses the win before any project is written.
    const second = await createOpportunity(admin, {
      title: 'Stale win',
      companyId,
    });
    let version = second.version;
    for (const transition of ['qualify', 'propose', 'negotiate']) {
      version = (
        await fireResult(await fire(admin, second.id, transition, version))
      ).version;
    }
    const stale = await fire(admin, second.id, 'win', 0);
    expect(stale.status).toBe(409);
    const [unchanged] = await findRows(admin, 'crmOpportunities', {
      id: second.id,
    });
    expect(unchanged?.stage).toBe('negotiation');
    expect(
      await findProjects(admin, { sourceOpportunityId: second.id }),
    ).toHaveLength(0);

    const won = await fireResult(await fire(admin, second.id, 'win', version));
    expect(won.stage).toBe('won');
    expect(
      await findProjects(admin, { sourceOpportunityId: second.id }),
    ).toHaveLength(1);
  },
);

test(
  'concurrent project requests keep one project, and project access is permission-guarded',
  { timeout: 120_000 },
  async ({ testApp }) => {
    const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
    const companyId = await createCompany(admin, 'Race company');
    const opportunity = await createOpportunity(admin, {
      title: 'Race deal',
      companyId,
    });
    const won = await winOpportunity(
      admin,
      opportunity.id,
      opportunity.version,
    );

    // Two independent requests race on the same won opportunity.
    const [first, second] = await Promise.all([
      admin.fetch(
        `/crmOpportunities/${opportunity.id}/create-project`,
        json({}),
      ),
      admin.fetch(
        `/crmOpportunities/${opportunity.id}/create-project`,
        json({}),
      ),
    ]);
    for (const response of [first, second]) {
      expect(response.status).toBeLessThan(400);
      const body = (await response.json()) as { data: { projectId: string } };
      expect(body.data.projectId).toBe(won.projectId);
    }
    const projects = await findProjects(admin, {
      sourceOpportunityId: opportunity.id,
    });
    expect(projects).toHaveLength(1);

    // The generic create action is not a second door to a project.
    const direct = await admin.fetch(
      '/crmProjects/create',
      json({ title: 'Bypass', sourceOpportunityId: opportunity.id }),
    );
    expect(direct.status).toBeGreaterThanOrEqual(400);

    // A member without CRM grants sees and changes nothing.
    const username = `funnelmember${Date.now()}`;
    const created = await admin.fetch(
      '/users',
      json({
        name: username,
        username,
        email: `${username}@example.test`,
        password: 'Funnel-permission-test-123!',
        roleScopes: { app: ['member'] },
      }),
    );
    expect(created.status).toBe(201);
    const member = await signIn(testApp, {
      username,
      password: 'Funnel-permission-test-123!',
    });
    const deniedView = await member.fetch(
      `/crmProjects/${won.projectId}/view`,
      get(),
    );
    expect(deniedView.status).toBe(403);
    const deniedCreate = await member.fetch(
      `/crmOpportunities/${opportunity.id}/create-project`,
      json({}),
    );
    expect(deniedCreate.status).toBe(403);
    const deniedList = await member.fetch('/crmProjects/list', get());
    expect(deniedList.status).toBe(403);
  },
);
