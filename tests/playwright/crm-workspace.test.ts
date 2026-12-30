/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

const appRoot = applicationUrl
  ? `${applicationUrl.replace(/\/$/, '')}/`
  : 'http://localhost/';
const applicationOrigin = new URL(appRoot).origin;
const adminUsername = process.env.APP_USERNAME ?? 'nocobase';
const adminPassword = process.env.APP_PASSWORD ?? 'admin123';
const evidenceDirectory = process.env.CRM_LEADS_EVIDENCE;

async function signIn(page: Page): Promise<void> {
  await page.goto(new URL('login', appRoot).toString());
  await page.getByRole('textbox').first().fill(adminUsername);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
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

async function capture(page: Page, name: string): Promise<void> {
  if (!evidenceDirectory) return;
  await page.screenshot({
    path: path.join(evidenceDirectory, `${name}.png`),
    fullPage: true,
  });
}

test('the workspace reaches every CRM module and a matter survives a refresh', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);

  const navigation = page.getByRole('navigation', {
    name: 'Application navigation',
  });
  for (const entry of [
    'Leads',
    'Companies',
    'Contacts',
    'Legal matters',
    'Opportunities',
    'Tasks',
  ]) {
    await expect(navigation.getByRole('link', { name: entry })).toBeVisible();
  }
  // The review queue is a view of Leads, not a second navigation entry.
  await expect(navigation.getByRole('link', { name: 'Inbox' })).toHaveCount(0);
  await capture(page, 'crm-workspace-navigation');

  // Leads opens on the full list; the review queue is the other view.
  await navigation.getByRole('link', { name: 'Leads' }).click();
  await expect(page).toHaveURL(/\/crm\/leads$/);
  const leadViews = page.getByRole('tablist', { name: 'Lead views' });
  await expect(
    leadViews.getByRole('tab', { name: 'All leads' }),
  ).toHaveAttribute('aria-selected', 'true');
  await capture(page, 'crm-leads-all');

  await leadViews.getByRole('tab', { name: 'Needs decision' }).click();
  await expect(page).toHaveURL(/\/crm\/leads\?queue=inbox/);
  await expect(
    leadViews.getByRole('tab', { name: 'Needs decision' }),
  ).toHaveAttribute('aria-selected', 'true');
  await capture(page, 'crm-leads-review');

  // The old Inbox URL redirects to the review view.
  await page.goto(new URL('crm/inbox', appRoot).toString());
  await expect(page).toHaveURL(/\/crm\/leads\?queue=inbox/);
  await expect(
    page
      .getByRole('tablist', { name: 'Lead views' })
      .getByRole('tab', { name: 'Needs decision' }),
  ).toHaveAttribute('aria-selected', 'true');

  const matterTitle = `Trademark filing ${Date.now()}`;
  await page.goto(new URL('crm/matters', appRoot).toString());
  await page.getByRole('button', { name: 'New matter' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New matter' });
  await createDialog.getByLabel('Title').fill(matterTitle);
  await createDialog.getByLabel('Matter number').fill(`TM-${Date.now()}`);
  await createDialog
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  const row = page.getByRole('row').filter({ hasText: matterTitle });
  await expect(row).toContainText('Open');
  await capture(page, 'crm-matters-desktop');

  // A refresh keeps the record and its status.
  await page.reload();
  await expect(
    page.getByRole('row').filter({ hasText: matterTitle }),
  ).toContainText('Open');

  // Closing a matter is an ordinary edit of its status.
  await row.getByRole('button', { name: `Actions for ${matterTitle}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit matter' });
  await editDialog.getByLabel('Status').click();
  await page.getByRole('option', { name: 'Closed' }).click();
  await editDialog.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('Closed');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole('heading', { name: 'Legal matters' }),
  ).toBeVisible();
  const overflowsHorizontally = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(overflowsHorizontally).toBe(false);
  await capture(page, 'crm-matters-phone');
});

test('a person-only client converts without a company', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);

  const suffix = Date.now();
  const personName = `Jan Kowalski ${suffix}`;
  const contact = await postApi(page, 'crmContacts/create', {
    firstName: 'Jan',
    lastName: `Kowalski ${suffix}`,
  });
  expect(contact.ok()).toBe(true);
  const contactBody = (await contact.json()) as {
    data?: { id?: string; record?: { id?: string } };
  };
  const contactId = contactBody.data?.record?.id ?? contactBody.data?.id;
  expect(contactId).toBeTruthy();

  const leadTitle = `Private client ${suffix}`;
  const lead = await postApi(page, 'crmLeads/create', {
    title: leadTitle,
    contactId,
    labels: [],
    intakeSource: 'phone',
    intakeSummary: 'Asked about a contract review.',
  });
  expect(lead.ok()).toBe(true);

  await page.goto(new URL('crm/leads', appRoot).toString());
  await page.getByRole('link', { name: leadTitle }).click();
  const drawer = page.getByRole('dialog', { name: leadTitle });
  await expect(drawer.getByText(personName)).toBeVisible();
  // Conversion is offered only after the lead is qualified.
  await drawer.getByRole('button', { name: 'Edit lead details' }).click();
  const editLeadDialog = page.getByRole('dialog', { name: 'Edit lead' });
  await editLeadDialog.getByLabel('Prospect status').click();
  await page.getByRole('option', { name: 'Qualified', exact: true }).click();
  await editLeadDialog.getByRole('button', { name: 'Save' }).click();
  await expect(drawer.getByText('Qualified')).toBeVisible();
  await capture(page, 'crm-lead-person-only');
  await drawer.getByRole('button', { name: 'Convert to opportunity' }).click();
  await expect(drawer.getByText('Converted').first()).toBeVisible();

  // The converted opportunity keeps the person and has no organization.
  const opportunities = await postApi(page, 'crmOpportunities/findMany', {
    filter: { title: leadTitle },
  });
  expect(opportunities.ok()).toBe(true);
  const rows = (
    (await opportunities.json()) as {
      data: Array<{ companyId: string | null; contactId: string | null }>;
    }
  ).data;
  expect(rows).toHaveLength(1);
  expect(rows[0]?.companyId ?? null).toBeNull();
  expect(rows[0]?.contactId).toBe(contactId);
});

test('a rejected lead leaves the review queue and keeps its decision', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);

  const leadTitle = `Unsolicited offer ${Date.now()}`;
  const lead = await postApi(page, 'crmLeads/create', {
    title: leadTitle,
    labels: [],
    intakeSource: 'email',
    intakeSummary: 'Offered a service we did not ask for.',
  });
  expect(lead.ok()).toBe(true);

  await page.goto(new URL('crm/leads?queue=inbox', appRoot).toString());
  await page.getByRole('link', { name: leadTitle }).click();
  const drawer = page.getByRole('dialog', { name: leadTitle });
  await drawer.getByRole('button', { name: 'Reject lead' }).click();
  await expect(page.getByText('Lead rejected.')).toBeVisible();
  await capture(page, 'crm-lead-rejected');

  // The review queue only lists leads that still need a decision.
  await page.goto(new URL('crm/leads?queue=inbox', appRoot).toString());
  await expect(page.getByRole('link', { name: leadTitle })).toHaveCount(0);

  // The decision persists and is visible when the lead is opened again.
  await page.goto(new URL('crm/leads', appRoot).toString());
  await page.getByRole('link', { name: leadTitle }).click();
  await expect(
    page.getByRole('dialog', { name: leadTitle }).getByText('Rejected').first(),
  ).toBeVisible();
});
