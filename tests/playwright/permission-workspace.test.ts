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
  await page.goto(new URL('me/preferences', appRoot).toString());
  const languages = page
    .getByRole('group', { name: /Language|Język|语言/ })
    .getByRole('radio');
  await expect(languages).toHaveCount(3);
  const english = languages.nth(0);
  if (!(await english.isChecked())) await english.click();
  await expect(english).toBeEnabled();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Preferences' }),
  ).toBeVisible();
}

/** Opens the member role's editor from System settings, the way an administrator reaches it. */
async function openMemberRole(page: Page): Promise<void> {
  await page.goto(new URL('settings', appRoot).toString());
  const navigation = page.getByRole('navigation', {
    name: 'Settings navigation',
  });
  await expect(navigation).toBeVisible();
  await navigation.getByRole('link', { name: 'Roles & permissions' }).click();
  await expect(page).toHaveURL(/\/settings\/roles/);
  const member = page.locator('aside nav a[href*="/member/edit"]');
  await expect(member).toBeVisible();
  await member.click();
  await expect(page.getByRole('tab', { name: 'Page access' })).toBeVisible();
}

test('the role editor lists the CRM operations this application declares', async ({
  page,
}) => {
  // The first visit compiles the settings and permission routes in the dev server.
  test.slow();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await openMemberRole(page);
  await page.getByRole('tab', { name: 'Operations' }).click();

  // Each object shows only the actions the application's permission workspace selects.
  const opportunities = page.getByRole('region', { name: 'Opportunities' });
  await expect(opportunities).toBeVisible();
  await expect(
    opportunities.getByRole('checkbox', { name: 'View', exact: true }),
  ).toBeVisible();
  await expect(
    opportunities.getByRole('checkbox', { name: 'Create', exact: true }),
  ).toBeVisible();
  await expect(
    opportunities.getByRole('checkbox', { name: 'Edit', exact: true }),
  ).toHaveCount(0);
  await expect(
    opportunities.getByRole('checkbox', { name: 'Delete', exact: true }),
  ).toHaveCount(0);
  // The page mapping puts it on Tasks, the one CRM page that carries a page grant.
  await expect(opportunities.getByText('Used on: Tasks')).toBeVisible();

  const companies = page.getByRole('region', { name: 'Companies' });
  await expect(
    companies.getByRole('checkbox', { name: 'View', exact: true }),
  ).toBeVisible();
  await expect(
    companies.getByRole('checkbox', { name: 'Create', exact: true }),
  ).toHaveCount(0);

  const tasks = page.getByRole('region', { name: 'Tasks' });
  for (const action of ['View', 'Create', 'Edit', 'Delete', 'Track time'])
    await expect(
      tasks.getByRole('checkbox', { name: action, exact: true }),
    ).toBeVisible();
  await expect(
    tasks.getByText('Read tasks within the selected scope.'),
  ).toBeVisible();
  await expect(
    tasks.getByText('Record time entries for tasks within the selected scope.'),
  ).toBeVisible();
  await capture(page, 'permission-workspace-operations-1440');

  // A business object lists its own actions, translated through the application locales.
  const leads = page.getByRole('region', { name: 'Leads' });
  for (const action of [
    'View',
    'Create',
    'Edit',
    'View related',
    'Convert',
    'Link task',
    'Link matter',
  ])
    await expect(
      leads.getByRole('checkbox', { name: action, exact: true }),
    ).toBeVisible();
  await expect(
    leads.getByText('Read leads within the selected scope.'),
  ).toBeVisible();

  for (const name of [
    'Contacts',
    'Customer 360',
    'Legal deadlines',
    'Client relationships',
    'Company email migration',
    'Legal matters',
  ])
    await expect(page.getByRole('region', { name })).toBeVisible();

  // The settings half of the workspace lists the administration pages of this app.
  await page.getByRole('tab', { name: 'System settings' }).click();
  for (const name of [
    'Users',
    'Roles & permissions',
    'Authentication',
    'API keys',
    'Workflow management',
  ])
    await expect(page.getByRole('region', { name })).toBeVisible();

  // Members change at once, so the tab offers them beside the draft.
  await page.getByRole('tab', { name: 'Members' }).click();
  await expect(
    page
      .getByRole('columnheader', { name: 'Member' })
      .or(page.getByText('Nobody holds this role yet.')),
  ).toBeVisible();
});

