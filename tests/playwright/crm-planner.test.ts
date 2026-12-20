/// <reference lib="dom" />
import { expect, test, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function openPlanner(page: Page): Promise<void> {
  await page.goto(new URL('planner', appRoot).toString());
  await expect(page.getByRole('heading', { name: 'Planner' })).toBeVisible();
  await expect(page.getByTestId('planner-backlog')).toBeVisible();
}

/** Monday-first week start, the same arithmetic the Planner uses. */
function startOfWeek(date = new Date()): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function dayKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

const weekStart = startOfWeek();
const monday = weekStart;
const tuesday = addDays(weekStart, 1);
const wednesday = addDays(weekStart, 2);
const thursday = addDays(weekStart, 3);
const friday = addDays(weekStart, 4);

function slot(page: Page, day: Date, hour: number): Locator {
  return page.getByTestId(`planner-slot-${dayKey(day)}-${hour}`);
}

function dayColumn(page: Page, day: Date): Locator {
  return page.getByTestId(`planner-day-${dayKey(day)}`);
}

function backlogItem(page: Page, subject: string): Locator {
  return page
    .locator('[data-testid^="planner-backlog-item-"]')
    .filter({ hasText: subject });
}

/**
 * Drags with real HTML5 drag events instead of a synthetic mouse gesture:
 * Playwright's pointer-based drag is timing dependent, while the application
 * only ever sees dragstart/dragover/drop with a DataTransfer.
 */
async function dragToSlot(
  page: Page,
  source: Locator,
  target: Locator,
): Promise<void> {
  const box = await target.boundingBox();
  if (!box) throw new Error('The drop target is not visible.');
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent('dragstart', { dataTransfer });
  const at = {
    dataTransfer,
    clientX: box.x + box.width / 2,
    clientY: box.y + 1,
  };
  await target.dispatchEvent('dragover', at);
  await target.dispatchEvent('drop', at);
}

/** Runs an interaction and waits for its successful schedule save. */
async function savedBy(page: Page, action: () => Promise<void>): Promise<void> {
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('scheduleBlocks') &&
      ['POST', 'PATCH'].includes(response.request().method()) &&
      response.status() < 400,
  );
  await action();
  await saved;
}

/** Resizes through the keyboard-accessible edge handle by one snap step. */
async function resizeByKeyboard(
  page: Page,
  testId: string,
  key: 'ArrowDown' | 'ArrowUp',
): Promise<void> {
  const handle = page.getByTestId(testId);
  await handle.focus();
  await savedBy(page, async () => {
    await handle.press(key);
  });
}

async function createTask(
  page: Page,
  subject: string,
  extra: { estimate?: number; priority?: string } = {},
): Promise<void> {
  await page.getByRole('button', { name: 'New task' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create task' });
  await dialog.getByLabel('Subject').fill(subject);
  if (extra.estimate) {
    await dialog.getByLabel('Estimate (minutes)').fill(String(extra.estimate));
  }
  if (extra.priority) {
    await dialog.getByLabel('Priority').click();
    await page.getByRole('option', { name: extra.priority }).click();
  }
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(backlogItem(page, subject)).toBeVisible();
}

async function postApi(page: Page, path: string, data: unknown) {
  return page.request.post(new URL(`api/${path}`, appRoot).toString(), {
    data,
    headers: {
      origin: applicationOrigin,
      'Idempotency-Key': `${Date.now()}.${randomUUID()}`,
    },
  });
}

test('the Planner opens from the CRM navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  const navigation = page.getByRole('navigation', {
    name: 'Application navigation',
  });
  await navigation.getByRole('button', { name: 'More' }).click();
  await page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Planner' })
    .click();
  await expect(page).toHaveURL(/\/planner$/);
  await expect(page.getByRole('heading', { name: 'Planner' })).toBeVisible();
  await expect(page.getByTestId('planner-backlog')).toBeVisible();
});

