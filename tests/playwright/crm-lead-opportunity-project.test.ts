/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
// A multi-step UI flow on a loaded machine needs more than the 120s default;
// each step still fails on its own assertion when something is broken.
test.describe.configure({ timeout: 300_000 });

/** Evidence screenshots, written only when the caller asks for them. */
const evidenceDirectory = process.env.CRM_FUNNEL_EVIDENCE;

async function capture(page: Page, name: string): Promise<void> {
  if (!evidenceDirectory) return;
  await page.screenshot({
    path: path.join(evidenceDirectory, `${name}.png`),
    fullPage: true,
  });
}

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

async function signIn(
  page: Page,
  username: string,
  password: string,
): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function postApi(
  page: Page,
  path: string,
  data: unknown,
  headers: Record<string, string> = {},
) {
  return page.request.post(new URL(`api/${path}`, appRoot).toString(), {
    data,
    headers: {
      origin: applicationOrigin,
      'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      ...headers,
    },
  });
}

async function createCompany(page: Page, name: string): Promise<string> {
  const response = await postApi(page, 'crmCompanies/create', { name });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    data?: { id?: string; record?: { id?: string } };
  };
  const id = body.data?.record?.id ?? body.data?.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function createContact(
  page: Page,
  companyId: string,
  firstName: string,
  lastName: string,
): Promise<void> {
  const response = await postApi(page, 'crmContacts/create', {
    companyId,
    firstName,
    lastName,
  });
  expect(response.ok()).toBe(true);
}

