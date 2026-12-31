/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const adminCredentials =
  process.env.E2E_USERNAME && process.env.E2E_PASSWORD
    ? {
        username: process.env.E2E_USERNAME,
        password: process.env.E2E_PASSWORD,
      }
    : {
        username: process.env.APP_USERNAME ?? 'nocobase',
        password: process.env.APP_PASSWORD ?? 'admin123',
      };
const evidenceDirectory = process.env.CRM_UI_EVIDENCE;

/** Keeps a screenshot of the state a check just accepted, when an evidence directory is configured. */
async function capture(page: Page, name: string): Promise<void> {
  if (!evidenceDirectory) return;
  await page.screenshot({
    path: path.join(evidenceDirectory, `${name}.png`),
    fullPage: true,
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminCredentials.username);
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(adminCredentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
  await selectEnglishLocale(page);
}

async function selectEnglishLocale(page: Page): Promise<void> {
  await page.goto(new URL('me/preferences', appRoot).toString());
  const choices = page
    .getByRole('group', { name: /Language|Język|语言/ })
    .getByRole('radio');
  await expect(choices).toHaveCount(3);
  const english = choices.nth(0);
  if (!(await english.isChecked())) await english.click();
  await expect(english).toBeEnabled();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Preferences' }),
  ).toBeVisible();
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
  await capture(page, 'appearance-1440-light');

  const mode = page.getByRole('group', { name: 'Color mode' });
  const preset = page.getByRole('group', { name: 'Theme' });

  await mode.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(mode.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await capture(page, 'appearance-1440-dark');

  await preset.getByRole('radio', { name: 'Spacious' }).click();
  await expect(preview).toHaveAttribute('data-theme', 'default');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');

  // The same choices stay usable on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, 'appearance-390-dark');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);

  // Keyboard: arrows move between the colour modes like a native radio group.
  await page.emulateMedia({ colorScheme: 'light' });
  await mode.getByRole('radio', { name: 'Dark' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(mode.getByRole('radio', { name: 'System' })).toBeChecked();
  await expect(page.locator('html')).toHaveClass(/light/);
  await capture(page, 'appearance-390-light');

  // System follows both operating-system modes without leaving this page.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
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
  await capture(page, 'settings-1440');

  // The business menu is replaced, not repeated under the settings menu.
  await expect(navigation.getByRole('link', { name: 'Leads' })).toHaveCount(0);

  await navigation.getByRole('link', { name: 'Workflow management' }).click();
  await expect(page).toHaveURL(/\/settings\/workflows\/definitions$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Workflow management' }),
  ).toBeVisible();
  // One tab bar: the module's own, not a second one from the page.
  await expect(page.getByRole('tab', { name: 'Definitions' })).toBeVisible();
  await page.getByRole('tab', { name: 'Executions' }).click();
  await expect(page).toHaveURL(/\/settings\/workflows\/executions$/);
  await capture(page, 'settings-workflows-1440');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByRole('navigation', { name: 'Settings navigation' }),
  ).toBeVisible();
  await capture(page, 'settings-390-menu');
  await sheet.getByRole('link', { name: 'Database' }).click();
  await expect(page).toHaveURL(/\/settings\/database-explorer$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Database', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await capture(page, 'settings-database-390');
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
  await capture(page, 'leads-390-mail-intake');
});

test('settings and Mail lead intake use each shipped application locale', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('me/preferences', appRoot).toString());

  const languageGroup = (name: RegExp) =>
    page.getByRole('group', { name }).getByRole('radio');
  await expect(languageGroup(/Language|Język|语言/)).toHaveCount(3);

  // client/locales/index.ts registers these in English, Polish, Chinese order.
  await languageGroup(/Language|Język|语言/)
    .nth(1)
    .click();
  await expect(languageGroup(/Language|Język|语言/).nth(1)).toBeChecked();
  await expect(languageGroup(/Language|Język|语言/).nth(1)).toBeEnabled();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Preferencje' }),
  ).toBeVisible();
  await page.goto(
    new URL('settings/workflows/definitions', appRoot).toString(),
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'Zarządzanie procesami' }),
  ).toBeVisible();
  await capture(page, 'settings-workflows-1440-pl');
  await page.goto(new URL('crm/leads', appRoot).toString());
  await expect(
    page.getByRole('region', { name: 'Przychodzące e-maile jako leady' }),
  ).toBeVisible();
  await capture(page, 'leads-1440-mail-intake-pl');

  await page.goto(new URL('me/preferences', appRoot).toString());
  await languageGroup(/Language|Język|语言/)
    .nth(2)
    .click();
  await expect(languageGroup(/Language|Język|语言/).nth(2)).toBeChecked();
  await expect(languageGroup(/Language|Język|语言/).nth(2)).toBeEnabled();
  await expect(
    page.getByRole('heading', { level: 1, name: '偏好设置' }),
  ).toBeVisible();
  await page.goto(
    new URL('settings/workflows/definitions', appRoot).toString(),
  );
  await expect(
    page.getByRole('heading', { level: 1, name: '流程管理' }),
  ).toBeVisible();
  await capture(page, 'settings-workflows-1440-zh');
  await page.goto(new URL('crm/leads', appRoot).toString());
  await expect(
    page.getByRole('region', { name: '新进邮件线索' }),
  ).toBeVisible();
  await capture(page, 'leads-1440-mail-intake-zh');
  await selectEnglishLocale(page);
});

test.describe('Appearance with touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('mode and preset choices respond to touch on a phone', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto(new URL('me/preferences', appRoot).toString());

    const mode = page.getByRole('group', { name: 'Color mode' });
    const preset = page.getByRole('group', { name: 'Theme' });
    await mode.getByRole('radio', { name: 'Dark' }).tap();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await preset.getByRole('radio', { name: 'Spacious' }).tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'default');
    await capture(page, 'appearance-390-dark-touch');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  });
});
