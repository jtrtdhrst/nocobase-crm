import { randomUUID } from 'node:crypto';

// @vitest-environment node
import { expect, vi } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { createStandaloneServer } from '../../server/standalone.js';
import { warsawDate } from '../../server/providers/vat-registry.js';

// The VAT registry is reached through the application's single fetch client.
// This mock answers only the Ministry endpoint; every case below changes the
// handler, so no test ever reaches the real registry.
type RegistryHandler = (nip: string) => Response | Promise<Response>;
let handler: RegistryHandler = () => notFoundResponse();
let registryCalls: string[] = [];

const notFoundResponse = (requestId: string | null = null) =>
  Response.json({
    result: { subject: null, ...(requestId ? { requestId } : {}) },
  });

const foundResponse = (
  nip: string,
  values: Record<string, string | undefined> = {},
  requestId = `req-${nip}`,
) =>
  Response.json({
    result: {
      requestId,
      subject: {
        nip,
        name: values.name ?? `Registry ${nip}`,
        regon: values.regon ?? '1234567890',
        krs: values.krs ?? '5260001245',
        statusVat: values.statusVat ?? 'VAT REG',
        workingAddress: values.workingAddress ?? `Working ${nip}`,
        residenceAddress: values.residenceAddress ?? `Residence ${nip}`,
      },
    },
  });

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = typeof input === 'string' ? input : input.toString();
  if (!url.includes('/api/search/nip/'))
    return new Response('{}', { status: 200 });
  const nip = decodeURIComponent(
    url.split('/api/search/nip/')[1]?.split('?')[0] ?? '',
  );
  registryCalls.push(nip);
  return handler(nip);
});
globalThis.fetch = fetchMock as unknown as typeof fetch;

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
  },
});

const key = () => `${Date.now()}.${randomUUID()}`;
const json = (body: unknown, method = 'POST') => ({
  method,
  headers: {
    'content-type': 'application/json',
    origin: 'http://localhost',
    ...(method === 'POST' || method === 'PATCH'
      ? { 'Idempotency-Key': key() }
      : {}),
  },
  body: JSON.stringify(body ?? null),
});

// Valid Polish NIPs (checksum included), one per scenario so the registry's
// short-term cache never answers for another test.
const NIP_ENRICH = '0100000005';
const NIP_NOT_FOUND = '0100001370';
const NIP_HTTP_400 = '0100002748';
const NIP_RACE_OLD = '0100004115';
const NIP_RACE_NEW = '0100005480';
const NIP_REFRESH = '0100006858';
const NIP_FORMATTED = '0100000011';
const NIP_DUPLICATE = '0100000028';
const NIP_CLEAR = '0100000034';
const NIP_CHANGE_OLD = '0100000040';
const NIP_CHANGE_NEW = '0100000057';
const NIP_MISS_OLD = '0100000086';
const NIP_MISS_NEW = '0100000092';
const NIP_PREFILLED = '0100000100';
const NIP_TYPED = '0100000117';

type Session = Awaited<ReturnType<typeof signIn>>;
type Company = Record<string, unknown>;

async function createCompany(
  session: Session,
  values: Record<string, unknown>,
) {
  const response = await session.fetch('/crmCompanies/create', json(values));
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    data: Company & { record?: Company };
  };
  return (body.data.record ?? body.data) as Company;
}

async function updateCompany(
  session: Session,
  id: string,
  values: Record<string, unknown>,
) {
  const response = await session.fetch(
    `/crmCompanies/${id}`,
    json({ values }, 'PATCH'),
  );
  return response;
}

async function findCompany(
  session: Session,
  id: string,
): Promise<Company | null> {
  const response = await session.fetch('/crmCompanies/findMany', json({}));
  expect(response.status).toBe(200);
  const body = (await response.json()) as { data: Company[] };
  return body.data.find((row) => row.id === id) ?? null;
}

async function waitFor(
  predicate: () => Promise<boolean> | boolean,
  timeoutMs = 20_000,
) {
  const start = Date.now();
  let last: unknown;
  while (Date.now() - start < timeoutMs) {
    last = await predicate();
    if (last === true) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`condition not met: ${String(last)}`);
}

