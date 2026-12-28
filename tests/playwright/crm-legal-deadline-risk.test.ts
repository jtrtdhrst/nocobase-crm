/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = `${applicationUrl?.replace(/\/$/, '')}/`;
const username = process.env.APP_USERNAME ?? 'nocobase';
const password = process.env.APP_PASSWORD ?? 'admin123';
const evidenceDirectory = process.env.LEGAL_DEADLINES_EVIDENCE;

async function screenshot(page: import('@playwright/test').Page, name: string) {
  if (!evidenceDirectory) return;
  await page.screenshot({
    path: path.join(evidenceDirectory, name),
    fullPage: true,
  });
}

/** The reminder's numbers, read from the alert the responsible person sees. */
async function reminderCounts(page: import('@playwright/test').Page) {
  const title = await page
    .getByText(/You have \d+ deadlines needing attention/)
    .innerText();
  const detail = await page
    .getByText(/Overdue: \d+ · Due soon: \d+ · Other risks: \d+/)
    .innerText();
  const number = (text: string, pattern: RegExp) =>
    Number(pattern.exec(text)?.[1] ?? 0);
  return {
    total: number(title, /You have (\d+)/),
    overdue: number(detail, /Overdue: (\d+)/),
    approaching: number(detail, /Due soon: (\d+)/),
    other: number(detail, /Other risks: (\d+)/),
  };
}

/** The "At risk" indicator card's number on the at-risk tab. */
function atRiskIndicator(page: import('@playwright/test').Page) {
  return page
    .locator('[data-slot="card"]')
    .filter({ hasText: 'At risk' })
    .first()
    .locator('[data-slot="card-title"]');
}

interface ApiAnswer {
  status: number;
  body: { data?: Record<string, unknown> };
}

