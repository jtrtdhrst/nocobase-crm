/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = `${applicationUrl?.replace(/\/$/, '')}/`;
// A preview deployment provides E2E_*; a disposable local app provides APP_*.
const username =
  process.env.E2E_USERNAME ?? process.env.APP_USERNAME ?? 'nocobase';
const password =
  process.env.E2E_PASSWORD ?? process.env.APP_PASSWORD ?? 'admin123';
const evidenceDirectory = process.env.LEGAL_DEADLINES_EVIDENCE;

// The calendar is checked at a phone width, where its days are tapped.
test.use({ hasTouch: true });

async function screenshot(page: Page, name: string) {
  if (!evidenceDirectory) return;
  await page.screenshot({
    path: path.join(evidenceDirectory, name),
    fullPage: true,
  });
}

async function signIn(page: Page) {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

interface SeedDeadline {
  readonly title: string;
  readonly dueAt: string;
  /** `self` becomes the signed-in administrator. */
  readonly responsibleId: string;
  readonly isCritical?: boolean;
  readonly verificationStatus?: string;
  readonly fulfillmentStatus?: string;
}

interface Seeded {
  readonly userId: string;
  readonly caseId: string;
  readonly created: readonly { title: string; id: string; status: number }[];
}

/** Creates a case and its deadlines through the signed-in session. */
async function seedDeadlines(
  page: Page,
  caseNumber: string,
  deadlines: readonly SeedDeadline[],
): Promise<Seeded> {
  return page.evaluate(
    async ({ appRoot, caseNumber, deadlines }) => {
      const call = async (
        apiPath: string,
        init?: { method?: string; body?: unknown },
      ) => {
        const response = await fetch(new URL(`api/${apiPath}`, appRoot), {
          method: init?.method ?? 'GET',
          headers: {
            'content-type': 'application/json',
            'Idempotency-Key': `${Date.now()}.${Math.random()}`,
          },
          body: init?.body ? JSON.stringify(init.body) : undefined,
        });
        return {
          status: response.status,
          body: (await response.json().catch(() => ({}))) as {
            data?: unknown;
          },
        };
      };
      const recordId = (body: { data?: unknown }): string => {
        const data = body.data as
          { record?: { id?: string }; id?: string } | undefined;
        return String(data?.record?.id ?? data?.id ?? '');
      };
      const session = await call('auth/get-session');
      const user = (session.body as { user?: { id?: string } }).user;
      const userId = String(user?.id ?? '');
      const legalCase = await call('crmLegalCases/create', {
        method: 'POST',
        body: { caseNumber, title: `UI evidence ${caseNumber}` },
      });
      const caseId = recordId(legalCase.body);
      const created = [];
      for (const deadline of deadlines) {
        const answer = await call('crmLegalDeadlines/create', {
          method: 'POST',
          body: {
            type: 'court_procedural',
            caseId,
            source: 'Court letter',
            calculationBasis: '7 days from delivery',
            verificationStatus: 'unverified',
            fulfillmentStatus: 'open',
            ...deadline,
            responsibleId:
              deadline.responsibleId === 'self'
                ? userId
                : deadline.responsibleId,
          },
        });
        created.push({
          title: deadline.title,
          id: recordId(answer.body),
          status: answer.status,
        });
      }
      return { userId, caseId, created };
    },
    { appRoot, caseNumber, deadlines },
  );
}

/** Switches the interface theme from the account menu and waits for it. */
async function setTheme(page: Page, mode: 'Light' | 'Dark') {
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await page.getByRole('menuitem', { name: 'Theme' }).click();
  await page.getByRole('menuitemradio', { name: mode }).click();
  // The mode items keep the menu open; close the submenu and the menu itself
  // before the next interaction, or the next click races the closing menu.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'Theme' })).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains('dark')),
    )
    .toBe(mode === 'Dark');
}

