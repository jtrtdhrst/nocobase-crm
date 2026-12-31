import { expect, test } from '@playwright/test';

const applicationUrl = process.env.APP_URL;
test.skip(!applicationUrl, 'Set APP_URL to an isolated running application.');

test('shows the configured Authentik sign-in button', async ({ page }) => {
  const appRoot = `${applicationUrl!.replace(/\/$/u, '')}/`;
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(new URL('login', appRoot).toString());

  const authentikButton = page.getByRole('button', {
    name: 'Continue with Authentik',
  });
  await expect(authentikButton).toBeVisible();
  await expect(authentikButton).toBeEnabled();

  const evidencePath = process.env.AUTHENTIK_E2E_EVIDENCE;
  if (evidencePath) {
    await page.screenshot({ path: evidencePath, fullPage: true });
  }
});