test('a backlog task drags onto the grid and the block moves and resizes persistently', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await openPlanner(page);

  const subject = `Planner drag ${Date.now()}`;
  await createTask(page, subject, { estimate: 45 });

  // DoD 1: dragging the backlog task to a slot persists a block, with the
  // duration taken from the task estimate.
  await dragToSlot(page, backlogItem(page, subject), slot(page, tuesday, 9));
  const block = dayColumn(page, tuesday).locator(
    '[data-testid^="planner-block-"]',
  );
  await expect(block).toHaveCount(1);
  await expect(backlogItem(page, subject)).toHaveCount(0);
  await block.click();
  const preview = page.getByRole('dialog', { name: subject });
  await expect(
    preview.locator('ul li button').filter({ hasText: '45 min' }),
  ).toBeVisible();
  await preview.getByRole('button', { name: 'Cancel' }).click();

  // DoD 2: moving the block to another day survives a reload.
  await savedBy(page, () => dragToSlot(page, block, slot(page, wednesday, 14)));
  const movedBlock = dayColumn(page, wednesday).locator(
    '[data-testid^="planner-block-"]',
  );
  await expect(movedBlock).toHaveCount(1);
  await page.reload();
  await expect(
    dayColumn(page, wednesday).locator('[data-testid^="planner-block-"]'),
  ).toHaveCount(1);
  await expect(
    dayColumn(page, tuesday).locator('[data-testid^="planner-block-"]'),
  ).toHaveCount(0);

  // DoD 3: both boundaries resize and persist. The edge handles are keyboard
  // operable, so the test resizes through them deterministically: the end
  // grows by 15 minutes…
  const blockId = (
    await dayColumn(page, wednesday)
      .locator('[data-testid^="planner-block-"]')
      .getAttribute('data-testid')
  )?.replace('planner-block-', '');
  expect(blockId).toBeTruthy();
  const previewBlock = (minutes: string) =>
    page
      .getByRole('dialog', { name: subject })
      .locator('ul li button')
      .filter({ hasText: minutes });
  const closePreview = async (): Promise<void> => {
    await page
      .getByRole('dialog', { name: subject })
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(page.getByRole('dialog', { name: subject })).toHaveCount(0);
  };

  await resizeByKeyboard(page, `planner-resize-end-${blockId}`, 'ArrowDown');
  await page.reload();
  await dayColumn(page, wednesday)
    .locator('[data-testid^="planner-block-"]')
    .click();
  await expect(previewBlock('60 min')).toBeVisible();
  await closePreview();

  // …and the start shrinks it back by 15 minutes.
  await resizeByKeyboard(page, `planner-resize-start-${blockId}`, 'ArrowDown');
  await page.reload();
  await dayColumn(page, wednesday)
    .locator('[data-testid^="planner-block-"]')
    .click();
  await expect(previewBlock('45 min')).toBeVisible();
});

test('an empty slot creates a task with its block, and the plus action creates one without', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await openPlanner(page);

  // DoD 4: clicking an empty slot prefills the slot start and creates both
  // the task and its block.
  const slotSubject = `Slot task ${Date.now()}`;
  await slot(page, thursday, 10).click();
  const slotDialog = page.getByRole('dialog', { name: 'Create task' });
  await expect(slotDialog.getByText(/New task at/)).toBeVisible();
  await slotDialog.getByLabel('Subject').fill(slotSubject);
  await slotDialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(slotDialog).toHaveCount(0);
  await expect(
    dayColumn(page, thursday).locator('[data-testid^="planner-block-"]'),
  ).toHaveCount(1);

  // DoD 5: the plus action creates a task without any block.
  const plusSubject = `Plus task ${Date.now()}`;
  await createTask(page, plusSubject);
  await expect(
    page
      .locator('[data-testid^="planner-block-"]')
      .filter({ hasText: plusSubject }),
  ).toHaveCount(0);
});