test('reads risk without colour and stays usable on a 390 px calendar', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const criticalTitle = `Critical motion ${stamp}`;
  const safeTitle = `Distant appeal ${stamp}`;
  const dueSoon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const seeded = await seedDeadlines(page, `UI/${stamp}`, [
    {
      title: criticalTitle,
      dueAt: dueSoon,
      responsibleId: 'account-that-no-longer-exists',
      isCritical: true,
    },
    {
      title: safeTitle,
      dueAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(),
      responsibleId: 'self',
      verificationStatus: 'verified',
    },
  ]);
  expect(seeded.created.map((entry) => entry.status)).toEqual([200, 200]);
  expect(seeded.userId).not.toBe('');

  await page.goto(new URL('crm/legal-deadlines', appRoot).toString());
  await expect(
    page.getByRole('heading', { name: 'Legal deadlines' }),
  ).toBeVisible({ timeout: 120_000 });

  // The risk level and each condition carry text beside their icon, never a
  // colour alone; the icon is decorative and the badge keeps its words.
  const search = page.getByRole('searchbox', { name: 'Search deadlines' });
  await search.fill(criticalTitle);
  const row = page.getByRole('row').filter({ hasText: criticalTitle });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Critical');
  await expect(row).toContainText('Due soon');
  await expect(row).toContainText('Unverified');
  await expect(row.locator('[data-risk-icon="critical"]')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(row.locator('[data-risk-icon="approaching"]')).toBeVisible();
  await screenshot(page, 'legal-list-1440-light.png');

  await setTheme(page, 'Dark');
  await screenshot(page, 'legal-list-1440-dark.png');
  await setTheme(page, 'Light');

  // The at-risk view repeats the level as text on each card.
  await page.getByRole('tab', { name: 'At risk' }).click();
  await expect(page.getByText('Risk severity', { exact: true })).toBeVisible();
  await expect(
    page.locator('[data-risk-icon="critical"]').first(),
  ).toBeVisible();
  await screenshot(page, 'legal-risk-1440-light.png');

  // A phone width: the calendar fits its container instead of scrolling
  // sideways, its month can be changed from the keyboard and its days are
  // focusable, selectable and tappable.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Calendar' }).click();
  const calendar = page.locator('[data-slot="calendar"]');
  await expect(calendar).toBeVisible();
  const layout = await calendar.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      right: rect.right,
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
    };
  });
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
  expect(layout.right).toBeLessThanOrEqual(layout.viewport + 1);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewport + 1);

  const monthTitle = page.getByRole('heading', { name: /^Deadlines in / });
  const firstMonth = await monthTitle.innerText();
  await page.getByRole('button', { name: 'Next month' }).focus();
  await page.keyboard.press('Enter');
  await expect(monthTitle).not.toHaveText(firstMonth);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(monthTitle).toHaveText(firstMonth);

  const focusedDay = calendar.locator('button[data-day][tabindex="0"]');
  await expect(focusedDay).toHaveCount(1);
  const dayBefore = await focusedDay.getAttribute('data-day');
  await focusedDay.focus();
  await page.keyboard.press('ArrowRight');
  // The calendar moves focus in an effect after its re-render, so read the
  // active day once it settles instead of in the same frame as the key press.
  await expect
    .poll(() =>
      page.evaluate(
        () => document.activeElement?.getAttribute('data-day') ?? '',
      ),
    )
    .not.toBe(dayBefore);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: /^Deadlines on / }),
  ).toBeVisible();

  // The deadline day names its count for assistive technology and opens from
  // a tap to its agenda entry.
  const deadlineDay = calendar.getByRole('button', {
    name: /· 1 deadline/,
  });
  await expect(deadlineDay).toBeVisible();
  await deadlineDay.tap();
  await expect(page.getByText(criticalTitle)).toBeVisible();
  await screenshot(page, 'legal-calendar-390-light.png');

  await setTheme(page, 'Dark');
  await screenshot(page, 'legal-calendar-390-dark.png');
  await setTheme(page, 'Light');
});

