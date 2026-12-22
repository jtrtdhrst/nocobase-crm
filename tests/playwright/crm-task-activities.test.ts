/// <reference lib="dom" />
import { expect, test } from '@playwright/test';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = `${applicationUrl?.replace(/\/$/, '')}/`;
const username = process.env.APP_USERNAME ?? 'nocobase';
const password = process.env.APP_PASSWORD ?? 'admin123';

test('uses the Opportunities hover menu and categorized sales activities without time tracking', async ({
  page,
}) => {
  const taskSubject = `CRM activity ${Date.now()}`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));

  await page.goto(new URL('crm/opportunities', appRoot).toString());
  const appNavigation = page.getByRole('navigation', {
    name: 'Application navigation',
  });
  const opportunitiesLink = appNavigation.getByRole('link', {
    name: 'Opportunities',
  });
  await opportunitiesLink.hover();
  let viewMenu = page.getByRole('dialog', { name: 'Opportunities' });
  await expect(viewMenu).toBeVisible();
  await viewMenu.getByRole('link', { name: 'List' }).click();
  await expect(page).toHaveURL(/\/crm\/opportunities\?view=list$/);

  await opportunitiesLink.hover();
  viewMenu = page.getByRole('dialog', { name: 'Opportunities' });
  await expect(viewMenu).toBeVisible();
  await viewMenu.getByRole('link', { name: 'Kanban' }).click();
  await expect(page).toHaveURL(/\/crm\/opportunities\?view=kanban$/);
  await expect(
    page.locator('[data-testid="opportunities-kanban"]'),
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/crm\/opportunities\?view=kanban$/);
  await expect(
    page.locator('[data-testid="opportunities-kanban"]'),
  ).toBeVisible();

  await page.goto(new URL('crm/tasks', appRoot).toString());
  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Subject').fill(taskSubject);
  await page.getByLabel('Activity type', { exact: true }).click();
  await page.getByRole('option', { name: 'Call' }).click();
  await page.getByRole('button', { name: 'Create', exact: true }).click();

  const taskRow = page.getByRole('row').filter({ hasText: taskSubject });
  await expect(taskRow).toBeVisible();
  await expect(taskRow).toContainText('Call');
  await expect(page.getByText('Tracked time')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Add time/ })).toHaveCount(0);

  await taskRow
    .getByRole('button', { name: `Actions for ${taskSubject}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Activity type', { exact: true }).click();
  await page.getByRole('option', { name: 'Meeting' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(taskRow).toContainText('Meeting');

  const activityFilter = page.getByLabel('Filter by activity type');
  await activityFilter.click();
  await page.getByRole('option', { name: 'Call' }).click();
  await expect(page.getByText(taskSubject)).toHaveCount(0);
  await activityFilter.click();
  await page.getByRole('option', { name: 'Meeting' }).click();
  await expect(page.getByText(taskSubject)).toBeVisible();

  await page.getByRole('tab', { name: 'Kanban' }).click();
  const taskCard = page
    .locator('[data-task-id]')
    .filter({ hasText: taskSubject });
  await expect(taskCard).toBeVisible();
  await expect(taskCard).toContainText('Meeting');
  await expect(page.getByRole('button', { name: /Add time/ })).toHaveCount(0);
  await expect(page.getByText('Tracked time')).toHaveCount(0);
});
