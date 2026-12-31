/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');
// The create flow walks through the pipeline first on a loaded machine.
test.describe.configure({ timeout: 300_000 });

const appRoot = `${applicationUrl?.replace(/\/$/, '')}/`;
const applicationOrigin = new URL(appRoot).origin;
const credentials =
  process.env.E2E_USERNAME && process.env.E2E_PASSWORD
    ? {
        username: process.env.E2E_USERNAME,
        password: process.env.E2E_PASSWORD,
      }
    : {
        username: process.env.APP_USERNAME ?? 'nocobase',
        password: process.env.APP_PASSWORD ?? 'admin123',
      };

/** Evidence screenshots, written only when the caller asks for them. */
const evidenceDirectory = process.env.CRM_TASKS_EVIDENCE;

async function capture(page: Page, name: string): Promise<void> {
  if (!evidenceDirectory) return;
  mkdirSync(evidenceDirectory, { recursive: true });
  await page.screenshot({
    path: path.join(evidenceDirectory, `${name}.png`),
    fullPage: true,
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(credentials.username);
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function postApi(
  page: Page,
  apiPath: string,
  data: unknown,
): Promise<unknown> {
  const response = await page.request.post(
    new URL(`api/${apiPath}`, appRoot).toString(),
    {
      data,
      headers: {
        origin: applicationOrigin,
        'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
      },
    },
  );
  expect(response.ok()).toBe(true);
  return (await response.json()) as unknown;
}

function recordId(body: unknown): string {
  const data = (body as { data?: unknown }).data as
    { id?: string; record?: { id?: string } } | undefined;
  const id = data?.record?.id ?? data?.id;
  if (!id) throw new Error('The CRM API did not return a record id.');
  return id;
}

/** A won opportunity and its delivery project, so a task can belong to the project. */
async function createWonProject(
  page: Page,
  suffix: number,
): Promise<{ opportunityTitle: string; projectId: string }> {
  const opportunityTitle = `Task project ${suffix}`;
  const company = await postApi(page, 'crmCompanies/create', {
    name: `Task company ${suffix}`,
  });
  const companyId = recordId(company);
  const opportunity = await postApi(page, 'crmOpportunities/create', {
    title: opportunityTitle,
    companyId,
  });
  const opportunityId = recordId(opportunity);
  for (const transition of ['qualify', 'propose', 'negotiate', 'win']) {
    await postApi(page, `crmOpportunities/${opportunityId}/fire`, {
      transition,
    });
  }
  const project = await postApi(
    page,
    `crmOpportunities/${opportunityId}/create-project`,
    {},
  );
  const projectId = (project as { data?: { projectId?: string } }).data
    ?.projectId;
  if (!projectId) throw new Error('The project was not created.');
  return { opportunityTitle, projectId };
}

test('manages sales tasks from the list and the kanban without time tracking', async ({
  page,
  browser,
}) => {
  const suffix = Date.now();
  const subject = `CRM activity ${suffix}`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const { opportunityTitle } = await createWonProject(page, suffix);
  await page.goto(new URL('crm/tasks', appRoot).toString());

  // The list carries both filters and never exposes measured time.
  await expect(
    page.getByRole('combobox', { name: 'Filter by status' }),
  ).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'Filter by activity type' }),
  ).toBeVisible();
  await expect(page.getByText('Tracked time')).toHaveCount(0);
  await capture(page, 'tasks-list-1440-light');

  // Create a task with the shared date picker and a delivery project.
  await page.getByRole('button', { name: 'New task' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New task' });
  await createDialog.getByLabel('Subject').fill(subject);
  await createDialog.getByLabel('Activity type').click();
  await page.getByRole('option', { name: 'Call' }).click();
  await expect(createDialog.locator('input[type="date"]')).toHaveCount(0);
  // The label of the field is the trigger's accessible name.
  await createDialog.getByRole('button', { name: 'Due date' }).click();
  const pickedDay = await page.evaluate(() => {
    const now = new Date();
    const picked = new Date(now.getFullYear(), now.getMonth(), 15);
    return {
      dataDay: picked.toLocaleDateString('en-US'),
      label: new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(
        picked,
      ),
    };
  });
  await page.locator(`[data-day="${pickedDay.dataDay}"]`).click();
  await createDialog.getByLabel('Project').click();
  await page.getByRole('option', { name: opportunityTitle }).click();
  await capture(page, 'tasks-create-1440-light');
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();

  const taskRow = page.getByRole('row').filter({ hasText: subject });
  await expect(taskRow).toBeVisible();
  await expect(taskRow).toContainText('Call');
  await expect(taskRow).toContainText(opportunityTitle);
  await expect(taskRow.getByText(pickedDay.label)).toBeVisible();
  await expect(page.getByText('Tracked time')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Add time/ })).toHaveCount(0);

  // Both filters narrow the list and can be cleared again.
  const statusFilter = page.getByRole('combobox', { name: 'Filter by status' });
  await statusFilter.click();
  await page.getByRole('option', { name: 'Done', exact: true }).click();
  await expect(page.getByText(subject)).toHaveCount(0);
  await statusFilter.click();
  await page.getByRole('option', { name: 'All statuses' }).click();
  await expect(page.getByText(subject)).toBeVisible();

  const activityFilter = page.getByRole('combobox', {
    name: 'Filter by activity type',
  });
  await activityFilter.click();
  await page.getByRole('option', { name: 'Meeting' }).click();
  await expect(page.getByText(subject)).toHaveCount(0);
  await activityFilter.click();
  await page.getByRole('option', { name: 'Call' }).click();
  await expect(page.getByText(subject)).toBeVisible();

  // The row opens the detail dialog, which shows the project and no time.
  await page
    .getByRole('row')
    .filter({ hasText: subject })
    .getByRole('button', { name: subject, exact: true })
    .click();
  const detail = page.getByRole('dialog').filter({ hasText: subject });
  await expect(detail.getByText(opportunityTitle)).toBeVisible();
  await expect(detail.getByText('Tracked time')).toHaveCount(0);
  await detail.getByRole('button', { name: 'Cancel' }).click();

  // Edit through the row menu keeps the shared primitives.
  await taskRow.getByRole('button', { name: `Actions for ${subject}` }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit task' });
  await expect(editDialog.locator('input[type="date"]')).toHaveCount(0);
  await editDialog.getByLabel('Activity type', { exact: true }).click();
  await page.getByRole('option', { name: 'Meeting' }).click();
  await editDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editDialog).toHaveCount(0);
  // The activity filter still holds "Call", so the edited task is hidden until it is cleared.
  await activityFilter.click();
  await page.getByRole('option', { name: 'All activity types' }).click();
  await expect(taskRow).toContainText('Meeting');

  // The create form stays usable at phone width.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'New task' }).click();
  const phoneCreateDialog = page.getByRole('dialog', { name: 'New task' });
  await expect(phoneCreateDialog.getByLabel('Subject')).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await capture(page, 'tasks-create-390-light');
  await phoneCreateDialog.getByRole('button', { name: 'Cancel' }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Kanban moves a task by keyboard, without drag and drop.
  await page.getByRole('tab', { name: 'Kanban' }).click();
  await expect(page).toHaveURL(/view=kanban/);
  const taskCard = page.locator('[data-task-id]').filter({ hasText: subject });
  await expect(taskCard).toBeVisible();
  await expect(taskCard).toContainText('Meeting');
  await expect(page.getByRole('button', { name: /Add time/ })).toHaveCount(0);
  await expect(page.getByText('Tracked time')).toHaveCount(0);
  await capture(page, 'tasks-kanban-1440-light');
  const cardStatus = page.getByRole('combobox', {
    name: `Status: ${subject}`,
  });
  await cardStatus.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(
    page
      .getByRole('region', { name: 'In progress' })
      .locator('[data-task-id]')
      .filter({ hasText: subject }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: 'In progress' })
      .locator('[data-task-id]')
      .filter({ hasText: subject }),
  ).toBeVisible();

  // The phone keeps the board readable and never scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(taskCard).toBeVisible();
  const sideways = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  expect(await sideways()).toBeLessThanOrEqual(0);
  await capture(page, 'tasks-kanban-390-light');
  await page.getByRole('tab', { name: 'List' }).click();
  await expect(
    page.locator('[data-slot="data-table-card"]').first(),
  ).toBeVisible();
  expect(await sideways()).toBeLessThanOrEqual(0);
  await capture(page, 'tasks-list-390-light');

  // Both themes render the same content.
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await expect(
    page.locator('[data-slot="data-table-card"]').first(),
  ).toBeVisible();
  await capture(page, 'tasks-list-390-dark');
  await page.getByRole('tab', { name: 'Kanban' }).click();
  await expect(taskCard).toBeVisible();
  const taskTitle = taskCard.getByRole('button', {
    name: subject,
    exact: true,
  });
  const expectedTitleColor = await page
    .getByRole('heading', { name: 'Tasks', exact: true })
    .evaluate((heading) => getComputedStyle(heading).color);
  await expect(taskTitle).toHaveCSS('color', expectedTitleColor);
  await capture(page, 'tasks-kanban-390-dark');

  // A real touch-enabled context moves the same saved task without dragging.
  const touchContext = await browser.newContext({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const touchPage = await touchContext.newPage();
    await signIn(touchPage);
    await touchPage.goto(new URL('crm/tasks?view=kanban', appRoot).toString());
    const touchCard = touchPage
      .locator('[data-task-id]')
      .filter({ hasText: subject });
    await expect(touchCard).toBeVisible();
    const touchStatus = touchPage.getByRole('combobox', {
      name: `Status: ${subject}`,
    });
    await touchStatus.tap();
    await touchPage.getByRole('option', { name: 'Done', exact: true }).tap();
    await expect(
      touchPage
        .getByRole('region', { name: 'Done' })
        .locator('[data-task-id]')
        .filter({ hasText: subject }),
    ).toBeVisible();
    await touchPage.reload();
    await expect(
      touchPage
        .getByRole('region', { name: 'Done' })
        .locator('[data-task-id]')
        .filter({ hasText: subject }),
    ).toBeVisible();
    const touchTitleColors = await touchPage.evaluate((expectedSubject) => {
      document.documentElement.classList.add('dark');
      const title = Array.from(
        document.querySelectorAll<HTMLButtonElement>('button'),
      ).find((button) => button.textContent?.trim() === expectedSubject);
      const heading = document.querySelector('h1');
      if (!title || !heading) {
        throw new Error('The task title or page heading was not rendered.');
      }
      return {
        title: getComputedStyle(title).color,
        heading: getComputedStyle(heading).color,
      };
    }, subject);
    expect(touchTitleColors.title).toBe(touchTitleColors.heading);
    await touchPage.waitForFunction(() => {
      const status = document.querySelector('[data-testid^="task-status-"]');
      return (
        status !== null &&
        status
          .getAnimations()
          .every((animation) => animation.playState === 'finished')
      );
    });
    await capture(touchPage, 'tasks-kanban-390-dark-touch');
  } finally {
    await touchContext.close();
  }
});
