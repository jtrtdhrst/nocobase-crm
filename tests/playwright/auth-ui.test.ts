/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const enUS = {
  'auth.identifier': 'Username or email',
  'auth.password': 'Password',
  'auth.showPassword': 'Show password',
  'auth.signIn': 'Sign in',
  'auth.invalidCredentials':
    'Invalid username, email or password. Check your details and try again.',
  'auth.resumeDescription':
    'Sign in to continue. If your session has ended, use your account details again.',
};
const plPL = {
  'auth.identifier': 'Nazwa użytkownika lub e-mail',
  'auth.password': 'Hasło',
  'auth.showPassword': 'Pokaż hasło',
  'auth.signIn': 'Zaloguj się',
  'auth.invalidCredentials':
    'Nieprawidłowa nazwa użytkownika, e-mail lub hasło. Sprawdź dane i spróbuj ponownie.',
  'auth.passwordResetUnavailable':
    'Samodzielne odzyskiwanie hasła jest wyłączone. Poproś administratora o zmianę hasła.',
};
const zhCN = {
  'auth.identifier': '用户名或邮箱',
  'auth.password': '密码',
  'auth.showPassword': '显示密码',
  'auth.signIn': '登录',
  'auth.invalidCredentials': '用户名、邮箱或密码不正确。请检查后重试。',
};

const appUrl = process.env.APP_URL;
test.skip(!appUrl, 'Set APP_URL to an isolated authentication test instance.');
const root = `${appUrl?.replace(/\/$/u, '') ?? 'http://localhost'}/`;
const mount = new URL(root).pathname;
const evidence = process.env.AUTH_EVIDENCE;

async function capture(page: Page, name: string) {
  if (evidence)
    await page.screenshot({
      path: path.join(evidence, `${name}.png`),
      fullPage: true,
    });
}

