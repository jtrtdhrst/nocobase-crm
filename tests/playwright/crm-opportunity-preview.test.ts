/// <reference lib="dom" />
import { DEFAULT_ADMIN_CREDENTIALS } from '@nocobase/app-plugin-authentication/testing';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const applicationUrl = process.env.APP_URL?.replace(/\/$/, '');
test.skip(!applicationUrl, 'Set APP_URL to the running application entry.');
const adminCredentials =
  process.env.E2E_USERNAME && process.env.E2E_PASSWORD
    ? {
        username: process.env.E2E_USERNAME,
        password: process.env.E2E_PASSWORD,
      }
    : process.env.APP_USERNAME && process.env.APP_PASSWORD
      ? {
          username: process.env.APP_USERNAME,
          password: process.env.APP_PASSWORD,
        }
      : DEFAULT_ADMIN_CREDENTIALS;

function appPath(pathname: string): string {
  return `${applicationUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function apiPath(pathname: string): string {
  return appPath(`/api${pathname.startsWith('/') ? pathname : `/${pathname}`}`);
}

function apiOrigin(): string {
  if (!applicationUrl) {
    throw new Error('APP_URL must be set for CRM preview browser tests.');
  }
  return new URL(applicationUrl).origin;
}

/** Headers for a CRM write: its origin and the required idempotency key. */
function writeHeaders(): Record<string, string> {
  return {
    origin: apiOrigin(),
    'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
  };
}

async function signIn(
  page: Page,
  credentials: { readonly username: string; readonly password: string },
): Promise<void> {
  await page.goto(appPath('/login'));
  await page.getByLabel('Username or email').fill(credentials.username);
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByRole('link', { name: 'Opportunities', exact: true }),
  ).toBeVisible();
}

function responseId(body: unknown): string {
  const data = (body as { data?: unknown } | null)?.data as
    { id?: unknown; record?: { id?: unknown } } | undefined;
  const id = data?.record?.id ?? data?.id;
  if (typeof id !== 'string')
    throw new Error('The CRM API did not return a record id.');
  return id;
}

async function createOpportunity(
  page: Page,
  title: string,
  expectedCloseDate?: string,
): Promise<{
  companyId: string;
  companyName: string;
  contactId: string;
  contactName: string;
  expectedCloseDate?: string;
  id: string;
  ownerName: string;
}> {
  const companyName = `Northwind ${randomUUID().slice(0, 8)}`;
  const companyResponse = await page
    .context()
    .request.post(apiPath('/crmCompanies/create'), {
      headers: writeHeaders(),
      data: {
        name: companyName,
        industry: 'Manufacturing',
        phone: '+1 206 555 0123',
      },
    });
  expect(companyResponse.status()).toBe(200);
  const companyId = responseId(await companyResponse.json());

  const contactName = `Morgan ${randomUUID().slice(0, 6)}`;
  const contactResponse = await page
    .context()
    .request.post(apiPath('/crmContacts/create'), {
      headers: writeHeaders(),
      data: {
        companyId,
        firstName: contactName.split(' ')[0],
        lastName: contactName.split(' ')[1],
        email: 'morgan@northwind.example',
        phone: '+1 425 555 0199',
        title: 'Commercial Director',
      },
    });
  expect(contactResponse.status()).toBe(200);
  const contactId = responseId(await contactResponse.json());

  const opportunityResponse = await page
    .context()
    .request.post(apiPath('/crmOpportunities/create'), {
      headers: writeHeaders(),
      data: {
        title,
        companyId,
        contactId,
        amountCents: 825000,
        currency: 'USD',
        ...(expectedCloseDate ? { expectedCloseDate } : {}),
      },
    });
  expect(opportunityResponse.status()).toBe(200);
  const opportunityBody = await opportunityResponse.json();
  const opportunityData = (opportunityBody as { data: unknown }).data as {
    ownerId?: string;
    record?: { ownerId?: string };
  };
  const ownerId = opportunityData.record?.ownerId ?? opportunityData.ownerId;
  if (typeof ownerId !== 'string')
    throw new Error('The CRM API did not return an opportunity owner id.');
  const ownerResponse = await page
    .context()
    .request.get(apiPath(`/users/${encodeURIComponent(ownerId)}`));
  expect(ownerResponse.status()).toBe(200);
  const ownerBody = (await ownerResponse.json()) as {
    data: { name: string };
  };
  return {
    companyId,
    companyName,
    contactId,
    contactName,
    ...(expectedCloseDate ? { expectedCloseDate } : {}),
    id: responseId(opportunityBody),
    ownerName: ownerBody.data.name,
  };
}

async function capture(page: Page, name: string): Promise<void> {
  const directory = process.env.CRM_EVIDENCE_DIR;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await page.getByRole('dialog').screenshot({
    path: path.join(directory, `${name}.png`),
  });
}

test('previews opportunity data from list and Kanban, persists activity and keeps history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, adminCredentials);
  const title = `Strategic renewal ${randomUUID().slice(0, 8)}`;
  const expectedCloseDate = '2030-01-15';
  const opportunity = await createOpportunity(page, title, expectedCloseDate);

  await page.goto(appPath('/crm/opportunities'));
  // The disposable dev app may need more than the default 15 seconds to
  // transform this page's lazy CRM modules on its first browser navigation.
  await expect(page.getByTestId('opportunities-kanban')).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('tab', { name: 'List' }).click();
  // Typing before the first list render can lose the debounced value on rerender.
  await expect(
    page.getByRole('link', { name: title, exact: true }),
  ).toBeVisible();
  // A populated list pages, so narrow it to the deal this test created.
  const dealsSearch = page.getByRole('searchbox', {
    name: 'Search deals or companies',
  });
  await dealsSearch.fill(title);
  // Search is URL state written after the typing pause; wait for it so the
  // list's re-render does not close the row menu opened just below.
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === title);
  await expect(
    page.getByRole('button', { name: 'View', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Edit', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: `Actions for ${title}` }).click();
  await expect(page.getByRole('menuitem', { name: 'View' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Advance' })).toBeVisible();
  await page.keyboard.press('Escape');
  const companyLookupRequest = page.waitForRequest((request) =>
    request.url().endsWith('/crmCompanies/findOne'),
  );
  const contactLookupRequest = page.waitForRequest((request) =>
    request.url().endsWith('/crmContacts/findOne'),
  );
  await page.getByRole('link', { name: title, exact: true }).click();

  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: title })).toBeVisible();
  const [companyLookup, contactLookup] = await Promise.all([
    companyLookupRequest,
    contactLookupRequest,
  ]);
  expect(companyLookup.postDataJSON()).toEqual({
    filter: { id: opportunity.companyId },
  });
  expect(contactLookup.postDataJSON()).toEqual({
    filter: { id: opportunity.contactId },
  });
  const preview = page.getByTestId('opportunity-preview');
  await expect(
    preview.getByText(opportunity.companyName, { exact: true }).first(),
  ).toBeVisible();
  await expect(
    preview.getByText(opportunity.contactName, { exact: true }).first(),
  ).toBeVisible();
  await expect(
    preview.getByText('morgan@northwind.example', { exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByText('+1 425 555 0199', { exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByText('+1 206 555 0123', { exact: true }),
  ).toBeVisible();
  await expect(preview.getByText('$8,250', { exact: true })).toBeVisible();
  await expect(
    preview.getByText('Jan 15, 2030', { exact: true }),
  ).toBeVisible();
  await expect(
    preview.locator('aside').getByText(opportunity.ownerName, { exact: true }),
  ).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Details' })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Person' })).toBeVisible();
  await expect(
    preview.getByRole('heading', { name: 'Organization' }),
  ).toBeVisible();

  // Dark mode keeps the same content, and the activity field works by keyboard.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(preview.getByText('$8,250', { exact: true })).toBeVisible();
  await capture(page, 'opportunity-preview-desktop-dark-en');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveClass(/light/);
  const subjectField = page.getByRole('textbox', {
    name: 'Activity',
    exact: true,
  });
  await subjectField.focus();
  await expect(subjectField).toBeFocused();
  await page.keyboard.type('Keyboard note');
  await expect(subjectField).toHaveValue('Keyboard note');
  await page.keyboard.press('Tab');
  await expect(subjectField).not.toBeFocused();

  await page.getByTestId('opportunity-edit').click();
  const editForm = page.getByTestId('opportunity-edit-form');
  await expect(editForm).toBeVisible();
  await expect(editForm.getByLabel('Title')).toHaveValue(title);
  await editForm.getByLabel('Amount').fill('9100');
  await capture(page, 'opportunity-details-edit-en');
  await editForm.getByRole('button', { name: 'Save' }).click();
  await expect(
    page
      .getByTestId('opportunity-preview')
      .getByText('$9,100', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page
      .getByTestId('opportunity-preview')
      .getByText('$9,100', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('[data-testid=opportunity-history] li'),
  ).toHaveCount(1);
  const createdHistory = page
    .getByTestId('opportunity-history')
    .locator('li')
    .first();
  await expect(createdHistory).toContainText(opportunity.ownerName);
  await expect(createdHistory.locator('time')).toBeVisible();
  await expect(createdHistory.locator('time')).toHaveAttribute(
    'datetime',
    /\S+/,
  );

  const progression = page.getByTestId('opportunity-progress');
  await expect(progression).toHaveText('Advance to Qualified');
  await progression.click();
  await expect(page.getByTestId('opportunity-stage')).toHaveText('Qualified');
  await expect(
    page.locator('[data-testid=opportunity-history] li'),
  ).toHaveCount(2);
  await expect(
    page.locator('[data-testid=opportunity-history] li').nth(1),
  ).toContainText('Moved from New to Qualified.');
  const advancedHistory = page
    .getByTestId('opportunity-history')
    .locator('li')
    .nth(1);
  await expect(advancedHistory).toContainText(opportunity.ownerName);
  await expect(advancedHistory.locator('time')).toBeVisible();
  await expect(advancedHistory.locator('time')).toHaveAttribute(
    'datetime',
    /\S+/,
  );

  await page
    .getByRole('textbox', { name: 'Activity', exact: true })
    .fill('Review the revised proposal');
  await page.getByLabel('Activity type').click();
  await page.getByRole('option', { name: 'Call' }).click();
  await page
    .getByLabel('Description')
    .fill('Confirm the updated commercial terms with Morgan.');
  const scheduledFor = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  await page.getByRole('button', { name: 'Date' }).click();
  await page
    .locator(`[data-day="${scheduledFor.toLocaleDateString('en-US')}"]`)
    .click();
  await page.getByLabel('Time').fill('16:30');
  // The activity write carries its submission's operation key, so a retry of
  // the same input can be recognised instead of creating a second activity.
  const activityCreate = page.waitForRequest(
    (request) =>
      request
        .url()
        .endsWith(
          `/crmOpportunities/${encodeURIComponent(opportunity.id)}/activities`,
        ) && request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'Add activity' }).click();
  const activityCreateRequest = await activityCreate;
  const activityIdempotencyKey =
    activityCreateRequest.headers()['idempotency-key'];
  expect(activityIdempotencyKey).toMatch(/^\d{13}\.[0-9a-f-]{36}$/i);
  if (!activityIdempotencyKey) {
    throw new Error('The activity create request had no idempotency key.');
  }
  expect(activityCreateRequest.postDataJSON()).toMatchObject({
    subject: 'Review the revised proposal',
    activityType: 'call',
    description: 'Confirm the updated commercial terms with Morgan.',
  });
  const activityCreateResponse = await activityCreateRequest.response();
  expect(activityCreateResponse?.status()).toBe(200);
  if (!activityCreateResponse) {
    throw new Error('The activity create request had no response.');
  }
  const activityId = responseId(await activityCreateResponse.json());
  const activityRetry = await page
    .context()
    .request.post(activityCreateRequest.url(), {
      headers: {
        ...writeHeaders(),
        'Idempotency-Key': activityIdempotencyKey,
      },
      data: activityCreateRequest.postDataJSON(),
    });
  expect(activityRetry.status()).toBe(200);
  expect(responseId(await activityRetry.json())).toBe(activityId);
  const persistedActivitiesResponse = await page
    .context()
    .request.post(apiPath('/crmTasks/findMany'), {
      headers: {
        'Content-Type': 'application/json',
        origin: apiOrigin(),
      },
      data: { filter: { opportunityId: opportunity.id } },
    });
  expect(persistedActivitiesResponse.status()).toBe(200);
  const persistedActivitiesBody =
    (await persistedActivitiesResponse.json()) as {
      data: { id: string; subject: string }[];
    };
  expect(
    persistedActivitiesBody.data.filter(
      (activity) => activity.subject === 'Review the revised proposal',
    ),
  ).toHaveLength(1);
  const focus = page.getByRole('region', { name: 'Focus' });
  await expect(focus.getByText('Review the revised proposal')).toBeVisible();
  await expect(focus).toContainText('Call');
  await expect(focus.getByText(/^Scheduled for /)).toBeVisible();
  await expect(
    focus.getByText('Confirm the updated commercial terms with Morgan.'),
  ).toBeVisible();
  await expect(focus).toContainText(opportunity.ownerName);
  // An activity is not a stage change: the stage history keeps its two entries.
  await expect(
    page.getByTestId('opportunity-history').locator('li'),
  ).toHaveCount(2);

  // Edit the activity through the shared CRM task helpers: a call, then done.
  await focus.getByRole('button', { name: 'Edit' }).click();
  const activityEdit = page.getByTestId('opportunity-activity-edit-form');
  await expect(activityEdit).toBeVisible();
  await activityEdit.getByLabel('Activity type').click();
  await page.getByRole('option', { name: 'Meeting' }).click();
  await activityEdit.getByLabel('Status').click();
  await page.getByRole('option', { name: 'Done' }).click();
  const activityUpdate = page.waitForRequest(
    (request) =>
      request.url().endsWith('/crmTasks/updateOne') &&
      request.method() === 'POST',
  );
  await activityEdit.getByRole('button', { name: 'Save' }).click();
  expect((await activityUpdate).headers()['idempotency-key']).toMatch(
    /^\d{13}\.[0-9a-f-]{36}$/i,
  );
  const pastActivities = page.getByTestId('activity-history');
  await expect(
    pastActivities.getByText('Review the revised proposal'),
  ).toBeVisible();
  await expect(pastActivities).toContainText('Meeting');
  await expect(pastActivities).toContainText('Done');
  await expect(page.getByTestId('opportunity-activity-edit-form')).toHaveCount(
    0,
  );

  await page.reload();
  const reloadedDrawer = page.getByRole('dialog');
  await expect(
    reloadedDrawer.getByRole('heading', { name: title }),
  ).toBeVisible();
  await expect(
    reloadedDrawer
      .getByTestId('activity-history')
      .getByText('Review the revised proposal'),
  ).toBeVisible();
  await capture(page, 'opportunity-preview-desktop-with-close-date-en');

  await reloadedDrawer.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(new RegExp('/crm/opportunities/?(\\?[^#]*)?$'));
  await expect(page.getByRole('dialog')).toBeHidden();
  // Closing the drawer leaves the pointer over the header, where hover opens
  // the account menu and would cover the tab bar; move it into the page.
  await page.mouse.move(200, 400);
  // The list's view and search are URL state, so the reload and the drawer
  // return to the same narrowed list instead of the default board.
  await expect(page.getByRole('tab', { name: 'List' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dealsSearch).toHaveValue(title);
  await expect(
    page.getByRole('link', { name: title, exact: true }),
  ).toBeVisible();
  await page.mouse.move(200, 400);
  await expect(
    page.getByRole('button', { name: 'Open account menu' }),
  ).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('tab', { name: 'Kanban' }).click();
  const card = page.locator(`[data-opportunity-id="${opportunity.id}"]`);
  await expect(
    card.getByRole('button', { name: 'View', exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole('button', { name: 'Edit', exact: true }),
  ).toHaveCount(0);
  await card.getByRole('button', { name: title, exact: true }).click();
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: title }),
  ).toBeVisible();
  await expect(
    page
      .getByTestId('activity-history')
      .getByText('Review the revised proposal'),
  ).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.mouse.move(200, 400);
  await expect(page.getByRole('tab', { name: 'Kanban' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByRole('button', { name: title, exact: true }).click();
  await expect(page.getByTestId('opportunity-preview')).toBeVisible();
  const viewportHasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(viewportHasOverflow).toBe(false);
  await capture(page, 'opportunity-preview-phone-en');
  await page
    .getByTestId('activity-history')
    .getByText('Review the revised proposal')
    .scrollIntoViewIfNeeded();
  await capture(page, 'opportunity-preview-phone-activity-en');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.mouse.move(200, 400);
  await expect(page.getByRole('tab', { name: 'Kanban' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('hides and rejects progression without its permission and shows an empty close date', async ({
  browser,
  page,
}) => {
  await signIn(page, adminCredentials);
  const title = `Restricted renewal ${randomUUID().slice(0, 8)}`;
  const opportunity = await createOpportunity(page, title);
  const permissionSetKey = `crm-view-only-${randomUUID().slice(0, 8)}`;
  const permissionSetResponse = await page
    .context()
    .request.post(apiPath('/authorization/permissionSets'), {
      headers: {
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
        origin: apiOrigin(),
      },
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
        ],
      },
    });
  expect(permissionSetResponse.status()).toBe(201);
  const username = `crmdenied${randomUUID().slice(0, 8)}`;
  const userResponse = await page.context().request.post(apiPath('/users'), {
    headers: {
      'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      origin: apiOrigin(),
    },
    data: {
      name: username,
      username,
      email: `${username}@example.test`,
      password: 'CRM-Preview-123!',
      roleScopes: { app: ['member', permissionSetKey] },
    },
  });
  expect(userResponse.status()).toBe(201);

  const deniedContext = await newBrowserContext(browser);
  try {
    const deniedPage = await deniedContext.newPage();
    await signIn(deniedPage, {
      username,
      password: 'CRM-Preview-123!',
    });
    const deniedProgression = await deniedContext.request.post(
      apiPath(`/crmOpportunities/${encodeURIComponent(opportunity.id)}/fire`),
      {
        headers: writeHeaders(),
        data: { transition: 'qualify', expectVersion: 0 },
      },
    );
    expect(deniedProgression.status()).toBe(403);
    await deniedPage.goto(
      appPath(
        `/crm/opportunities/${encodeURIComponent(opportunity.id)}/drawer`,
      ),
    );
    await expect(
      deniedPage.getByRole('dialog').getByRole('heading', { name: title }),
    ).toBeVisible();
    await expect(deniedPage.getByTestId('opportunity-stage')).toHaveText('New');
    await expect(deniedPage.getByTestId('opportunity-progress')).toHaveCount(0);
    await expect(deniedPage.getByTestId('opportunity-edit')).toHaveCount(0);
    await expect(
      deniedPage.getByText(
        'Your role cannot view activities for this opportunity.',
      ),
    ).toBeVisible();
    await expect(
      deniedPage.getByText('Your role cannot view this client record.'),
    ).toHaveCount(2);
    const deniedUpdate = await deniedContext.request.post(
      apiPath('/crmOpportunities/updateOne'),
      {
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
          origin: apiOrigin(),
        },
        data: {
          filter: { id: opportunity.id },
          values: { title: 'Should not save' },
        },
      },
    );
    expect(deniedUpdate.status()).toBe(403);
    const closeDateField = deniedPage
      .getByTestId('opportunity-preview')
      .locator('dt')
      .filter({ hasText: 'Expected close date' })
      .locator('xpath=..');
    await expect(closeDateField.locator('dd')).toHaveText('—');
  } finally {
    await deniedContext.close();
  }
});

async function newBrowserContext(browser: Browser) {
  return browser.newContext({ locale: 'en-US' });
}

test('does not repeat user-name requests when the activity read fails', async ({
  page,
}) => {
  await signIn(page, adminCredentials);
  const opportunity = await createOpportunity(
    page,
    `Activity read failure ${randomUUID().slice(0, 8)}`,
  );
  let userScopeRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/users/scopes/candidates')) {
      userScopeRequests += 1;
    }
  });
  await page.route(apiPath('/crmTasks/findMany'), async (route) => {
    const body = route.request().postDataJSON() as {
      filter?: { opportunityId?: string };
    };
    if (body.filter?.opportunityId !== opportunity.id) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          status: 'FORBIDDEN',
          reason: 'ACCESS_DENIED',
          domain: 'authorization',
          message: 'Access denied.',
        },
      }),
    });
  });
  await page.goto(
    appPath(`/crm/opportunities/${encodeURIComponent(opportunity.id)}/drawer`),
  );
  await expect(
    page.getByText('Your role cannot view activities for this opportunity.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: 5000 });
  expect(userScopeRequests).toBe(1);
});

test('Escape closes the preview immediately and guards unsaved activity input', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, adminCredentials);
  const title = `Escape deal ${randomUUID().slice(0, 8)}`;
  const opportunity = await createOpportunity(page, title);
  const drawerPath = appPath(
    `/crm/opportunities/${encodeURIComponent(opportunity.id)}/drawer`,
  );

  await page.goto(drawerPath);
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: title }),
  ).toBeVisible();
  // Nothing typed: Escape closes at once, without a question.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  await page.goto(drawerPath);
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: title }),
  ).toBeVisible();
  const subject = page.getByRole('textbox', {
    name: 'Activity',
    exact: true,
  });
  await subject.fill('Unsaved call notes');
  await page.keyboard.press('Escape');
  const question = page.getByRole('alertdialog');
  await expect(question).toBeVisible();
  await expect(question).toContainText('Discard changes?');
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(subject).toHaveValue('Unsaved call notes');
  await page.keyboard.press('Escape');
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('uses outcome filters instead of Won/Lost columns and exposes deal activity/actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, adminCredentials);

  const wonTitle = `Won deal ${randomUUID().slice(0, 8)}`;
  const lostTitle = `Lost deal ${randomUUID().slice(0, 8)}`;
  const deleteTitle = `Delete deal ${randomUUID().slice(0, 8)}`;
  const taskTitle = `Follow up ${randomUUID().slice(0, 8)}`;

  const wonDeal = await createOpportunity(page, wonTitle);
  const lostDeal = await createOpportunity(page, lostTitle);
  const deleteDeal = await createOpportunity(page, deleteTitle);
  const taskDeal = await createOpportunity(page, taskTitle);

  // Drive the real lifecycle to Negotiation; the UI then performs the Win transition.
  for (const transition of ['qualify', 'propose', 'negotiate']) {
    const viewResponse = await page
      .context()
      .request.get(apiPath(`/crmOpportunities/${wonDeal.id}/view`));
    expect(viewResponse.status()).toBe(200);
    const viewBody = (await viewResponse.json()) as {
      data?: { version?: unknown; record?: { version?: unknown } };
    };
    const currentVersion =
      viewBody.data?.record?.version ?? viewBody.data?.version;
    if (typeof currentVersion !== 'number') {
      throw new Error(
        'The opportunity lifecycle view did not return its current version.',
      );
    }
    const response = await page
      .context()
      .request.post(apiPath(`/crmOpportunities/${wonDeal.id}/fire`), {
        headers: writeHeaders(),
        data: { transition, expectVersion: currentVersion },
      });
    expect(response.status()).toBe(200);
  }

  const activityResponse = await page
    .context()
    .request.post(apiPath(`/crmOpportunities/${taskDeal.id}/activities`), {
      headers: writeHeaders(),
      data: {
        subject: 'Send pricing follow-up',
        dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      },
    });
  expect(activityResponse.status()).toBe(200);

  await page.goto(appPath('/crm/opportunities'));
  const board = page.getByTestId('opportunities-kanban');
  await expect(board).toBeVisible();
  for (const stage of ['New', 'Qualified', 'Proposal', 'Negotiation']) {
    await expect(page.getByRole('region', { name: stage })).toBeVisible();
  }
  await expect(page.getByRole('region', { name: 'Won' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Lost' })).toHaveCount(0);

  const taskCard = page.locator(`[data-opportunity-id="${taskDeal.id}"]`);
  // The card exposes the activity through its health indicator; the subject
  // and the due state live in the indicator's popover.
  const taskIndicator = taskCard.getByRole('button', {
    name: /Next activity scheduled/,
  });
  await expect(taskIndicator).toHaveAttribute(
    'data-activity-health',
    'scheduled',
  );
  await taskIndicator.click();
  const activityPopover = page.locator('[data-slot="popover-content"]');
  await expect(
    activityPopover.getByText('Next activity scheduled', { exact: true }),
  ).toBeVisible();
  await expect(
    activityPopover.getByText('Send pricing follow-up', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  const wonCard = page.locator(`[data-opportunity-id="${wonDeal.id}"]`);
  await wonCard
    .getByRole('button', { name: `Actions for ${wonTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Mark as won' }).click();
  await expect(wonCard).toHaveCount(0);
  await page.getByRole('button', { name: /Won/ }).click();
  await expect(
    page.getByRole('link', { name: wonTitle, exact: true }),
  ).toBeVisible();

  // The outcome filter button reads "Open <count>"; "Open Agent" and
  // "Open account menu" are different buttons in the shell. Choosing an
  // outcome filter switches to the list view, so the cards need Kanban again.
  await page.getByRole('button', { name: /^Open \d+$/ }).click();
  await page.getByRole('tab', { name: 'Kanban' }).click();
  const lostCard = page.locator(`[data-opportunity-id="${lostDeal.id}"]`);
  await lostCard
    .getByRole('button', { name: `Actions for ${lostTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Lose' }).click();
  await expect(lostCard).toHaveCount(0);
  await page.getByRole('button', { name: /Lost/ }).click();
  await expect(
    page.getByRole('link', { name: lostTitle, exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: /^Open \d+$/ }).click();
  await page.getByRole('tab', { name: 'Kanban' }).click();
  const deleteCard = page.locator(`[data-opportunity-id="${deleteDeal.id}"]`);
  await deleteCard
    .getByRole('button', { name: `Actions for ${deleteTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Delete opportunity' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByText(deleteTitle)).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete opportunity' }).click();
  await expect(deleteCard).toHaveCount(0);
});