test('creating a company with a NIP enriches it and persists lookup evidence', async ({
  testApp,
}) => {
  handler = (nip) => foundResponse(nip);
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, {
    name: 'Example',
    nip: NIP_ENRICH,
  });
  const id = String(company.id);
  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'enriched',
  );

  const record = await findCompany(admin, id);
  // The typed name is the user's field; the registry fills the rest.
  expect(record?.name).toBe('Example');
  expect(record?.regon).toBe('1234567890');
  expect(record?.krs).toBe('5260001245');
  expect(record?.vatStatus).toBe('VAT REG');
  expect(record?.workingAddress).toBe(`Working ${NIP_ENRICH}`);
  expect(record?.residenceAddress).toBe(`Residence ${NIP_ENRICH}`);
  expect(record?.nip).toBe(NIP_ENRICH);
  expect(record?.vatLookupStatus).toBe('enriched');
  // The lookup date is the current Europe/Warsaw date, computed at execution.
  expect(record?.vatLookupDate).toBe(warsawDate(new Date()));
  expect(record?.vatRequestId).toBe(`req-${NIP_ENRICH}`);
  expect(record?.vatLookupCompletedAt).toBeTruthy();
  expect(registryCalls.filter((nip) => nip === NIP_ENRICH)).toHaveLength(1);

  // No loop: the enrichment write starts no further lookup.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const settled = await findCompany(admin, id);
  expect(settled?.vatLookupStatus).toBe('enriched');
  expect(registryCalls.filter((nip) => nip === NIP_ENRICH)).toHaveLength(1);
});

test('a registry not-found result is recorded without losing company data', async ({
  testApp,
}) => {
  handler = () => notFoundResponse('req-not-found');
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, {
    name: 'No Registry',
    phone: '123456789',
    nip: NIP_NOT_FOUND,
  });
  const id = String(company.id);
  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'notFound',
  );

  const record = await findCompany(admin, id);
  expect(record?.name).toBe('No Registry');
  expect(record?.phone).toBe('123456789');
  expect(record?.regon).toBeNull();
  expect(record?.vatRequestId).toBe('req-not-found');
  expect(record?.vatLookupDate).toBe(warsawDate(new Date()));
});

test('invalid NIPs and checksums are rejected without a registry call', async ({
  testApp,
}) => {
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const create = await admin.fetch(
    '/crmCompanies/create',
    json({ name: 'Bad NIP', nip: '1234567890' }),
  );
  expect(create.status).toBe(400);

  const preview = await admin.fetch(
    '/crmCompanies/lookupVat',
    json({ nip: '1234567890' }),
  );
  expect(preview.status).toBe(400);
  expect(registryCalls).toEqual([]);
});

test('a Ministry HTTP 400 failures the lookup and keeps existing data', async ({
  testApp,
}) => {
  handler = () => new Response('bad request', { status: 400 });
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, {
    name: 'Kept Name',
    nip: NIP_HTTP_400,
  });
  const id = String(company.id);
  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'failed',
  );

  const record = await findCompany(admin, id);
  expect(record?.name).toBe('Kept Name');
  expect(record?.regon).toBeNull();
  expect(record?.vatLookupError).toBe('VAT_REGISTRY_HTTP_400');
  // A definitive failure is not retried.
  expect(registryCalls.filter((nip) => nip === NIP_HTTP_400)).toHaveLength(1);
});

test('a NIP change mid-request discards the stale registry answer', async ({
  testApp,
  connection,
}) => {
  registryCalls = [];
  let releaseStale!: (response: Response) => void;
  const staleResponse = new Promise<Response>((resolve) => {
    releaseStale = resolve;
  });
  let staleStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    staleStarted = resolve;
  });
  handler = (nip) => {
    if (nip === NIP_RACE_OLD) {
      staleStarted();
      return staleResponse;
    }
    return foundResponse(nip, { regon: '5555555555' }, `req-${nip}`);
  };
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const readGeneration = async (id: string) => {
    const row = await connection.repository('crmCompanies').findOne({
      filter: { id },
      select: (select) => select.fields('id', 'vatLookupGeneration'),
    });
    return Number(row?.vatLookupGeneration ?? 0);
  };

  const company = await createCompany(admin, {
    name: 'Race',
    nip: NIP_RACE_OLD,
  });
  const id = String(company.id);
  await started;

  const update = await updateCompany(admin, id, { nip: NIP_RACE_NEW });
  expect(update.status).toBe(200);
  await waitFor(async () => (await readGeneration(id)) === 2);

  // The first request answers only after the company moved to a new NIP and a
  // newer lookup generation; its answer must be discarded.
  releaseStale(
    foundResponse(NIP_RACE_OLD, { name: 'Stale name' }, 'req-stale'),
  );
  await waitFor(async () => {
    const record = await findCompany(admin, id);
    return (
      record?.nip === NIP_RACE_NEW &&
      record?.vatLookupStatus === 'enriched' &&
      record?.vatRequestId === `req-${NIP_RACE_NEW}`
    );
  });

  const record = await findCompany(admin, id);
  expect(record?.nip).toBe(NIP_RACE_NEW);
  expect(record?.name).not.toBe('Stale name');
  expect(record?.regon).toBe('5555555555');
  expect(record?.vatRequestId).toBe(`req-${NIP_RACE_NEW}`);
});

