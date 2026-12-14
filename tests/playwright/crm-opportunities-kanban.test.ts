import { expect, test } from '@playwright/test';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = `${applicationUrl?.replace(/\/$/, '')}/`;
const username = process.env.APP_USERNAME ?? 'nocobase';
const password = process.env.APP_PASSWORD ?? 'admin123';

test('drags one opportunity card and persists its stage without duplication', async ({
  page,
}) => {
  const opportunityTitle = `Kanban drag ${Date.now()}`;
  const companyName = `${opportunityTitle} Ltd`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));

  await page.goto(new URL('crm/companies', appRoot).toString());
  await page.getByRole('button', { name: 'New company' }).click();
  await page.getByLabel('Name').fill(companyName);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText(companyName, { exact: true })).toBeVisible();

  await page.goto(new URL('crm/opportunities', appRoot).toString());
  await page.getByRole('button', { name: 'New opportunity' }).click();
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
      __opportunityDragImages?: Array<{
        opportunityId: string | null;
        isBoard: boolean;
      }>;
    };
    targetWindow.__opportunityDragImages = [];
    const originalSetDragImage = DataTransfer.prototype.setDragImage;
    DataTransfer.prototype.setDragImage = function (image, x, y) {
      targetWindow.__opportunityDragImages?.push({
        opportunityId: image.getAttribute('data-opportunity-id'),
        isBoard: image.matches('[data-testid="opportunities-kanban"]'),
      });
      originalSetDragImage.call(this, image, x, y);
    };
  });

  const dragStartState = page.evaluate(
    () =>
      new Promise<{
        boardCount: number;
        cards: Array<{ id: string | null; stage: string | null }>;
        dragImages: Array<{
          opportunityId: string | null;
          isBoard: boolean;
        }>;
      }>((resolve) => {
        document.addEventListener(
          'dragstart',
          () => {
            const targetWindow = window as Window & {
              __opportunityDragImages?: Array<{
                opportunityId: string | null;
                isBoard: boolean;
              }>;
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
          },
          { once: true },
        );
      }),
  );

  const dragOverState = page.evaluate(
    () =>
      new Promise<{
        boardCount: number;
        cards: Array<{ id: string | null; stage: string | null }>;
        columns: Array<{
          x: number;
          y: number;
          width: number;
          height: number;
        }>;
      }>((resolve) => {
        document.addEventListener('dragover', (event) => {
          const target = event.target;
          if (
            !(target instanceof Element) ||
            !target.closest('[aria-label="Qualified"]')
          ) {
            return;
          }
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
        });
      }),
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
  expect(duringDrag.dragImages).toEqual([{ opportunityId, isBoard: false }]);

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

  await page.reload();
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