test('a member without project grants cannot list or open projects', async ({
  page,
  browser,
}) => {
  const suffix = Date.now();
  await signIn(page, adminUsername, adminPassword);
  const companyId = await createCompany(page, `Denied company ${suffix}`);
  const created = await postApi(page, 'crmOpportunities/create', {
    title: `Denied deal ${suffix}`,
    companyId,
  });
  expect(created.ok()).toBe(true);
  const createdBody = (await created.json()) as {
    data: { id?: string; record?: { id?: string } };
  };
  const opportunityId = createdBody.data.record?.id ?? createdBody.data.id;
  expect(opportunityId).toBeTruthy();
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    const fired = await postApi(
      page,
      `crmOpportunities/${opportunityId}/fire`,
      { transition },
    );
    expect(fired.ok()).toBe(true);
  }

  const username = `funnelmember${suffix}`;
  const member = await postApi(page, 'users', {
    name: username,
    username,
    email: `${username}@example.test`,
    password: 'Funnel-permission-test-123!',
    roleScopes: { app: ['member'] },
  });
  expect(member.status()).toBe(201);

  const context = await browser.newContext();
  const memberPage = await context.newPage();
  await signIn(memberPage, username, 'Funnel-permission-test-123!');
  const list = await memberPage.request.get(
    new URL('api/crmProjects/list', appRoot).toString(),
    { headers: { origin: applicationOrigin } },
  );
  expect(list.status()).toBe(403);
  const deniedCreate = await memberPage.request.post(
    new URL(
      `api/crmOpportunities/${opportunityId}/create-project`,
      appRoot,
    ).toString(),
    {
      data: {},
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  expect(deniedCreate.status()).toBe(403);
  await context.close();
});

test('qualifies a lead, wins its opportunity and delivers one project', async ({
  page,
}) => {
  const suffix = Date.now();
  const companyName = `Funnel company ${suffix}`;
  const contactName = `Ada Funnel ${suffix}`;
  const leadTitle = `Funnel lead ${suffix}`;
  const deliveryTask = `Kickoff delivery ${suffix}`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, adminUsername, adminPassword);
  const companyId = await createCompany(page, companyName);
  await createContact(page, companyId, 'Ada', `Funnel ${suffix}`);

  // 1. Create the lead with its client links.
  await page.goto(new URL('crm/leads', appRoot).toString());
  await page.getByRole('button', { name: 'Lead', exact: true }).click();
  const leadDialog = page.getByRole('dialog', { name: 'New lead' });
  await leadDialog.getByLabel('Title').fill(leadTitle);
  await leadDialog.getByLabel('Organization').click();
  await page.getByRole('option', { name: companyName }).click();
  await leadDialog.getByLabel('Contact person').click();
  await page.getByRole('option', { name: contactName }).click();
  await leadDialog.getByRole('button', { name: 'Create', exact: true }).click();

  // 2. An unqualified lead offers no conversion.
  await page.getByRole('link', { name: leadTitle }).click();
  const leadDrawer = page.getByRole('dialog', { name: leadTitle });
  await expect(
    leadDrawer.getByRole('button', { name: 'Convert to opportunity' }),
  ).toHaveCount(0);
  await expect(
    leadDrawer.getByText(
      'Set the prospect status to qualified before converting this lead.',
    ),
  ).toBeVisible();

  // 3. Qualify it through the lead's own edit dialog.
  await leadDrawer.getByRole('button', { name: 'Edit lead details' }).click();
  const editLeadDialog = page.getByRole('dialog', { name: 'Edit lead' });
  await editLeadDialog.getByLabel('Prospect status').click();
  await page.getByRole('option', { name: 'Qualified', exact: true }).click();
  await editLeadDialog.getByRole('button', { name: 'Save' }).click();
  const convertButton = leadDrawer.getByRole('button', {
    name: 'Convert to opportunity',
  });
  await expect(convertButton).toBeVisible();
  await capture(page, 'lead-qualified');
  await convertButton.click();
  await expect(leadDrawer.getByText('Converted').first()).toBeVisible();

  // 4. The opportunity exists with the lead's client links.
  await page.goto(new URL('crm/opportunities?view=list', appRoot).toString());
  const opportunityRow = page.getByRole('row').filter({ hasText: leadTitle });
  await expect(opportunityRow).toBeVisible({ timeout: 60_000 });
  await expect(opportunityRow).toContainText(companyName);
  await opportunityRow.getByRole('link', { name: leadTitle }).click();
  const opportunityDrawer = page.getByRole('dialog', { name: leadTitle });
  await expect(
    opportunityDrawer.getByTestId('opportunity-stage'),
  ).toContainText('New');

  // 5. Walk the pipeline to Won; the win opens the project.
  for (const stage of ['Qualified', 'Proposal', 'Negotiation', 'Won']) {
    await opportunityDrawer.getByTestId('opportunity-progress').click();
    await expect(
      opportunityDrawer.getByTestId('opportunity-stage'),
    ).toContainText(stage);
  }
  await expect(
    opportunityDrawer.getByRole('link', { name: 'Open project' }),
  ).toBeVisible();
  await capture(page, 'opportunity-won');

  // 6. The project drawer shows the source opportunity and adds delivery work.
  await opportunityDrawer.getByRole('link', { name: 'Open project' }).click();
  const projectPreview = page.getByTestId('project-preview');
  await expect(projectPreview).toBeVisible();
  await expect(
    projectPreview.getByRole('heading', { name: 'Delivery tasks' }),
  ).toBeVisible();
  await projectPreview
    .getByRole('button', { name: 'New delivery task' })
    .click();
  const taskDialog = page.getByRole('dialog', { name: 'New delivery task' });
  await taskDialog.getByLabel('Subject').fill(deliveryTask);
  await taskDialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(projectPreview.getByText(deliveryTask)).toBeVisible();
  await capture(page, 'project-details');

  // 7. The delivery task did not move the sales stage.
  const opportunities = await postApi(page, 'crmOpportunities/findMany', {
    filter: { title: leadTitle },
  });
  expect(opportunities.ok()).toBe(true);
  const opportunityRows = (
    (await opportunities.json()) as {
      data: Array<{ id: string; stage: string }>;
    }
  ).data;
  expect(opportunityRows).toHaveLength(1);
  expect(opportunityRows[0]?.stage).toBe('won');
  const opportunityId = opportunityRows[0]?.id as string;

  // 8. Repeating the Won request returns the same project, never a second one.
  const repeat = await postApi(
    page,
    `crmOpportunities/${opportunityId}/create-project`,
    {},
  );
  expect(repeat.ok()).toBe(true);
  const repeated = (await repeat.json()) as {
    data: { projectId: string; created: boolean };
  };
  expect(repeated.data.created).toBe(false);
  const projects = await page.request.get(
    new URL('api/crmProjects/list', appRoot).toString(),
    { headers: { origin: applicationOrigin } },
  );
  expect(projects.ok()).toBe(true);
  const projectRows = (
    (await projects.json()) as {
      data: {
        projects: Array<{ id: string; sourceOpportunityId: string }>;
      };
    }
  ).data.projects.filter(
    (project) => project.sourceOpportunityId === opportunityId,
  );
  expect(projectRows).toHaveLength(1);
  expect(projectRows[0]?.id).toBe(repeated.data.projectId);

  // 9. Winning did not open a legal matter.
  const matters = await postApi(page, 'crmMatters/findMany', {});
  expect(((await matters.json()) as { data: unknown[] }).data).toHaveLength(0);
});