test('refresh is idempotent, keeps manual edits and skips an unchanged NIP', async ({
  testApp,
  connection,
}) => {
  handler = (nip) => foundResponse(nip, { name: 'Registry Refresh' });
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const readGeneration = async (id: string) => {
    const row = await connection.repository('crmCompanies').findOne({
      filter: { id },
      select: (select) => select.fields('id', 'vatLookupGeneration'),
    });
    return Number(row?.vatLookupGeneration ?? 0);
  };

  const company = await createCompany(admin, {
    name: 'Refresh',
    nip: NIP_REFRESH,
  });
  const id = String(company.id);
  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'enriched',
  );
  const generation = await readGeneration(id);

  // Editing an unrelated field (and the name) does not start a lookup.
  const edit = await updateCompany(admin, id, {
    industry: 'Software',
    name: 'My Own Name',
  });
  expect(edit.status).toBe(200);
  expect(await readGeneration(id)).toBe(generation);

  const refreshKey = key();
  const refresh = () =>
    admin.fetch(`/crmCompanies/${id}/refreshVat`, {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        'Idempotency-Key': refreshKey,
      },
    });
  const first = await refresh();
  expect(first.status).toBe(200);
  expect(await readGeneration(id)).toBe(generation + 1);

  const replay = await refresh();
  expect(replay.status).toBe(200);
  expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
  expect(await readGeneration(id)).toBe(generation + 1);

  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'enriched',
  );
  const record = await findCompany(admin, id);
  expect(record?.name).toBe('My Own Name');
  expect(record?.industry).toBe('Software');
  // A cached registry answer for the same NIP and date is reused.
  expect(registryCalls.filter((nip) => nip === NIP_REFRESH)).toHaveLength(1);
});

test('a formatted NIP is stored as ten digits', async ({ testApp }) => {
  handler = (nip) => foundResponse(nip);
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, {
    name: 'Formatted',
    nip: '010-00-00-01-1',
  });

  expect(company.nip).toBe(NIP_FORMATTED);
});

test('an invalid NIP is rejected on update and an empty NIP is allowed', async ({
  testApp,
}) => {
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, { name: 'Empty NIP', nip: '' });
  const id = String(company.id);
  expect(company.nip ?? null).toBeNull();

  const invalid = await updateCompany(admin, id, { nip: '1234567890' });
  expect(invalid.status).toBe(400);

  const empty = await updateCompany(admin, id, { nip: '' });
  expect(empty.status).toBe(200);
  expect((await findCompany(admin, id))?.nip ?? null).toBeNull();
});

test('a duplicate NIP answers 409 on create and on update', async ({
  testApp,
}) => {
  handler = (nip) => foundResponse(nip);
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const first = await createCompany(admin, {
    name: 'First',
    nip: NIP_DUPLICATE,
  });
  const second = await createCompany(admin, { name: 'Second' });

  const duplicateCreate = await admin.fetch(
    '/crmCompanies/create',
    json({ name: 'Duplicate', nip: NIP_DUPLICATE }),
  );
  expect(duplicateCreate.status).toBe(409);

  const duplicateUpdate = await updateCompany(admin, String(second.id), {
    nip: NIP_DUPLICATE,
  });
  expect(duplicateUpdate.status).toBe(409);

  const untouched = await findCompany(admin, String(second.id));
  expect(untouched?.nip ?? null).toBeNull();
  expect((await findCompany(admin, String(first.id)))?.nip).toBe(NIP_DUPLICATE);
});

test('a registry-prefilled create name is not recorded as manual', async ({
  testApp,
  connection,
}) => {
  handler = (nip) => foundResponse(nip);
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const prefilled = await createCompany(admin, {
    name: 'Registry name',
    nip: NIP_PREFILLED,
    registryFields: ['name'],
  });
  const typed = await createCompany(admin, {
    name: 'Typed name',
    nip: NIP_TYPED,
  });
  const manualFields = async (id: string): Promise<string[]> => {
    const row = await connection.repository('crmCompanies').findOne({
      filter: { id },
      select: (select) => select.fields('id', 'vatLookupManualFields'),
    });
    return (row?.vatLookupManualFields ?? []) as string[];
  };

  expect(await manualFields(String(prefilled.id))).not.toContain('name');
  expect(await manualFields(String(typed.id))).toContain('name');
});

