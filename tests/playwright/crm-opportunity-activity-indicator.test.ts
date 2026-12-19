/// <reference lib="dom" />
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const applicationUrl = process.env.APP_URL?.replace(/\/$/, '');
test.skip(!applicationUrl, 'Set APP_URL to the running application entry.');
const credentials =
  process.env.E2E_USERNAME && process.env.E2E_PASSWORD
    ? { username: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD }
    : {
        username: process.env.APP_USERNAME ?? 'nocobase',
        password: process.env.APP_PASSWORD ?? 'admin123',
      };

function appPath(pathname: string): string {
  return `${applicationUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function apiPath(pathname: string): string {
  return appPath(`/api${pathname.startsWith('/') ? pathname : `/${pathname}`}`);
}

function apiOrigin(): string {
  if (!applicationUrl)
    throw new Error('APP_URL must be set for CRM E2E tests.');
  return new URL(applicationUrl).origin;
}

function writeHeaders(): Record<string, string> {
  return {
    origin: apiOrigin(),
    'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
  };
}

async function signIn(
  page: Page,
  identity: { readonly username: string; readonly password: string },
): Promise<void> {
  await page.goto(appPath('/login'));
  await page.getByLabel('Username or email').fill(identity.username);
  await page.getByRole('textbox', { name: 'Password' }).fill(identity.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'Opportunities' })).toBeVisible();
}

function responseId(body: unknown): string {
  const data = (body as { data?: unknown } | null)?.data as
    { id?: unknown; record?: { id?: unknown } } | undefined;
  const id = data?.record?.id ?? data?.id;
  if (typeof id !== 'string') {
    throw new Error('The CRM API did not return a record id.');
  }
  return id;
}

async function createCompany(page: Page, name: string): Promise<string> {
  const response = await page
    .context()
    .request.post(apiPath('/crmCompanies/create'), {
      headers: writeHeaders(),
      data: { name, industry: 'Manufacturing' },
    });
  expect(response.status()).toBe(200);
  return responseId(await response.json());
}

async function createOpportunity(
  page: Page,
  companyId: string,
  title: string,
): Promise<string> {
  const response = await page
    .context()
    .request.post(apiPath('/crmOpportunities/create'), {
      headers: writeHeaders(),
      data: { title, companyId, amountCents: 125000, currency: 'PLN' },
    });
  expect(response.status()).toBe(200);
  return responseId(await response.json());
}

async function createActivity(
  page: Page,
  opportunityId: string,
  values: {
    readonly subject: string;
    readonly activityType: 'call' | 'meeting' | 'email' | 'follow_up' | 'task';
    readonly dueAt?: string;
  },
): Promise<string> {
  const response = await page
    .context()
    .request.post(apiPath('/crmTasks/create'), {
      headers: writeHeaders(),
      data: { ...values, opportunityId },
    });
  expect(response.status()).toBe(200);
  return responseId(await response.json());
}

async function closeActivity(page: Page, taskId: string): Promise<void> {
  const response = await page
    .context()
    .request.post(apiPath('/crmTasks/updateOne'), {
      headers: { ...writeHeaders(), 'Content-Type': 'application/json' },
      data: { filter: { id: taskId }, values: { status: 'done' } },
    });
  expect(response.status()).toBe(200);
}

function popover(page: Page) {
  return page.locator('[data-slot="popover-content"]');
}

test('shows next-activity health on cards and in the list, with one stage per view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, credentials);

  const suffix = randomUUID().slice(0, 8);
  const companyId = await createCompany(page, `Activity Co ${suffix}`);
  const futureTitle = `Future call ${suffix}`;
  const overdueTitle = `Overdue meeting ${suffix}`;
  const undatedTitle = `Undated task ${suffix}`;
  const futureId = await createOpportunity(page, companyId, futureTitle);
  const overdueId = await createOpportunity(page, companyId, overdueTitle);
  const undatedId = await createOpportunity(page, companyId, undatedTitle);

  await createActivity(page, futureId, {
    subject: `Call the client ${suffix}`,
    activityType: 'call',
    dueAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
  });
  const overdueMeeting = await createActivity(page, overdueId, {
    subject: `Meeting on site ${suffix}`,
    activityType: 'meeting',
    dueAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await createActivity(page, overdueId, {
    subject: `Send the summary ${suffix}`,
    activityType: 'email',
    dueAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await createActivity(page, undatedId, {
    subject: `Prepare the offer ${suffix}`,
    activityType: 'task',
  });

  await page.goto(appPath('/crm/opportunities'));
  const board = page.getByTestId('opportunities-kanban');
  await expect(board).toBeVisible();

  const futureCard = page.locator(`[data-opportunity-id="${futureId}"]`);
  const overdueCard = page.locator(`[data-opportunity-id="${overdueId}"]`);
  const undatedCard = page.locator(`[data-opportunity-id="${undatedId}"]`);
  await expect(
    futureCard.locator('[data-activity-health="scheduled"]'),
  ).toBeVisible();
  await expect(
    overdueCard.locator('[data-activity-health="overdue"]'),
  ).toBeVisible();
  await expect(
    undatedCard.locator('[data-activity-health="missing"]'),
  ).toBeVisible();

  // Stage is shown by the Kanban column, never again on the card.
  for (const card of [futureCard, overdueCard, undatedCard]) {
    await expect(card.locator('[data-testid^="stage-select-"]')).toHaveCount(0);
    await expect(card.getByText('New', { exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('region', { name: 'New' })).toBeVisible();

  // The dot is a button with a popover: type, subject, local due date or an explicit "No due date".
  await futureCard.locator('[data-activity-health="scheduled"]').click();
  await expect(popover(page).getByText('Call', { exact: true })).toBeVisible();
  await expect(
    popover(page).getByText(`Call the client ${suffix}`),
  ).toBeVisible();
  const dueValue = popover(page)
    .locator('dt')
    .filter({ hasText: 'Due date' })
    .locator('xpath=following-sibling::dd[1]');
  await expect(dueValue).toBeVisible();
  await expect(dueValue).toHaveText(/\d{4}/);
  await expect(dueValue).not.toHaveText('No due date');
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);

  await overdueCard.locator('[data-activity-health="overdue"]').click();
  await expect(
    popover(page).getByText('Meeting', { exact: true }),
  ).toBeVisible();
  await expect(
    popover(page).getByText(`Meeting on site ${suffix}`),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await undatedCard.locator('[data-activity-health="missing"]').click();
  await expect(popover(page).getByText('Task', { exact: true })).toBeVisible();
  await expect(
    popover(page).getByText(`Prepare the offer ${suffix}`),
  ).toBeVisible();
  await expect(
    popover(page).getByText('No due date', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // Closing the overdue activity moves the indicator to the next open one.
  // The page listens to the app's crmTasks data changes, so the close is made
  // over the API and then an activity the app itself writes (the drawer form)
  // must refresh the dot without a page reload.
  await closeActivity(page, overdueMeeting);
  await page
    .locator(`[data-opportunity-id="${overdueId}"]`)
    .getByRole('button', { name: overdueTitle, exact: true })
    .click();
  const overdueDrawer = page.getByRole('dialog', { name: overdueTitle });
  await overdueDrawer
    .getByRole('textbox', { name: 'Activity', exact: true })
    .fill(`Follow up ${suffix}`);
  await overdueDrawer.getByRole('button', { name: 'Add activity' }).click();
  await expect(
    overdueDrawer.getByText(`Follow up ${suffix}`, { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(overdueDrawer).toBeHidden();
  await expect(
    page
      .locator(`[data-opportunity-id="${overdueId}"]`)
      .locator('[data-activity-health="scheduled"]'),
  ).toBeVisible();

  // The drawer shows the stage once, in its header, and none in Details.
  await page
    .locator(`[data-opportunity-id="${futureId}"]`)
    .getByRole('button', { name: futureTitle, exact: true })
    .click();
  const drawer = page.getByRole('dialog', { name: futureTitle });
  await expect(
    drawer.getByRole('heading', { name: futureTitle }),
  ).toBeVisible();
  await expect(drawer.getByTestId('opportunity-stage')).toHaveCount(1);
  await expect(drawer.locator('dt').filter({ hasText: /^Stage$/ })).toHaveCount(
    0,
  );
  // Escape closes the drawer; clicking × can land on the page underneath while
  // the drawer animates away and leave an unrelated menu open.
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // The list keeps one Stage column and the same indicator.
  await page.getByRole('tab', { name: 'List' }).click();
  const search = page.getByRole('searchbox', {
    name: 'Search deals or companies',
  });
  await search.fill(futureTitle);
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('q') === futureTitle,
  );
  await expect(page.getByRole('columnheader', { name: 'Stage' })).toHaveCount(
    1,
  );
  const row = page.getByRole('row').filter({ hasText: futureTitle });
  await expect(row.locator('[data-activity-health="scheduled"]')).toBeVisible();

  // Mobile: the indicator is focusable, opens by keyboard, Escape closes it and nothing overflows.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Kanban' }).click();
  const mobileCard = page.locator(`[data-opportunity-id="${futureId}"]`);
  const mobileDot = mobileCard.locator('[data-activity-health="scheduled"]');
  await mobileDot.focus();
  await expect(mobileDot).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(popover(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(hasHorizontalOverflow).toBe(false);
});

test('never shows activity details or a false missing state without crm.tasks view', async ({
  page,
  browser,
}) => {
  await signIn(page, credentials);
  const suffix = randomUUID().slice(0, 8);
  const companyId = await createCompany(page, `Denied Co ${suffix}`);
  const title = `Denied activity ${suffix}`;
  const opportunityId = await createOpportunity(page, companyId, title);
  await createActivity(page, opportunityId, {
    subject: `Secret call ${suffix}`,
    activityType: 'call',
    dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });

  const permissionSetKey = `crm-activity-view-${suffix}`;
  const permissionSetResponse = await page
    .context()
    .request.post(apiPath('/authorization/permissionSets'), {
      headers: writeHeaders(),
      data: {
        key: permissionSetKey,
        grants: [
          {
            resource: { type: 'composite', id: 'crm.opportunities' },
            actions: [
              {
                action: 'view',
                policy: {
                  type: 'composite',
                  scopes: { opportunities: 'allRecords' },
                },
              },
            ],
          },
          {
            // Create without view: the activities list must not claim to be
            // empty for a person who cannot read it.
            resource: { type: 'composite', id: 'crm.tasks' },
            actions: [
              {
                action: 'create',
                policy: {
                  type: 'composite',
                  scopes: { tasks: 'allRecords' },
                },
              },
            ],
          },
        ],
      },
    });
  expect(permissionSetResponse.status()).toBe(201);
  const username = `crmactivity${suffix}`;
  const password = 'CRM-Activity-123!';
  const userResponse = await page.context().request.post(apiPath('/users'), {
    headers: writeHeaders(),
    data: {
      name: username,
      username,
      email: `${username}@example.test`,
      password,
      roleScopes: { app: ['member', permissionSetKey] },
    },
  });
  expect(userResponse.status()).toBe(201);

  const deniedContext = await newBrowserContext(browser);
  try {
    const deniedPage = await deniedContext.newPage();
    const taskReads: string[] = [];
    deniedPage.on('request', (request) => {
      if (request.url().includes('/crmTasks/findMany')) {
        taskReads.push(request.url());
      }
    });
    await signIn(deniedPage, { username, password });
    await deniedPage.goto(appPath('/crm/opportunities'));
    const card = deniedPage.locator(`[data-opportunity-id="${opportunityId}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator('[data-activity-health]')).toHaveCount(0);
    await expect(deniedPage.getByText(`Secret call ${suffix}`)).toHaveCount(0);
    await expect(deniedPage.getByText('No scheduled activity')).toHaveCount(0);
    // The drawer keeps the create form but names the missing read permission
    // instead of rendering an empty activity list.
    await card.getByRole('button', { name: title, exact: true }).click();
    const deniedDrawer = deniedPage.getByRole('dialog', { name: title });
    await expect(
      deniedDrawer.getByText(
        'Your role cannot view activities for this opportunity.',
      ),
    ).toBeVisible();
    await expect(
      deniedDrawer.getByText('No scheduled activities.'),
    ).toHaveCount(0);
    expect(taskReads).toEqual([]);
  } finally {
    await deniedContext.close();
  }
});

async function newBrowserContext(browser: Browser) {
  return browser.newContext({ locale: 'en-US' });
}