test('an operation’s data scope is chosen in the editor and discarded with the draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await openMemberRole(page);
  await page.getByRole('tab', { name: 'Operations' }).click();

  const opportunities = page.getByRole('region', { name: 'Opportunities' });
  await opportunities
    .getByRole('checkbox', { name: 'View', exact: true })
    .click();
  const scopeTag = opportunities.getByRole('button', {
    name: /^Data scope of View/,
  });
  await expect(scopeTag).toBeVisible();
  await scopeTag.click();

  const dialog = page.getByRole('dialog', { name: 'Data scope of View' });
  await expect(dialog).toBeVisible();
  const scope = dialog.getByRole('combobox', { name: 'Data scope of View' });
  await scope.click();
  await page.getByRole('option', { name: 'Records I Own' }).click();
  await expect(
    page.getByRole('button', { name: 'Data scope of View: Records I Own' }),
  ).toBeVisible();

  // Discarding restores the stored role: the operation and its scope go away.
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(scopeTag).toHaveCount(0);
  await expect(
    opportunities.getByRole('checkbox', { name: 'View', exact: true }),
  ).not.toBeChecked();
});

test('a checked page that would open empty is marked, and a reviewed save keeps the grant', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await openMemberRole(page);

  const tasksRow = page.getByRole('listitem').filter({
    has: page.getByRole('checkbox', { name: 'Tasks', exact: true }),
  });
  await tasksRow.getByRole('checkbox', { name: 'Tasks', exact: true }).click();
  // The page is open to the role, but its primary object's View is off, so it opens empty.
  await expect(tasksRow.getByText('Opens empty')).toBeVisible();
  await expect(page.getByText('1 page needs attention')).toBeVisible();

  await page.getByRole('tab', { name: 'Operations' }).click();
  await page
    .getByRole('region', { name: 'Tasks' })
    .getByRole('checkbox', { name: 'View', exact: true })
    .click();
  await page.getByRole('tab', { name: 'Page access' }).click();
  await expect(tasksRow.getByText('Opens empty')).toHaveCount(0);

  await page.getByRole('button', { name: 'Review and save' }).click();
  const review = page.getByRole('dialog', { name: 'Review changes' });
  await expect(review).toBeVisible();
  await expect(review.getByText('Page access')).toBeVisible();
  await expect(review.getByText('Operations')).toBeVisible();
  await review.getByRole('button', { name: 'Confirm and save' }).click();
  await expect(page.getByText('Saved "Member"')).toBeVisible();

  // Persisted: a fresh load of the role shows the page and its View still granted.
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Page access' })).toBeVisible();
  const reloadedRow = page.getByRole('listitem').filter({
    has: page.getByRole('checkbox', { name: 'Tasks', exact: true }),
  });
  await expect(
    reloadedRow.getByRole('checkbox', { name: 'Tasks', exact: true }),
  ).toBeChecked();
  await page.getByRole('tab', { name: 'Operations' }).click();
  await expect(
    page
      .getByRole('region', { name: 'Tasks' })
      .getByRole('checkbox', { name: 'View', exact: true }),
  ).toBeChecked();
});

test.describe('on a phone with touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('the settings menu and the role editor stay usable', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto(new URL('settings', appRoot).toString());
    await page.getByRole('button', { name: 'Open navigation' }).tap();
    const sheet = page.getByRole('dialog');
    await expect(
      sheet.getByRole('navigation', { name: 'Settings navigation' }),
    ).toBeVisible();
    await sheet.getByRole('link', { name: 'Roles & permissions' }).tap();
    await expect(page).toHaveURL(/\/settings\/roles/);

    // On a phone the role list is a select above the editor.
    const roles = page.getByRole('combobox', { name: 'Roles' });
    await expect(roles).toBeVisible();
    await roles.tap();
    await page.getByRole('option', { name: 'Member' }).tap();
    await expect(page.getByRole('tab', { name: 'Page access' })).toBeVisible();

    await page.getByRole('tab', { name: 'Operations' }).tap();
    await expect(
      page.getByRole('region', { name: 'Opportunities' }),
    ).toBeVisible();
    await capture(page, 'permission-workspace-390-touch');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  });
});