test('clearing the NIP removes lookup-derived data but keeps manual and other-source data', async ({
  testApp,
  connection,
}) => {
  handler = (nip) => foundResponse(nip);
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, {
    name: 'Typed name',
    nip: NIP_CLEAR,
  });
  const id = String(company.id);
  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'enriched',
  );

  // A person corrects one mapped field afterwards; another field belongs to a
  // different source and never came from the registry.
  const manual = await updateCompany(admin, id, {
    name: 'Manual name',
    legalName: 'Other source',
  });
  expect(manual.status).toBe(200);

  const cleared = await updateCompany(admin, id, { nip: '' });
  expect(cleared.status).toBe(200);

  const record = await findCompany(admin, id);
  expect(record?.nip ?? null).toBeNull();
  expect(record?.regon ?? null).toBeNull();
  expect(record?.krs ?? null).toBeNull();
  expect(record?.vatStatus ?? null).toBeNull();
  expect(record?.workingAddress ?? null).toBeNull();
  expect(record?.residenceAddress ?? null).toBeNull();
  expect(record?.name).toBe('Manual name');
  expect(record?.legalName).toBe('Other source');

  // The provenance is persisted, not only the values of this session.
  const stored = await connection.repository('crmCompanies').findOne({
    filter: { id },
    select: (select) =>
      select.fields('id', 'vatLookupSnapshot', 'vatLookupDate', 'vatRequestId'),
  });
  expect(stored?.vatLookupSnapshot).toBeNull();
  expect(stored?.vatLookupDate).toBeNull();
  expect(stored?.vatRequestId).toBeNull();

  // Reopening the record shows the same cleared state.
  const reopened = await findCompany(admin, id);
  expect(reopened?.regon ?? null).toBeNull();
  expect(reopened?.name).toBe('Manual name');
});

test('changing the NIP replaces the previous company data with the new answer', async ({
  testApp,
}) => {
  handler = (nip) =>
    nip === NIP_CHANGE_NEW
      ? foundResponse(nip, { regon: '9999999999', krs: '8888888888' })
      : foundResponse(nip, { regon: '1111111111', krs: '2222222222' });
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, {
    name: 'Changing',
    nip: NIP_CHANGE_OLD,
  });
  const id = String(company.id);
  await waitFor(
    async () =>
      (await findCompany(admin, id))?.vatRequestId === `req-${NIP_CHANGE_OLD}`,
  );

  const changed = await updateCompany(admin, id, { nip: NIP_CHANGE_NEW });
  expect(changed.status).toBe(200);

  await waitFor(async () => {
    const record = await findCompany(admin, id);
    return (
      record?.nip === NIP_CHANGE_NEW &&
      record?.vatRequestId === `req-${NIP_CHANGE_NEW}` &&
      record?.vatLookupStatus === 'enriched'
    );
  });
  const record = await findCompany(admin, id);
  expect(record?.regon).toBe('9999999999');
  expect(record?.krs).toBe('8888888888');
});

test('a NIP changed to an unknown one leaves no previous company data', async ({
  testApp,
}) => {
  handler = (nip) =>
    nip === NIP_MISS_NEW ? notFoundResponse('req-miss') : foundResponse(nip);
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);

  const company = await createCompany(admin, {
    name: 'Old company',
    nip: NIP_MISS_OLD,
  });
  const id = String(company.id);
  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'enriched',
  );
  expect((await findCompany(admin, id))?.regon).toBe('1234567890');

  const changed = await updateCompany(admin, id, { nip: NIP_MISS_NEW });
  expect(changed.status).toBe(200);

  await waitFor(
    async () => (await findCompany(admin, id))?.vatLookupStatus === 'notFound',
  );
  const record = await findCompany(admin, id);
  expect(record?.nip).toBe(NIP_MISS_NEW);
  expect(record?.regon ?? null).toBeNull();
  expect(record?.krs ?? null).toBeNull();
  expect(record?.vatStatus ?? null).toBeNull();
  expect(record?.workingAddress ?? null).toBeNull();
  expect(record?.residenceAddress ?? null).toBeNull();
});

test('unauthorized users cannot update companies or trigger lookups', async ({
  testApp,
}) => {
  registryCalls = [];
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const company = await createCompany(admin, { name: 'Guarded' });
  const id = String(company.id);
  const userCreate = await admin.fetch(
    '/users',
    json({
      name: 'Plain member',
      username: 'plainmember',
      email: 'plain-member@example.test',
      password: 'Plain-member-123!',
      roleScopes: { app: ['member'] },
    }),
  );
  expect(userCreate.status).toBe(201);
  const member = await signIn(testApp, {
    username: 'plainmember',
    password: 'Plain-member-123!',
  });

  expect((await updateCompany(member, id, { name: 'Hijacked' })).status).toBe(
    403,
  );
  expect(
    (
      await member.fetch(
        '/crmCompanies/lookupVat',
        json({ nip: NIP_ENRICH, id }),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await member.fetch(`/crmCompanies/${id}/refreshVat`, {
        method: 'POST',
        headers: { origin: 'http://localhost', 'Idempotency-Key': key() },
      })
    ).status,
  ).toBe(403);
  expect(registryCalls).toEqual([]);

  const anonymous = await testApp.request(
    '/crmCompanies/lookupVat',
    json({ nip: NIP_ENRICH }),
  );
  expect(anonymous.status).toBe(401);
});
