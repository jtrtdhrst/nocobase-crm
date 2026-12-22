/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';

// The registry is an external Ministry service, so the E2E needs the
// application pointed at a deterministic stub: start it with
// CRM_VAT_REGISTRY_ENDPOINT=http://127.0.0.1:<port>/registry (and APP_URL).
const applicationUrl = process.env.APP_URL;
const registryEndpoint = process.env.CRM_VAT_REGISTRY_ENDPOINT;
const stubUrl = registryEndpoint ? new URL(registryEndpoint) : null;
const localStub =
  stubUrl !== null &&
  (stubUrl.hostname === '127.0.0.1' || stubUrl.hostname === 'localhost');
test.skip(
  !applicationUrl || !stubUrl || !localStub,
  'Set APP_URL and a local CRM_VAT_REGISTRY_ENDPOINT to run against a deterministic registry stub.',
);

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

const WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7] as const;

/** A valid NIP from a numeric seed, so each run creates new companies. */
function validNip(seed: number): string {
  const base = `01${String(seed % 10_000_000).padStart(7, '0')}`;
  const checksum =
    WEIGHTS.reduce(
      (sum, weight, index) => sum + weight * Number(base[index]),
      0,
    ) % 11;
  return checksum === 10 ? validNip(seed + 1) : `${base}${checksum}`;
}

const seed = Date.now() % 9_000_000;
const oldestNip = validNip(seed);
const newestNip = validNip(seed + 1);

/** The deterministic registry answer for every NIP the stub is asked about. */
function registrySubject(nip: string) {
  return {
    nip,
    name: `Registry ${nip}`,
    regon: `regon-${nip.slice(0, 9)}`,
    krs: `krs-${nip.slice(0, 10)}`,
    statusVat: 'VAT REG',
    workingAddress: `Working ${nip}`,
    residenceAddress: `Residence ${nip}`,
  };
}

let stub: Server | undefined;

test.beforeAll(async () => {
  if (!stubUrl || !localStub) return;
  stub = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', stubUrl).pathname;
    const nip = pathname.split('/').filter(Boolean).at(-1) ?? '';
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        result: { requestId: `req-${nip}`, subject: registrySubject(nip) },
      }),
    );
  });
  await new Promise<void>((resolve, reject) => {
    stub?.once('error', reject);
    stub?.listen(Number(stubUrl.port) || 80, stubUrl.hostname, resolve);
  });
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => {
    if (!stub) return resolve();
    stub.close(() => resolve());
  });
});

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function listCompanies(
  page: Page,
): Promise<Array<Record<string, unknown>>> {
  const response = await page.request.post(
    new URL('api/crmCompanies/findMany', appRoot).toString(),
    {
      data: {},
      headers: { origin: applicationOrigin },
    },
  );
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    data?: Array<Record<string, unknown>>;
  };
  return body.data ?? [];
}

async function findCompanyByNip(
  page: Page,
  nip: string,
): Promise<Record<string, unknown> | null> {
  return (await listCompanies(page)).find((row) => row.nip === nip) ?? null;
}

test('a company NIP is validated, prefetched, changed and cleared', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('crm/companies', appRoot).toString());

  const companyName = `E2E company ${Date.now()}`;
  await page.getByRole('button', { name: 'New company' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New company' });
  await createDialog.getByLabel('Name', { exact: true }).fill(companyName);

  // An invalid checksum is refused at the field and nothing is saved.
  await createDialog.getByLabel('NIP').fill('1234567890');
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(createDialog.getByRole('alert')).toHaveText('Invalid NIP');

  // A formatted valid NIP is normalized and prefetches the registry fields.
  await createDialog
    .getByLabel('NIP')
    .fill(oldestNip.replace(/^(.{3})(.{3})(.{2})(.{2})$/u, '$1-$2-$3-$4'));
  await createDialog.getByLabel('NIP').blur();
  await expect(createDialog.getByLabel('REGON')).toHaveValue(
    `regon-${oldestNip.slice(0, 9)}`,
  );
  await expect(createDialog.getByLabel('Working address')).toHaveValue(
    `Working ${oldestNip}`,
  );
  await expect(createDialog.getByLabel('Address', { exact: true })).toHaveValue(
    '',
  );
  // The registry answer also fills the name; a later manual edit wins again.
  await createDialog.getByLabel('Name', { exact: true }).fill(companyName);

  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(
    page.getByRole('row').filter({ hasText: companyName }),
  ).toBeVisible();
  await expect
    .poll(async () => (await findCompanyByNip(page, oldestNip))?.regon)
    .toBe(`regon-${oldestNip.slice(0, 9)}`);

  // Changing the NIP replaces the previous company's registry data.
  const row = page.getByRole('row').filter({ hasText: companyName });
  await row.getByRole('button', { name: `Actions for ${companyName}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit' });
  await editDialog.getByLabel('NIP').fill(newestNip);
  await editDialog.getByLabel('NIP').blur();
  await expect(editDialog.getByLabel('REGON')).toHaveValue(
    `regon-${newestNip.slice(0, 9)}`,
  );
  await editDialog.getByLabel('Name', { exact: true }).fill(companyName);
  await editDialog.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => (await findCompanyByNip(page, newestNip))?.regon)
    .toBe(`regon-${newestNip.slice(0, 9)}`);

  // Clearing the NIP removes the lookup-derived data and keeps the name.
  const changed = page.getByRole('row').filter({ hasText: companyName });
  await changed
    .getByRole('button', { name: `Actions for ${companyName}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const clearDialog = page.getByRole('dialog', { name: 'Edit' });
  await clearDialog.getByLabel('NIP').fill('');
  await clearDialog.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => {
      const company = (await listCompanies(page)).find(
        (entry) => entry.name === companyName,
      );
      return company
        ? {
            nip: company.nip ?? null,
            regon: company.regon ?? null,
            krs: company.krs ?? null,
            vatStatus: company.vatStatus ?? null,
          }
        : null;
    })
    .toEqual({ nip: null, regon: null, krs: null, vatStatus: null });
});