test('a task keeps two independent blocks, and removing one keeps the task, deadline, status and time entries', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await openPlanner(page);

  const subject = `Planner blocks ${Date.now()}`;
  await createTask(page, subject, { estimate: 30 });

  const taskId = (
    await backlogItem(page, subject).getAttribute('data-testid')
  )?.replace('planner-backlog-item-', '');
  expect(taskId).toBeTruthy();

  // A deadline, a status and a recorded time entry exist before scheduling.
  const dueAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const updated = await postApi(page, 'crmTasks/updateOne', {
    filter: { id: taskId },
    values: { dueAt, status: 'in_progress' },
  });
  expect(updated.ok()).toBe(true);
  const entry = await postApi(page, `crmTasks/${taskId}/timeEntries`, {
    startedAt: '2026-01-05T08:00:00.000Z',
    endedAt: '2026-01-05T08:20:00.000Z',
    note: 'kept when the block is removed',
  });
  expect(entry.ok()).toBe(true);
  await page.reload();
  await expect(backlogItem(page, subject)).toBeVisible();

  // DoD 6: a first block from the backlog, a second from the task preview.
  await dragToSlot(page, backlogItem(page, subject), slot(page, monday, 9));
  const firstBlock = dayColumn(page, monday).locator(
    '[data-testid^="planner-block-"]',
  );
  await expect(firstBlock).toHaveCount(1);
  const firstBlockId = (await firstBlock.getAttribute('data-testid'))?.replace(
    'planner-block-',
    '',
  );
  expect(firstBlockId).toBeTruthy();
  await firstBlock.click();
  await page
    .getByRole('dialog', { name: subject })
    .getByRole('button', { name: 'Schedule task' })
    .click();
  const scheduleDialog = page.getByRole('dialog', { name: 'Schedule task' });
  await scheduleDialog.getByLabel('Start').click();
  await page.getByRole('option', { name: '13:00', exact: true }).click();
  await scheduleDialog.getByLabel('Duration').click();
  await page.getByRole('option', { name: '30 min' }).click();
  await scheduleDialog.getByRole('button', { name: 'Save' }).click();
  await expect(scheduleDialog).toHaveCount(0);

  // Both blocks are listed, and editing the second leaves the first alone.
  // Click by id: the second block may share today's column with the first.
  await page.getByTestId(`planner-block-${firstBlockId}`).click();
  const preview = page.getByRole('dialog', { name: subject });
  const blockButtons = preview.locator('ul li button');
  await expect(blockButtons).toHaveCount(2);
  await blockButtons.nth(1).click();
  const blockDialog = page.getByRole('dialog', { name: 'Edit block' });
  await blockDialog.getByLabel('Duration').click();
  await page.getByRole('option', { name: '45 min' }).click();
  await blockDialog.getByRole('button', { name: 'Save' }).click();
  await expect(blockDialog).toHaveCount(0);
  await page.reload();
  await page.getByTestId(`planner-block-${firstBlockId}`).click();
  const reread = page.getByRole('dialog', { name: subject });
  const rereadBlocks = reread.locator('ul li button');
  await expect(rereadBlocks.filter({ hasText: '30 min' })).toHaveCount(1);
  await expect(rereadBlocks.filter({ hasText: '45 min' })).toHaveCount(1);

  // DoD 7 and 8: removing the first block keeps the task, its deadline,
  // status and the recorded time entry.
  await rereadBlocks.filter({ hasText: '30 min' }).click();
  await page
    .getByRole('dialog', { name: 'Edit block' })
    .getByRole('button', { name: 'Remove block' })
    .click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove this block?' });
  await confirm.getByRole('button', { name: 'Remove block' }).click();
  await expect(page.getByText('Block removed.')).toBeVisible();

  const task = await postApi(page, 'crmTasks/findMany', {
    filter: { id: taskId },
  });
  expect(task.ok()).toBe(true);
  const taskRows = (
    (await task.json()) as {
      data: Array<{ dueAt: string | null; status: string }>;
    }
  ).data;
  expect(taskRows).toHaveLength(1);
  expect(taskRows[0]?.status).toBe('in_progress');
  expect(taskRows[0]?.dueAt).toBeTruthy();

  const entries = await page.request.get(
    new URL(`api/crmTasks/${taskId}/timeEntries`, appRoot).toString(),
    { headers: { origin: applicationOrigin } },
  );
  expect(entries.ok()).toBe(true);
  const entriesBody = (await entries.json()) as {
    data: { entries: Array<{ note?: string }>; totalSeconds: number };
  };
  expect(entriesBody.data.totalSeconds).toBe(1200);
  expect(entriesBody.data.entries[0]?.note).toBe(
    'kept when the block is removed',
  );
});

