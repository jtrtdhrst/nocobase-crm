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

/** Leaves any field the page may have focused, so the digit reaches the shell like a plain key press. */
async function pressShortcut(page: Page, key: string): Promise<void> {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await page.keyboard.press(key);
}

test('digits open the CRM sections and 9 opens the More menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const navigation = page.getByRole('navigation', {
    name: 'Application navigation',
  });
  for (const digit of [1, 3, 4, 5, 6, 7, 8]) {
    await expect(
      navigation.locator(`[aria-keyshortcuts="${digit}"]`),
    ).toHaveCount(1);
  }
  // Inbox is a view of Leads now, so the old Inbox page has no menu entry to badge;
  // 2 still opens it below.
  await expect(navigation.locator('[aria-keyshortcuts="2"]')).toHaveCount(0);
  const more = navigation.getByRole('button', { name: 'More' });
  await expect(more).toHaveAttribute('aria-keyshortcuts', '9');

  for (const [digit, path] of [
    // Inbox opens the leads workspace on its review queue.
    ['2', '/crm/leads\\?queue=inbox'],
    ['3', '/crm/leads'],
    ['4', '/crm/companies'],
    ['5', '/crm/contacts'],
    ['6', '/crm/matters'],
    ['7', '/crm/opportunities'],
    ['8', '/crm/tasks'],
  ] as const) {
    await pressShortcut(page, digit);
    await expect(page).toHaveURL(new RegExp(`${path}(?:[?#]|$)`));
  }

  await pressShortcut(page, '9');
  const menu = page.getByRole('menu');
  for (const name of ['Legal deadlines', 'Mail', 'Knowledge']) {
    await expect(menu.getByRole('menuitem', { name })).toBeVisible();
  }
  // 9 toggles: the menu itself owns the key while it is open.
  await page.keyboard.press('9');
  await expect(menu).toBeHidden();
  await pressShortcut(page, '9');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();
  // Keyboard only: 9, arrow to an entry, Enter follows the client route.
  await pressShortcut(page, '9');
  await expect(menu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/crm\/legal-deadlines(?:[?#]|$)/);
});

test('digits typed into a search field are not captured', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  // The shortcuts attach once the permission check has produced the authorized menu.
  await expect(
    page
      .getByRole('navigation', { name: 'Application navigation' })
      .locator('[aria-keyshortcuts="3"]'),
  ).toBeVisible();
  await pressShortcut(page, '3');
  await expect(page).toHaveURL(/\/crm\/leads/);
  const search = page.getByRole('searchbox').first();
  await search.click();
  await search.pressSequentially('45');
  await expect(search).toHaveValue('45');
  // The text stays in the field: no shortcut opened Companies or Contacts.
  await expect(page).toHaveURL(/\/crm\/leads/);
});

test('shortcuts are inactive in System settings and work again in the CRM', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto(new URL('settings', appRoot).toString());
  // The settings menu replaces the CRM menu; wait until it is drawn.
  await expect(
    page
      .getByRole('navigation', { name: 'Settings navigation' })
      .getByRole('link', { name: 'Users' }),
  ).toBeVisible();
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press('4');
  await expect(page).toHaveURL(/\/settings/);

  await page.goto(appRoot);
  await expect(
    page
      .getByRole('navigation', { name: 'Application navigation' })
      .locator('[aria-keyshortcuts="4"]'),
  ).toBeVisible();
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press('4');
  await expect(page).toHaveURL(/\/crm\/companies/);
});
