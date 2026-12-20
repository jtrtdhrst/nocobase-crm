/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

test('appearance switches colour mode and preset, and is restored before the app paints', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('me/preferences', appRoot).toString());

  await expect(
    page.getByRole('heading', { level: 1, name: 'Preferences' }),
  ).toBeVisible();
  const preview = page.locator('.theme-preview');
  await expect(preview).toHaveAttribute('data-theme', 'compact');

  const mode = page.getByRole('group', { name: 'Color mode' });
  const preset = page.getByRole('group', { name: 'Theme' });

  await mode.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(mode.getByRole('radio', { name: 'Dark' })).toBeChecked();

  await preset.getByRole('radio', { name: 'Spacious' }).click();
  await expect(preview).toHaveAttribute('data-theme', 'default');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');

  // Keyboard: arrows move between the colour modes like a native radio group.
  await page.emulateMedia({ colorScheme: 'light' });
  await mode.getByRole('radio', { name: 'Dark' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(mode.getByRole('radio', { name: 'System' })).toBeChecked();
  await expect(page.locator('html')).toHaveClass(/light/);

  // Reload keeps both choices.
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/light/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');

  // With the application's scripts blocked, the document's inline script alone still restores the saved appearance:
  // that is what the browser paints first.
  await page.route('**/*', (route) =>
    route.request().resourceType() === 'script'
      ? route.abort()
      : route.continue(),
  );
  await page.goto(new URL('me/preferences', appRoot).toString(), {
    waitUntil: 'domcontentloaded',
  });
  expect(
    await page.evaluate(() => ({
      classes: document.documentElement.className,
      theme: document.documentElement.dataset.theme,
      colorScheme: document.documentElement.style.colorScheme,
    })),
  ).toEqual({ classes: 'light', theme: 'default', colorScheme: 'light' });
  await page.unroute('**/*');
});

test('System settings keeps one menu on desktop and on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('settings', appRoot).toString());

  const navigation = page.getByRole('navigation', {
    name: 'Settings navigation',
  });
  await expect(navigation).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Application navigation' }),
  ).toHaveCount(0);
  for (const entry of [
    'Users',
    'Roles & permissions',
    'Workflow management',
    'Database',
  ])
    await expect(navigation.getByRole('link', { name: entry })).toBeVisible();

  // The business menu is replaced, not repeated under the settings menu.
  await expect(navigation.getByRole('link', { name: 'Leads' })).toHaveCount(0);

  await navigation.getByRole('link', { name: 'Workflow management' }).click();
  await expect(page).toHaveURL(/\/settings\/workflows\/definitions$/);
  await expect(
    page.getByRole('heading', { name: 'Workflow management' }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Executions' }).click();
  await expect(page).toHaveURL(/\/settings\/workflows\/executions$/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByRole('navigation', { name: 'Settings navigation' }),
  ).toBeVisible();
  await sheet.getByRole('link', { name: 'Database' }).click();
  await expect(page).toHaveURL(/\/settings\/database-explorer$/);
  await expect(
    page.getByRole('heading', { name: 'Database', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the Mail lead intake is readable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto(new URL('crm/leads', appRoot).toString());
  const intake = page.getByRole('region', { name: 'Incoming email leads' });
  await expect(intake).toBeVisible();
  await expect(
    intake.getByRole('heading', { name: 'Incoming email' }),
  ).toBeVisible();
  await expect(intake.getByText('No Mail account connected.')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
});