test('a stale block save rolls back and explains the conflict', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await openPlanner(page);

  const subject = `Planner conflict ${Date.now()}`;
  await createTask(page, subject, { estimate: 60 });
  // Friday is used by no other test, so the counts below only see this test's
  // block even though the tests share one application database.
  await dragToSlot(page, backlogItem(page, subject), slot(page, friday, 10));
  // Identify this test's block by its task: another test may have left a
  // block on Friday through its "today" schedule.
  const conflictBlock = dayColumn(page, friday)
    .locator('[data-testid^="planner-block-"]')
    .filter({ hasText: subject });
  await expect(conflictBlock).toHaveCount(1);
  const conflictBlockId = (
    await conflictBlock.getAttribute('data-testid')
  )?.replace('planner-block-', '');
  expect(conflictBlockId).toBeTruthy();
  const conflictBlockLocator = (target: Page) =>
    target.getByTestId(`planner-block-${conflictBlockId}`);

  // A second page keeps the version it loaded before the first page moves
  // the block.
  const stale = await page.context().newPage();
  try {
    await stale.setViewportSize({ width: 1440, height: 1000 });
    await openPlanner(stale);
    await expect(conflictBlockLocator(stale)).toHaveCount(1);

    await conflictBlockLocator(page).click();
    // A block opens the task preview; its block row opens the editor.
    await page
      .getByRole('dialog', { name: subject })
      .locator('ul li button')
      .first()
      .click();
    const edit = page.getByRole('dialog', { name: 'Edit block' });
    await edit.getByLabel('Duration').click();
    await page.getByRole('option', { name: '90 min' }).click();
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toHaveCount(0);

    // DoD 9: the stale page's move is refused, the optimistic move rolls
    // back and the message says why.
    await dragToSlot(
      stale,
      conflictBlockLocator(stale),
      slot(stale, wednesday, 11),
    );
    await expect(
      stale.getByText(
        'This block was changed elsewhere. The latest version has been reloaded.',
      ),
    ).toBeVisible();
    await expect(conflictBlockLocator(stale)).toHaveCount(1);
    await expect(
      dayColumn(stale, wednesday).locator(
        `[data-testid="planner-block-${conflictBlockId}"]`,
      ),
    ).toHaveCount(0);
  } finally {
    await stale.close();
  }
});

test('the Planner keeps the CRM frame at desktop and phone widths in both themes', async ({
  page,
}) => {
  await signIn(page);
  const evidence = process.env.PLANNER_EVIDENCE;
  for (const width of [1440, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await page.addInitScript((mode) => {
        localStorage.setItem('nocobase:main:theme:color-scheme', mode);
      }, theme);
      await page.setViewportSize({
        width,
        height: width === 1440 ? 1000 : 844,
      });
      await page.goto(new URL('planner', appRoot).toString());
      await expect(
        page.getByRole('heading', { name: 'Planner' }),
      ).toBeVisible();
      await expect(page.getByTestId('planner-backlog')).toBeVisible();
      const overflows = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflows).toBe(false);
      if (evidence) {
        await page.screenshot({
          path: `${evidence}/planner-${width}-${theme}.png`,
          fullPage: true,
        });
      }
    }
  }
});

test('the planner is keyboard operable and does not overflow a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await openPlanner(page);

  const subject = `Planner phone ${Date.now()}`;
  await createTask(page, subject);

  // DoD 12: the Schedule action is reachable and opens from the keyboard,
  // so drag-and-drop is never the only way.
  const taskId = (
    await backlogItem(page, subject).getAttribute('data-testid')
  )?.replace('planner-backlog-item-', '');
  const schedule = page.getByTestId(`planner-schedule-${taskId}`);
  await schedule.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('dialog', { name: 'Schedule task' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  const overflows = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(overflows).toBe(false);
});