test('keeps loading, error and empty states, the second confirmation and Polish copy', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const criticalTitle = `Critical filing ${stamp}`;
  const selfTitle = `Own critical filing ${stamp}`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const seeded = await seedDeadlines(page, `SECOND/${stamp}`, [
    {
      title: criticalTitle,
      dueAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
      responsibleId: 'account-that-no-longer-exists',
      isCritical: true,
    },
    {
      title: selfTitle,
      dueAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString(),
      responsibleId: 'self',
      isCritical: true,
    },
  ]);
  expect(seeded.created.map((entry) => entry.status)).toEqual([200, 200]);

  const register = '**/crmLegalDeadlines/list*';
  const pageUrl = new URL('crm/legal-deadlines', appRoot).toString();

  // Empty: a successful read with no rows.
  await page.route(register, (route) =>
    route.fulfill({ json: { data: { deadlines: [], cases: [] } } }),
  );
  await page.goto(pageUrl);
  await expect(page.getByText('No legal deadlines yet.')).toBeVisible({
    timeout: 120_000,
  });
  await screenshot(page, 'legal-empty-1440.png');

  // Loading: the read is held, so the list reports that it is working.
  await page.unroute(register);
  let releaseRead = (): void => {};
  const readReleased = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  let readContinued = (): void => {};
  const readWasContinued = new Promise<void>((resolve) => {
    readContinued = resolve;
  });
  await page.route(register, async (route) => {
    await readReleased;
    await route.continue();
    readContinued();
  });
  await page.reload();
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible();
  // The held read is released and awaited before another route replaces it:
  // unrouting a request still in flight leaves route.continue() with an
  // already handled route.
  releaseRead();
  await readWasContinued;
  await expect(
    page.getByRole('searchbox', { name: 'Search deadlines' }),
  ).toBeVisible({ timeout: 60_000 });

  // Error: the read fails, the page says so and a retry recovers it.
  await page.unroute(register);
  await page.route(register, (route) =>
    route.fulfill({
      status: 500,
      json: { errors: [{ message: 'Seeded read failure' }] },
    }),
  );
  await page.reload();
  await expect(page.getByText('Deadlines could not be loaded')).toBeVisible();
  await screenshot(page, 'legal-error-1440.png');
  await page.unroute(register);
  await page.getByRole('button', { name: 'Retry' }).first().click();
  await expect(
    page.getByRole('searchbox', { name: 'Search deadlines' }),
  ).toBeVisible();

  // A critical deadline cannot be verified by its own responsible person.
  const search = page.getByRole('searchbox', { name: 'Search deadlines' });
  await search.fill(selfTitle);
  await page.getByRole('button', { name: `Actions for ${selfTitle}` }).click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Verified', exact: true }).click();
  await expect(
    dialog.getByText(
      'A critical deadline needs confirmation by a second person before it can be verified.',
    ),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Another person confirms it, and the verification then succeeds and is
  // recorded in the history.
  await search.fill(criticalTitle);
  await page
    .getByRole('button', { name: `Actions for ${criticalTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Confirm' }).click();
  const confirmDialog = page.getByRole('dialog');
  await expect(
    confirmDialog
      .getByText('Second-person confirmation', { exact: true })
      .first(),
  ).toBeVisible();
  await confirmDialog
    .getByRole('button', { name: 'Confirm', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page
    .getByRole('button', { name: `Actions for ${criticalTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByText('Not confirmed')).toBeHidden();
  await detail.getByRole('button', { name: 'Verified', exact: true }).click();
  await expect(
    detail.getByText(/Verification · Unverified → Verified/),
  ).toBeVisible();
  await screenshot(page, 'legal-second-confirmation-history.png');
  await detail.getByRole('button', { name: 'Cancel', exact: true }).click();

  // The same page in Polish: navigation, tabs, search and the risk words.
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await page.getByRole('menuitem', { name: 'Language' }).click();
  await page.getByRole('menuitemradio', { name: /polski|polish/i }).click();
  await expect(
    page.getByRole('heading', { name: 'Terminy prawne' }),
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Kalendarz' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Zagrożone' })).toBeVisible();
  const polishSearch = page.getByRole('searchbox', { name: 'Szukaj terminów' });
  await polishSearch.fill(criticalTitle);
  const polishRow = page
    .getByRole('row')
    .filter({ has: page.getByText(criticalTitle, { exact: true }) });
  await expect(polishRow).toContainText('Krytyczny');
  await expect(polishRow).toContainText('Zbliża się');
  await expect(polishRow).toContainText('Zweryfikowany');
  await screenshot(page, 'legal-list-1440-polish.png');
});
