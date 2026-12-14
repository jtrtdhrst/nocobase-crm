import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = `${applicationUrl?.replace(/\/$/, '')}/`;
const username = process.env.APP_USERNAME ?? 'nocobase';
const password = process.env.APP_PASSWORD ?? 'admin123';
const dragStateTimeoutMs = 5_000;

type DragImageObservation = {
  opportunityId: string | null;
  isBoard: boolean;
  width: number;
  height: number;
  boardWidth: number | null;
  boardHeight: number | null;
};

let createdCompanyName: string | undefined;
let createdOpportunityTitle: string | undefined;
let testAppAuthenticated = false;

test.afterEach(async ({ page }) => {
  try {
    if (testAppAuthenticated) {
      await cleanupCreatedRecords(
        page,
        createdOpportunityTitle,
        createdCompanyName,
      );
    }
  } finally {
    createdCompanyName = undefined;
    createdOpportunityTitle = undefined;
    testAppAuthenticated = false;
  }
});

test('drags one opportunity card and persists its stage without duplication', async ({
  page,
}) => {
  const opportunityTitle = `Kanban drag ${Date.now()}`;
  const companyName = `${opportunityTitle} Ltd`;
  createdCompanyName = companyName;
  createdOpportunityTitle = opportunityTitle;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('login', appRoot).toString(), {
    waitUntil: 'domcontentloaded',
  });
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
  testAppAuthenticated = true;

  await page.goto(new URL('crm/companies', appRoot).toString(), {
    waitUntil: 'domcontentloaded',
  });
  const newCompanyButton = page.getByRole('button', { name: 'New company' });
  await expect(newCompanyButton).toBeVisible({ timeout: 15_000 });
  await newCompanyButton.click();
  await page.getByLabel('Name').fill(companyName);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText(companyName, { exact: true })).toBeVisible();

  await page.goto(new URL('crm/opportunities', appRoot).toString(), {
    waitUntil: 'domcontentloaded',
  });
  const newOpportunityButton = page.getByRole('button', {
    name: 'New opportunity',
  });
  await expect(newOpportunityButton).toBeVisible({ timeout: 15_000 });
  await newOpportunityButton.click();
  await page.getByLabel('Title').fill(opportunityTitle);
  await page.getByRole('combobox', { name: 'Company' }).click();
  await page.getByRole('option', { name: companyName }).click();
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByRole('tab', { name: 'Kanban' }).click();

  const board = page.getByTestId('opportunities-kanban');
  const opportunityCard = board.locator('[data-opportunity-id]').filter({
    hasText: opportunityTitle,
  });
  await expect(opportunityCard).toHaveCount(1);
  await expect(opportunityCard).toHaveAttribute('data-stage', 'new');
  const opportunityId = await opportunityCard.getAttribute(
    'data-opportunity-id',
  );
  expect(opportunityId).toBeTruthy();
  const initialCardSize = await opportunityCard.evaluate((card) => {
    const cardBounds = card.getBoundingClientRect();
    return { width: cardBounds.width, height: cardBounds.height };
  });

  const initialCards = await board
    .locator('[data-opportunity-id]')
    .evaluateAll((cards) =>
      cards.map((card) => ({
        id: card.getAttribute('data-opportunity-id'),
        stage: card.getAttribute('data-stage'),
      })),
    );
  const initialColumns = await board.locator('section').evaluateAll((columns) =>
    columns.map((column) => {
      const { x, y, width, height } = column.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  const initialNewCount = await stageCount(page, 'New');
  const initialQualifiedCount = await stageCount(page, 'Qualified');

  await page.evaluate(() => {
    const targetWindow = window as Window & {
      __opportunityDragImages?: DragImageObservation[];
    };
    targetWindow.__opportunityDragImages = [];
    const originalSetDragImage = DataTransfer.prototype.setDragImage;
    DataTransfer.prototype.setDragImage = function (image, x, y) {
      const imageBounds = image.getBoundingClientRect();
      const boardElement = image.matches('[data-testid="opportunities-kanban"]')
        ? image
        : image.closest('[data-testid="opportunities-kanban"]');
      const boardBounds = boardElement?.getBoundingClientRect();
      targetWindow.__opportunityDragImages?.push({
        opportunityId: image.getAttribute('data-opportunity-id'),
        isBoard: image.matches('[data-testid="opportunities-kanban"]'),
        width: imageBounds.width,
        height: imageBounds.height,
        boardWidth: boardBounds?.width ?? null,
        boardHeight: boardBounds?.height ?? null,
      });
      originalSetDragImage.call(this, image, x, y);
    };
  });

  const dragStartState = page.evaluate(
    (timeoutMs) =>
      new Promise<{
        boardCount: number;
        cards: Array<{ id: string | null; stage: string | null }>;
        dragImages: DragImageObservation[];
      }>((resolve, reject) => {
        const timeoutId = window.setTimeout(() => {
          document.removeEventListener('dragstart', onDragStart);
          reject(
            new Error(`Timed out waiting for dragstart after ${timeoutMs}ms`),
          );
        }, timeoutMs);
        const onDragStart = (): void => {
          window.clearTimeout(timeoutId);
          const targetWindow = window as Window & {
            __opportunityDragImages?: DragImageObservation[];
          };
          resolve({
            boardCount: document.querySelectorAll(
              '[data-testid="opportunities-kanban"]',
            ).length,
            cards: Array.from(
              document.querySelectorAll('[data-opportunity-id]'),
            ).map((card) => ({
              id: card.getAttribute('data-opportunity-id'),
              stage: card.getAttribute('data-stage'),
            })),
            dragImages: targetWindow.__opportunityDragImages ?? [],
          });
        };
        document.addEventListener('dragstart', onDragStart, { once: true });
      }),
    dragStateTimeoutMs,
  );

  const dragOverState = page.evaluate(
    (timeoutMs) =>
      new Promise<{
        boardCount: number;
        cards: Array<{ id: string | null; stage: string | null }>;
        columns: Array<{
          x: number;
          y: number;
          width: number;
          height: number;
        }>;
      }>((resolve, reject) => {
        const timeoutId = window.setTimeout(() => {
          document.removeEventListener('dragover', onDragOver);
          reject(
            new Error(
              `Timed out waiting for dragover on Qualified after ${timeoutMs}ms`,
            ),
          );
        }, timeoutMs);
        const onDragOver = (event: DragEvent): void => {
          const target = event.target;
          if (
            !(target instanceof Element) ||
            !target.closest('[aria-label="Qualified"]')
          ) {
            return;
          }
          window.clearTimeout(timeoutId);
          document.removeEventListener('dragover', onDragOver);
          const boardElement = document.querySelector(
            '[data-testid="opportunities-kanban"]',
          );
          resolve({
            boardCount: document.querySelectorAll(
              '[data-testid="opportunities-kanban"]',
            ).length,
            cards: Array.from(
              document.querySelectorAll('[data-opportunity-id]'),
            ).map((card) => ({
              id: card.getAttribute('data-opportunity-id'),
              stage: card.getAttribute('data-stage'),
            })),
            columns: Array.from(
              boardElement?.querySelectorAll('section') ?? [],
            ).map((column) => {
              const { x, y, width, height } = column.getBoundingClientRect();
              return { x, y, width, height };
            }),
          });
        };
        document.addEventListener('dragover', onDragOver);
      }),
    dragStateTimeoutMs,
  );

  const drag = opportunityCard.dragTo(
    page.getByRole('region', { name: 'Qualified' }),
    { targetPosition: { x: 80, y: 30 } },
  );
  const [duringDrag, overTarget] = await Promise.all([
    dragStartState,
    dragOverState,
  ]);
  await drag;

  expect(duringDrag.boardCount).toBe(1);
  expect(duringDrag.cards).toHaveLength(initialCards.length);
  expect(new Set(duringDrag.cards.map((card) => card.id)).size).toBe(
    duringDrag.cards.length,
  );
  expect(
    duringDrag.cards.sort((left, right) =>
      (left.id ?? '').localeCompare(right.id ?? ''),
    ),
  ).toEqual(
    initialCards.sort((left, right) =>
      (left.id ?? '').localeCompare(right.id ?? ''),
    ),
  );
  expect(duringDrag.dragImages).toHaveLength(1);
  expect(duringDrag.dragImages[0]).toMatchObject({
    opportunityId,
    isBoard: false,
  });
  expect(duringDrag.dragImages[0].width).toBeCloseTo(initialCardSize.width, 0);
  expect(duringDrag.dragImages[0].height).toBeCloseTo(
    initialCardSize.height,
    0,
  );
  expect(duringDrag.dragImages[0].width).toBeLessThan(
    duringDrag.dragImages[0].boardWidth ?? 0,
  );
  expect(duringDrag.dragImages[0].height).toBeLessThan(
    duringDrag.dragImages[0].boardHeight ?? 0,
  );

  expect(overTarget.boardCount).toBe(1);
  expect(overTarget.cards).toHaveLength(initialCards.length);
  expect(
    overTarget.cards.sort((left, right) =>
      (left.id ?? '').localeCompare(right.id ?? ''),
    ),
  ).toEqual(
    initialCards.sort((left, right) =>
      (left.id ?? '').localeCompare(right.id ?? ''),
    ),
  );
  expect(overTarget.columns).toEqual(initialColumns);

  await expect(opportunityCard).toHaveAttribute('data-stage', 'qualified');
  await expect(opportunityCard).toHaveCount(1);
  await expect(board).toHaveCount(1);
  await expect(page.locator('[data-opportunity-id]')).toHaveCount(
    initialCards.length,
  );
  await expect.poll(() => stageCount(page, 'New')).toBe(initialNewCount - 1);
  await expect
    .poll(() => stageCount(page, 'Qualified'))
    .toBe(initialQualifiedCount + 1);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Kanban' }).click();

  const reloadedBoard = page.getByTestId('opportunities-kanban');
  const reloadedCard = reloadedBoard
    .locator('[data-opportunity-id]')
    .filter({ hasText: opportunityTitle });
  await expect(reloadedBoard).toHaveCount(1);
  await expect(reloadedCard).toHaveCount(1);
  await expect(reloadedCard).toHaveAttribute('data-stage', 'qualified');
  await expect(page.locator('[data-opportunity-id]')).toHaveCount(
    initialCards.length,
  );
  await expect.poll(() => stageCount(page, 'New')).toBe(initialNewCount - 1);
  await expect
    .poll(() => stageCount(page, 'Qualified'))
    .toBe(initialQualifiedCount + 1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

async function stageCount(
  page: import('@playwright/test').Page,
  stage: string,
): Promise<number> {
  const count = await page
    .getByRole('region', { name: stage })
    .locator('h3 span')
    .textContent();
  return Number(count?.replace(/[^0-9]/g, '') ?? 0);
}

async function cleanupCreatedRecords(
  page: import('@playwright/test').Page,
  opportunityTitle: string | undefined,
  companyName: string | undefined,
): Promise<void> {
  if (opportunityTitle) {
    const ids = await findRecordIds(
      page,
      'crmOpportunities',
      'title',
      opportunityTitle,
    );
    await deleteRecords(page, 'crmOpportunities', ids);
  }
  if (companyName) {
    const ids = await findRecordIds(page, 'crmCompanies', 'name', companyName);
    await deleteRecords(page, 'crmCompanies', ids);
  }
}

async function findRecordIds(
  page: import('@playwright/test').Page,
  collection: 'crmCompanies' | 'crmOpportunities',
  field: 'name' | 'title',
  value: string,
): Promise<string[]> {
  const result = await page.evaluate(
    async ({ url, fieldName, fieldValue }) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filter: { [fieldName]: fieldValue } }),
      });
      const body = (await response.json()) as {
        data?: Array<{
          id?: number | string;
          name?: string;
          title?: string;
        }>;
      };
      const matchingRecords =
        body.data?.filter((record) => record[fieldName] === fieldValue) ?? [];
      return {
        ok: response.ok,
        ids: matchingRecords.flatMap((record) =>
          record.id === undefined ? [] : [record.id],
        ),
      };
    },
    {
      url: new URL(`api/${collection}/findMany`, appRoot).toString(),
      fieldName: field,
      fieldValue: value,
    },
  );
  expect(result.ok).toBe(true);
  return result.ids.map(String);
}

async function deleteRecords(
  page: import('@playwright/test').Page,
  collection: 'crmCompanies' | 'crmOpportunities',
  ids: readonly string[],
): Promise<void> {
  for (const id of ids) {
    const result = await page.evaluate(
      async ({ url, recordId, idempotencyKey }) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({ filter: { id: recordId } }),
        });
        return { ok: response.ok };
      },
      {
        url: new URL(`api/${collection}/deleteOne`, appRoot).toString(),
        recordId: id,
        idempotencyKey: `${Date.now()}.${randomUUID()}`,
      },
    );
    expect(result.ok).toBe(true);
  }
}
