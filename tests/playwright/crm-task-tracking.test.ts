/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = `${applicationUrl?.replace(/\/$/, '')}/`;
const username = process.env.APP_USERNAME ?? 'nocobase';
const password = process.env.APP_PASSWORD ?? 'admin123';

test('moves a task and persists manual and timer entries with its total', async ({
  page,
}) => {
  const taskSubject = `Time tracking ${Date.now()}`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0);

  await page.goto(new URL('crm/tasks', appRoot).toString());
  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Subject').fill(taskSubject);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText(taskSubject)).toBeVisible();
  await page.getByRole('tab', { name: 'Kanban' }).click();

  const taskCard = page.locator('[data-task-id]').filter({
    hasText: taskSubject,
  });
  await expect(taskCard).toHaveAttribute('data-status', 'open');
  await taskCard.dragTo(page.getByRole('region', { name: 'In progress' }));
  await expect(taskCard).toHaveAttribute('data-status', 'in_progress');

  await page.getByRole('button', { name: `Add time: ${taskSubject}` }).click();
  await page.getByLabel('Duration').fill('3h 20m');
  await page.getByLabel('Start', { exact: true }).fill('09:00');
  await page.getByLabel('End', { exact: true }).fill('12:20');
  const dateField = page.getByLabel('Date', { exact: true });
  const originalDate = (await dateField.textContent())?.trim();
  await dateField.click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(dateField).not.toHaveText(originalDate ?? '');
  await expect(page.getByLabel('Start', { exact: true })).toHaveValue('09:00');
  await expect(page.getByLabel('End', { exact: true })).toHaveValue('12:20');
  await page.getByLabel('Notes').fill('Planning follow-up');
  await page.getByLabel('Tags').fill('planning, customer');
  await page.getByRole('button', { name: 'Cancel' }).click();
  const discardPrompt = page.getByRole('alertdialog', {
    name: 'Discard changes?',
  });
  await expect(discardPrompt).toBeVisible();
  await discardPrompt.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Notes')).toHaveValue('Planning follow-up');
  await page.getByRole('button', { name: 'Save time' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(taskCard).toContainText('3h 20m');

  await page.getByRole('button', { name: `Add time: ${taskSubject}` }).click();
  await expect(page.getByText('Planning follow-up')).toBeVisible();
  await expect(page.getByText('planning, customer')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: `Add time: ${taskSubject}` }).click();
  await page.getByRole('button', { name: 'Start timer' }).click();
  await expect(page.getByText(/\d+s elapsed/)).toBeVisible();
  await page.getByRole('button', { name: 'Stop timer' }).click();
  await page.getByRole('button', { name: 'Save time' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(taskCard).toContainText('3h 20m');

  const evidenceDirectory = process.env.TASK_TRACKING_EVIDENCE;
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-task-kanban-time-total.png'),
      fullPage: true,
    });
  }

  await page.reload();
  await page.getByRole('tab', { name: 'Kanban' }).click();
  const reloadedCard = page.locator('[data-task-id]').filter({
    hasText: taskSubject,
  });
  await expect(reloadedCard).toHaveAttribute('data-status', 'in_progress');
  await expect(reloadedCard).toContainText('3h 20m');
  await page.getByRole('button', { name: `Add time: ${taskSubject}` }).click();
  await expect(page.getByText('Planning follow-up')).toBeVisible();

  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-task-time-entry-history.png'),
      fullPage: true,
    });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('Planning follow-up')).toBeVisible();
  const documentWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(documentWidth).toBeLessThanOrEqual(390);
  if (evidenceDirectory) {
    await page.screenshot({
      path: path.join(evidenceDirectory, 'crm-task-time-entry-phone.png'),
      fullPage: true,
    });
  }
});