test('flags at-risk deadlines, controls fulfillment and clears the flags', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const caseNumber = `RISK/${stamp}/1`;
  const overdueTitle = `Overdue filing ${stamp}`;
  const approachingTitle = `Approaching hearing ${stamp}`;
  const unassignedTitle = `Unassigned obligation ${stamp}`;
  const safeTitle = `Distant appeal ${stamp}`;

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));

  // Seed the register through the signed-in session: one overdue, one
  // approaching, one whose responsible account no longer exists and one safe.
  const seeded = await page.evaluate(
    async ({
      appRoot,
      caseNumber,
      overdueTitle,
      approachingTitle,
      unassignedTitle,
      safeTitle,
      stamp,
    }) => {
      const call = async (
        apiPath: string,
        init?: { method?: string; body?: unknown },
      ) => {
        const response = await fetch(new URL(`api/${apiPath}`, appRoot), {
          method: init?.method ?? 'GET',
          headers: {
            'content-type': 'application/json',
            'Idempotency-Key': `${stamp}.${apiPath}.${Math.random()}`,
          },
          body: init?.body ? JSON.stringify(init.body) : undefined,
        });
        return {
          status: response.status,
          body: (await response.json().catch(() => ({}))) as {
            data?: Record<string, unknown>;
          },
        };
      };
      const session = await call('auth/get-session');
      const user = (session.body as { user?: { id?: string } }).user;
      const userId = String(user?.id ?? '');
      const legalCase = await call('crmLegalCases/create', {
        method: 'POST',
        body: { caseNumber, title: `Risk evidence ${stamp}` },
      });
      const caseId = String(
        (legalCase.body.data?.record as { id?: string } | undefined)?.id ??
          legalCase.body.data?.id ??
          '',
      );
      const create = async (values: Record<string, unknown>) =>
        call('crmLegalDeadlines/create', {
          method: 'POST',
          body: {
            type: 'court_procedural',
            caseId,
            source: 'Court letter',
            calculationBasis: '14 days from delivery',
            ...values,
          },
        });
      const overdue = await create({
        title: overdueTitle,
        dueAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
        responsibleId: userId,
        verificationStatus: 'unverified',
        fulfillmentStatus: 'open',
      });
      const approaching = await create({
        title: approachingTitle,
        dueAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
        responsibleId: userId,
        verificationStatus: 'verified',
        fulfillmentStatus: 'open',
      });
      const unassigned = await create({
        title: unassignedTitle,
        dueAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        responsibleId: 'account-that-no-longer-exists',
        verificationStatus: 'verified',
        fulfillmentStatus: 'open',
      });
      const safe = await create({
        title: safeTitle,
        dueAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        responsibleId: userId,
        verificationStatus: 'verified',
        fulfillmentStatus: 'open',
      });
      const id = (answer: ApiAnswer) =>
        String(
          (answer.body.data?.record as { id?: string } | undefined)?.id ??
            answer.body.data?.id ??
            '',
        );
      return {
        userId,
        caseId,
        caseStatus: legalCase.status,
        overdueId: id(overdue),
        approachingId: id(approaching),
        unassignedId: id(unassigned),
        safeId: id(safe),
        statuses: [
          overdue.status,
          approaching.status,
          unassigned.status,
          safe.status,
        ],
      };
    },
    {
      appRoot,
      caseNumber,
      overdueTitle,
      approachingTitle,
      unassignedTitle,
      safeTitle,
      stamp,
    },
  );
  expect(seeded.caseStatus).toBe(200);
  expect(seeded.statuses).toEqual([200, 200, 200, 200]);
  expect(seeded.userId).not.toBe('');

  await page.goto(new URL('crm/legal-deadlines', appRoot).toString());
  await expect(
    page.getByRole('heading', { name: 'Legal deadlines' }),
  ).toBeVisible({ timeout: 120_000 });

  const search = page.getByRole('searchbox', { name: 'Search deadlines' });
  const row = (title: string) =>
    page.getByRole('row').filter({ hasText: title });

  // The list flags every risky deadline, and the reminder alert is addressed to
  // the responsible signed-in person, not to everyone.
  await search.fill(overdueTitle);
  await expect(row(overdueTitle)).toContainText('Critical');
  await expect(row(overdueTitle)).toContainText('Overdue');
  await expect(row(approachingTitle)).toBeHidden();
  await search.fill(approachingTitle);
  await expect(row(approachingTitle)).toContainText('Due soon');
  await expect(row(overdueTitle)).toBeHidden();
  await search.fill('');
  await expect(
    page.getByText(/You have \d+ deadlines needing attention/),
  ).toBeVisible();
  const reminderBefore = await reminderCounts(page);

  // A far deadline that is only unverified is at risk, but it is not due soon:
  // the reminder counts it as another risk instead of inflating "Due soon".
  const unverifiedTitle = `Unverified obligation ${stamp}`;
  const created = await page.evaluate(
    async ({ appRoot, caseId, userId, title, stamp }) => {
      const response = await fetch(
        new URL('api/crmLegalDeadlines/create', appRoot),
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'Idempotency-Key': `${stamp}.unverified`,
          },
          body: JSON.stringify({
            title,
            type: 'court_procedural',
            caseId,
            dueAt: new Date(
              Date.now() + 30 * 24 * 60 * 60 * 1000,
            ).toISOString(),
            responsibleId: userId,
            verificationStatus: 'unverified',
            fulfillmentStatus: 'open',
          }),
        },
      );
      return response.status;
    },
    {
      appRoot,
      caseId: seeded.caseId,
      userId: seeded.userId,
      title: unverifiedTitle,
      stamp,
    },
  );
  expect(created).toBe(200);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Legal deadlines' }),
  ).toBeVisible({ timeout: 120_000 });
  const reminderAfter = await reminderCounts(page);
  expect(reminderAfter.total).toBe(reminderBefore.total + 1);
  expect(reminderAfter.overdue).toBe(reminderBefore.overdue);
  expect(reminderAfter.approaching).toBe(reminderBefore.approaching);
  expect(reminderAfter.other).toBe(reminderBefore.other + 1);
  await screenshot(page, 'legal-risk-list-and-reminder.png');

  // The at-risk dashboard breaks the register down and lists only flagged rows.
  await page.getByRole('button', { name: 'Open at-risk deadlines' }).click();
  await expect(page.getByRole('tab', { name: 'At risk' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByText('Fulfillment status', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Risk severity', { exact: true })).toBeVisible();
  await screenshot(page, 'legal-risk-dashboard.png');

  // Every condition shows on its row, and a safe deadline is not listed. The
  // register is shared between runs, so each check narrows it by its own title.
  await page.getByRole('tab', { name: 'List' }).click();
  await search.fill(unassignedTitle);
  await expect(row(unassignedTitle)).toBeVisible();
  await expect(row(overdueTitle)).toBeHidden();
  await page.getByRole('tab', { name: 'At risk' }).click();
  await expect(row(unassignedTitle)).toContainText('No responsible person');
  await expect(atRiskIndicator(page)).toHaveText('1');
  await screenshot(page, 'legal-risk-filtered-indicator.png');
  await page.getByRole('tab', { name: 'List' }).click();
  await search.fill(safeTitle);
  await expect(row(safeTitle)).toBeVisible();
  await expect(row(overdueTitle)).toBeHidden();
  await page.getByRole('tab', { name: 'At risk' }).click();
  // A filtered empty at-risk view says that nothing matches the filter, not
  // that nothing is at risk.
  await expect(
    page.getByText('No deadline matches these filters.'),
  ).toBeVisible();
  await expect(atRiskIndicator(page)).toHaveText('0');
  await page.getByRole('tab', { name: 'List' }).click();
  await search.fill(overdueTitle);
  await expect(row(overdueTitle)).toBeVisible();
  await expect(row(safeTitle)).toBeHidden();
  await page.getByRole('tab', { name: 'At risk' }).click();

  // Fulfilling the overdue obligation records history and clears its flags.
  await page
    .getByRole('button', { name: `Actions for ${overdueTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Mark fulfilled' }).click();
  await expect(row(overdueTitle)).toBeHidden();

  // The cleared flags survive a reload: the risk is derived from saved values.
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Legal deadlines' }),
  ).toBeVisible({ timeout: 120_000 });
  await search.fill(overdueTitle);
  await expect(row(overdueTitle)).toBeVisible();
  await page.getByRole('tab', { name: 'At risk' }).click();
  await expect(row(overdueTitle)).toBeHidden();
  await screenshot(page, 'legal-risk-cleared-after-reload.png');

  // The detail dialog keeps the status after reload and shows its audit trail.
  await page.getByRole('tab', { name: 'List' }).click();
  await page
    .getByRole('button', { name: `Actions for ${overdueTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByText('Fulfillment status · Open → Fulfilled'),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Open' })).toBeVisible();
  await dialog.getByRole('button', { name: 'In progress' }).click();
  await expect(
    dialog.getByText('Fulfillment status · Fulfilled → In progress'),
  ).toBeVisible();
  await screenshot(page, 'legal-risk-status-history.png');
  await dialog
    .locator('[data-slot="dialog-footer"]')
    .getByRole('button', { name: 'Close', exact: true })
    .click();

  // A reload reads the saved status from the server, not from page state.
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Legal deadlines' }),
  ).toBeVisible({ timeout: 120_000 });
  await search.fill(overdueTitle);
  const reloadedRow = row(overdueTitle);
  await expect(reloadedRow).toContainText('In progress');
  await expect(reloadedRow).toContainText('Overdue');
  await screenshot(page, 'legal-risk-status-persisted-after-reload.png');
});
