/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running Legal AI First application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const username = process.env.APP_USERNAME ?? 'nocobase';
const password = process.env.APP_PASSWORD ?? 'admin123';

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await expect(page.getByText('Legal AI First · legal work platform')).toBeVisible();
  await page.getByLabel('Username or email').fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

test('signs in through the Legal AI First brand panel and opens the CRM dashboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);

  await expect(
    page.getByRole('heading', { level: 1, name: 'CRM overview' }),
  ).toBeVisible();
  await expect(page.getByText('Opportunity pipeline')).toBeVisible();
  await expect(page.getByText('Follow-up tasks')).toBeVisible();
  await expect(page.getByText('Upcoming opportunities')).toBeVisible();

  for (const label of [
    'Open opportunities',
    'Leads to review',
    'Open tasks',
    'Companies',
  ]) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole('heading', { level: 1, name: 'CRM overview' }),
  ).toBeVisible();
  const documentWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(documentWidth).toBeLessThanOrEqual(390);
});
