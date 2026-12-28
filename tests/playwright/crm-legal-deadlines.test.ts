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

test('registers, filters, views, edits and deletes a legal deadline', async ({
  page,
}) => {
  const stamp = Date.now();
  const caseNumber = `LEG/${stamp}/1`;
  const caseTitle = `Contract dispute ${stamp}`;
  const title = `Reply to claim ${stamp}`;
  const source = 'Court letter of 2026-12-01';
  const calculationBasis = '14 days from the delivery of the claim';

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));

  await page.goto(new URL('crm/legal-deadlines', appRoot).toString());
  await expect(
    page.getByRole('heading', { name: 'Legal deadlines' }),
  ).toBeVisible();

  // The empty form refuses to save and marks its required fields.
  await page.getByRole('button', { name: 'New deadline' }).click();
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText('This field is required.').first()).toBeVisible();

  // A case is created from inside the deadline form and selected afterwards.
  await page.getByRole('button', { name: 'New case' }).click();
  await page.locator('#case-number').fill(caseNumber);
  await page.locator('#case-title').fill(caseTitle);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.locator('#deadline-case')).toContainText(caseNumber);

  await page.locator('#deadline-title').fill(title);
  await page.locator('#deadline-type').click();
  await page.getByRole('option', { name: 'Court / procedural' }).click();
  await page.locator('#deadline-dueDate').click();
  await page.keyboard.press('Enter');
  await page.locator('#deadline-dueTime').fill('14:30');
  await page.locator('#deadline-source').fill(source);
  await page.locator('#deadline-calculationBasis').fill(calculationBasis);
  await page.locator('#deadline-responsible').click();
  await expect(page.getByRole('option').first()).toBeVisible();
  await page.getByRole('option').first().click();
  await page.locator('#deadline-fulfillment').click();
  await page.getByRole('option', { name: 'In progress' }).click();
  await page
    .locator('#deadline-notes')
    .fill('Prepare the reply with the client');
  await page.getByRole('button', { name: 'Create', exact: true }).click();

  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row).toBeVisible();
  await screenshot(page, 'legal-deadlines-list.png');

  // The record survives a reload with its source and calculation basis.
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
  await page.getByRole('button', { name: `Actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  await expect(
    page.getByRole('dialog').getByText(source, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('dialog').getByText(calculationBasis, { exact: true }),
  ).toBeVisible();
  await screenshot(page, 'legal-deadline-detail.png');
  await page
    .getByRole('dialog')
    .locator('[data-slot="dialog-footer"]')
    .getByRole('button', { name: 'Close', exact: true })
    .click();

  // Filters narrow the list and Clear filters restores it.
  await page.locator('#filter-type').click();
  await page.getByRole('option', { name: 'Contractual' }).click();
  await expect(page.getByRole('row').filter({ hasText: title })).toBeHidden();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();

  await page.locator('#filter-status').click();
  await page.getByRole('option', { name: 'In progress' }).click();
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();

  // The calendar view marks the due day and lists the deadline in its agenda.
  await page.getByRole('tab', { name: 'Calendar' }).click();
  await expect(page.getByText(title)).toBeVisible();
  await screenshot(page, 'legal-deadlines-calendar.png');
  await page.getByRole('tab', { name: 'List' }).click();

  // Editing keeps the register entry and its new status.
  await page.getByRole('button', { name: `Actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editedTitle = `${title} edited`;
  await page.locator('#deadline-title').fill(editedTitle);
  await page.locator('#deadline-fulfillment').click();
  await page.getByRole('option', { name: 'Fulfilled' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  const editedRow = page.getByRole('row').filter({ hasText: editedTitle });
  await expect(editedRow).toBeVisible();
  await expect(editedRow).toContainText('Fulfilled');

  // Deleting asks first, then removes the record.
  await page
    .getByRole('button', { name: `Actions for ${editedTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(
    page.getByRole('alertdialog', { name: 'Delete this deadline?' }),
  ).toBeVisible();
  await screenshot(page, 'legal-deadline-delete-confirmation.png');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(
    page.getByRole('row').filter({ hasText: editedTitle }),
  ).toBeHidden();
});

test('requires a second person to confirm a critical deadline', async ({
  page,
}) => {
  const stamp = Date.now();
  const caseNumber = `LEG/${stamp}/2`;
  const caseTitle = `Appeal matter ${stamp}`;
  const criticalTitle = `Appeal deadline ${stamp}`;
  const normalTitle = `Filing deadline ${stamp}`;
  const ownerName = `Legal Owner ${stamp}`;
  const ownerUsername = `legal_owner_${stamp}`;
  const confirmationNote = 'Checked against the court letter';

  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));

  // A second person exists to be the responsible person, so the signed-in
  // administrator is the one who may confirm.
  const createdUser = await page.request.post(
    new URL('api/users', appRoot).toString(),
    {
      headers: {
        'content-type': 'application/json',
        origin: new URL(appRoot).origin,
        'Idempotency-Key': `${Date.now()}.${crypto.randomUUID()}`,
      },
      data: {
        name: ownerName,
        username: ownerUsername,
        email: `${ownerUsername}@example.test`,
        password: 'Legal-owner-test-123!',
        roleScopes: { app: ['member'] },
      },
    },
  );
  expect(createdUser.status()).toBe(201);

  await page.goto(new URL('crm/legal-deadlines', appRoot).toString());
  await expect(
    page.getByRole('heading', { name: 'Legal deadlines' }),
  ).toBeVisible();

  const openCreate = async (): Promise<void> => {
    await page.getByRole('button', { name: 'New deadline' }).click();
  };

  // The case is created from inside the first deadline form.
  await page.getByRole('button', { name: 'New deadline' }).click();
  await page.getByRole('button', { name: 'New case' }).click();
  await page.locator('#case-number').fill(caseNumber);
  await page.locator('#case-title').fill(caseTitle);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.locator('#deadline-case')).toContainText(caseNumber);

  // A critical deadline is created from the form's critical flag.
  await page.locator('#deadline-title').fill(criticalTitle);
  await page.locator('#deadline-type').click();
  await page.getByRole('option', { name: 'Court / procedural' }).click();
  await page.locator('#deadline-dueDate').click();
  await page.keyboard.press('Enter');
  await page.locator('#deadline-dueTime').fill('14:30');
  await page.locator('#deadline-responsible').click();
  await page.getByRole('option', { name: ownerName }).click();
  await page.getByRole('checkbox', { name: 'Critical deadline' }).click();
  await screenshot(page, 'legal-deadline-critical-form.png');
  await page.getByRole('button', { name: 'Create', exact: true }).click();

  const criticalRow = page.getByRole('row').filter({ hasText: criticalTitle });
  await expect(criticalRow).toBeVisible();
  await expect(criticalRow).toContainText('Critical');
  await screenshot(page, 'legal-deadline-critical-list.png');

  // Without a second person's confirmation the verification is refused.
  await page
    .getByRole('button', { name: `Actions for ${criticalTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.locator('#deadline-verification').click();
  await page.getByRole('option', { name: 'Verified', exact: true }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByText(
      'A critical deadline needs confirmation by a second person before it can be verified.',
    ),
  ).toBeVisible();
  await screenshot(page, 'legal-deadline-critical-verify-blocked.png');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(criticalRow).toContainText('Unverified');

  // The second person confirms with an outcome and a note.
  await page
    .getByRole('button', { name: `Actions for ${criticalTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Confirm' }).click();
  await expect(
    page.getByRole('dialog').getByText('Second-person confirmation'),
  ).toBeVisible();
  await page.locator('#confirmation-note').fill(confirmationNote);
  await screenshot(page, 'legal-deadline-confirm-dialog.png');
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();

  // The confirmation unlocks the verification.
  await page
    .getByRole('button', { name: `Actions for ${criticalTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.locator('#deadline-verification').click();
  await page.getByRole('option', { name: 'Verified', exact: true }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(criticalRow).toContainText('Verified');

  // The detail shows who confirmed, when, the outcome and the note.
  await page
    .getByRole('button', { name: `Actions for ${criticalTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'View' }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByText('Second-person confirmation')).toBeVisible();
  await expect(
    detail.getByText(confirmationNote, { exact: true }),
  ).toBeVisible();
  await expect(detail.getByText('Confirmed', { exact: true })).toBeVisible();
  await expect(detail.getByText('Not confirmed')).toBeHidden();
  await screenshot(page, 'legal-deadline-confirmation-audit.png');
  await detail
    .locator('[data-slot="dialog-footer"]')
    .getByRole('button', { name: 'Close', exact: true })
    .click();

  // A non-critical deadline keeps the ordinary verification flow.
  await openCreate();
  await page.locator('#deadline-title').fill(normalTitle);
  await page.locator('#deadline-case').click();
  await page.getByRole('option', { name: caseNumber }).click();
  await page.locator('#deadline-dueDate').click();
  await page.keyboard.press('Enter');
  await page.locator('#deadline-responsible').click();
  await page.getByRole('option', { name: ownerName }).click();
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const normalRow = page.getByRole('row').filter({ hasText: normalTitle });
  await expect(normalRow).toBeVisible();
  await page
    .getByRole('button', { name: `Actions for ${normalTitle}` })
    .click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.locator('#deadline-verification').click();
  await page.getByRole('option', { name: 'Verified', exact: true }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(normalRow).toContainText('Verified');
  await screenshot(page, 'legal-deadline-normal-verified.png');
});