for (const [locale, copy] of Object.entries({
  'en-US': enUS,
  'pl-PL': plPL,
  'zh-CN': zhCN,
})) {
  test(`Auth: labels, failed login, keyboard focus and layout (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript(
      ({ mount, locale }) => {
        localStorage.setItem(`nocobase.locale:${mount}`, locale);
        localStorage.setItem(`nocobase.guest-locale:${mount}`, locale);
      },
      { mount, locale },
    );
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const mode of ['light', 'dark']) {
        await page.goto(new URL('login', root).toString());
        await page.evaluate(
          ({ key, mode }) => localStorage.setItem(key, mode),
          {
            key: `nocobase:${encodeURIComponent(mount.replace(/^\/+|\/+$/gu, '') || '/')}:theme:color-scheme`,
            mode,
          },
        );
        await page.reload();
        const identifier = page.getByLabel(copy['auth.identifier'], {
          exact: true,
        });
        await expect(identifier).toBeFocused();
        await identifier.press('Tab');
        const password = page.getByLabel(copy['auth.password'], {
          exact: true,
        });
        await expect(password).toBeFocused();
        await password.press('Tab');
        const toggle = page.getByRole('button', {
          name: copy['auth.showPassword'],
        });
        await expect(toggle).toBeFocused();
        expect(
          await toggle.evaluate((element) => element.matches(':focus-visible')),
        ).toBe(true);
        await toggle.press('Enter');
        await expect(password).toHaveAttribute('type', 'text');
        // The server allows 3 sign-in attempts per 10 seconds, so only the
        // first layout submits bad credentials and checks the localized error.
        if (width === 1440 && mode === 'light') {
          await identifier.fill(`missing.${Date.now()}@example.test`);
          await password.fill('wrong-password');
          await page
            .getByRole('button', { name: copy['auth.signIn'], exact: true })
            .click();
          await expect(page.getByRole('alert')).toContainText(
            copy['auth.invalidCredentials'],
          );
          await expect(identifier).not.toHaveValue('');
          await expect(password).toHaveValue('wrong-password');
        }
        await expect(page.locator('html')).toHaveClass(new RegExp(mode));
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        for (const control of await page
          .locator('main input, main button, main a')
          .all()) {
          const box = await control.boundingBox();
          expect(box?.height).toBeGreaterThanOrEqual(44);
        }
        if (width === 1440) {
          const panel = page.locator('.auth-brand-panel');
          await expect(panel).toBeVisible();
          expect(
            await panel.evaluate(
              (element) => getComputedStyle(element).backgroundColor,
            ),
          ).toBe('rgb(16, 28, 59)');
        }
        await capture(page, `login-${locale}-${width}-${mode}`);
      }
    }
  });
}

test('Auth: registration persists, device sign-in returns after login and approval is persisted', async ({
  page,
  context,
}) => {
  const username = `auth.${Date.now()}`;
  const password = `Test-${randomUUID()}`;
  await page.addInitScript((mount) => {
    localStorage.setItem(`nocobase.locale:${mount}`, 'en-US');
    localStorage.setItem(`nocobase.guest-locale:${mount}`, 'en-US');
  }, mount);
  await page.goto(new URL('register', root).toString());
  await expect(page.getByLabel('Name', { exact: true })).toBeVisible();
  await capture(page, 'register');
  await page.getByLabel('Name', { exact: true }).fill('Authentication test');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page
    .getByLabel('Email', { exact: true })
    .fill(`${username}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill('different');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(
    page.getByText("Passwords don't match.", { exact: true }),
  ).toBeVisible();
  const confirmation = page.getByLabel('Confirm password', { exact: true });
  await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
  await expect(confirmation).toHaveAttribute(
    'aria-describedby',
    /confirmation-error/u,
  );
  await capture(page, 'register-password-mismatch');
  await confirmation.fill(password);
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  // Both server-supported modes are valid: auto-sign-in, or neutral acceptance.
  await expect(
    page.getByRole('button', { name: 'Create account', exact: true }),
  ).toHaveCount(0);
  await context.clearCookies();
  await page.goto(new URL('login', root).toString());
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
  // Discover the runtime's protocol from its authenticated API document.
  const document = await page.request.get(
    new URL('api/swagger', root).toString(),
  );
  expect(document.ok()).toBe(true);
  const schema = (await document.json()) as { paths: Record<string, unknown> };
  expect(schema.paths).toHaveProperty('/api/auth/device/code');
  const requested = await page.request.post(
    new URL('api/auth/device/code', root).toString(),
    {
      data: { client_id: 'nocobase-cli' },
      headers: { origin: new URL(root).origin },
    },
  );
  expect(requested.ok()).toBe(true);
  const code = (await requested.json()) as {
    device_code: string;
    user_code: string;
  };
  expect(typeof code.user_code).toBe('string');
  expect(typeof code.device_code).toBe('string');
  await context.clearCookies();
  await page.goto(
    new URL(
      `device?user_code=${encodeURIComponent(code.user_code)}`,
      root,
    ).toString(),
  );
  await expect(page).toHaveURL(/\/login\?redirect=/u);
  await expect(page.getByText(enUS['auth.resumeDescription'])).toBeVisible();
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/device\?user_code=/u);
  await expect(
    page.getByRole('button', { name: 'Approve', exact: true }),
  ).toBeVisible();
  await capture(page, 'device-confirm');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Device approved.');
  await capture(page, 'device-approved');
  // Redeem the approved code as the CLI does: approval stays in the database,
  // and this avoids extra GET /device checks that the server limits to 5 per 10 minutes.
  const redeem = (deviceCode: string) =>
    page.request.post(new URL('api/auth/device/token', root).toString(), {
      data: {
        client_id: 'nocobase-cli',
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      },
      headers: { origin: new URL(root).origin },
    });
  const approvedToken = await redeem(code.device_code);
  expect(approvedToken.ok()).toBe(true);
  const token = (await approvedToken.json()) as { access_token?: unknown };
  expect(typeof token.access_token).toBe('string');
  const secondRequest = await page.request.post(
    new URL('api/auth/device/code', root).toString(),
    {
      data: { client_id: 'nocobase-cli' },
      headers: { origin: new URL(root).origin },
    },
  );
  expect(secondRequest.ok()).toBe(true);
  const secondCode = (await secondRequest.json()) as {
    device_code: string;
    user_code: string;
  };
  await page.goto(
    new URL(
      `device?user_code=${encodeURIComponent(secondCode.user_code)}`,
      root,
    ).toString(),
  );
  await page.getByRole('button', { name: 'Deny', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Request denied.');
  const deniedToken = await redeem(secondCode.device_code);
  expect(deniedToken.ok()).toBe(false);
  expect(await deniedToken.json()).toMatchObject({
    error: 'access_denied',
  });
  await page.goto(new URL('device?user_code=INVALIDCODE', root).toString());
  await expect(page.getByRole('alert')).toContainText(
    'This code is not valid.',
  );
  await page.getByRole('button', { name: 'Enter another code' }).click();
  await expect(page.getByLabel('Code', { exact: true })).toBeFocused();
});

test('Auth: disabled recovery gives actionable guidance without offering a dead form', async ({
  page,
}) => {
  await page.addInitScript((mount) => {
    localStorage.setItem(`nocobase.locale:${mount}`, 'pl-PL');
    localStorage.setItem(`nocobase.guest-locale:${mount}`, 'pl-PL');
  }, mount);
  for (const route of ['forgot-password', 'reset-password']) {
    await page.goto(new URL(route, root).toString());
    await expect(page.getByRole('alert')).toContainText(
      plPL['auth.passwordResetUnavailable'],
    );
    await expect(page.locator('form')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: /Zaloguj się|Wróć do logowania/u }),
    ).toBeVisible();
    await capture(page, `${route}-disabled`);
  }
});
