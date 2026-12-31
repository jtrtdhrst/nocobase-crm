import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import locales from '../../client/locales/index.js';
import ForgotPasswordPage from '../../client/pages/auth/forgot-password.js';
import LoginPage from '../../client/pages/auth/login.js';
import RegisterPage from '../../client/pages/auth/register.js';
import ResetPasswordPage from '../../client/pages/auth/reset-password.js';
import { Loading } from '../../client/components/loading.js';
import enUS from '../../client/locales/en-US.js';
import zhCN from '../../client/locales/zh-CN.js';
import plPL from '../../client/locales/pl-PL.js';
import { authErrorKey } from '../../client/pages/auth/error-message.js';
import DevicePage from '../../client/pages/auth/device.js';

const resetState = vi.hoisted(() => ({
  success: false,
  available: true,
  pending: false,
  failed: false,
  retry: vi.fn(),
}));
const deviceState = vi.hoisted(() => ({
  client: {
    $fetch: vi.fn(async () => ({
      data: { client_id: 'nocobase-cli', status: 'approved' },
      error: null,
    })),
  },
}));

vi.mock('@nocobase/app-plugin-authentication/client', () => ({
  useAuthentication: () => ({
    session: { user: { id: 'test-user' } },
    isPending: false,
    client: deviceState.client,
  }),
  useSignUpAvailable: () => true,
  usePasswordResetCapability: () => ({
    data: { passwordResetAvailable: resetState.available },
    isPending: resetState.pending,
    isError: resetState.failed,
    refetch: resetState.retry,
  }),
}));

vi.mock('@nocobase/app-plugin-authentication/client/actions', () => ({
  usePasswordLogin: () => ({ isPending: false, submit: vi.fn() }),
  usePasswordRegistration: () => ({ isPending: false, submit: vi.fn() }),
  usePasswordReset: () => ({
    isPending: false,
    isSuccess: resetState.success,
    submit: vi.fn(),
  }),
  usePasswordResetRequest: () => ({
    isPending: false,
    isSuccess: true,
    submit: vi.fn(),
  }),
}));
async function runtime() {
  const value = new I18nRuntime({
    applicationNamespace: 'app',
    defaultLocale: 'en-US',
    locales: ['en-US', 'zh-CN', 'pl-PL'],
  });
  value.registerApplicationNamespace('app', locales);
  await value.init('en-US');
  return value;
}
function renderPage(value: I18nRuntime, page: ReactElement) {
  return render(
    <I18nProvider runtime={value}>
      <MemoryRouter>{page}</MemoryRouter>
    </I18nProvider>,
  );
}
describe('authentication translations', () => {
  it('renders the device approval result in Polish through the existing device component', async () => {
    const value = await runtime();
    await value.changeLanguage('pl-PL');
    render(
      <I18nProvider runtime={value}>
        <MemoryRouter initialEntries={['/device?user_code=ABCD-EFGH']}>
          <DevicePage />
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Urządzenie zatwierdzone. Wróć do terminala',
    );
  });
  it('has explicit Polish copy for every authentication and device key', () => {
    const sharedPolishAuthKeys = new Set(['auth.marketingTitleFirst']);
    for (const key of Object.keys(enUS).filter((key) =>
      /^(auth|deviceApproval)\./u.test(key),
    )) {
      const polishCopy = Reflect.get(plPL, key);
      expect(polishCopy).toEqual(expect.any(String));
      if (!sharedPolishAuthKeys.has(key))
        expect(polishCopy).not.toBe(Reflect.get(enUS, key));
      expect(Reflect.get(zhCN, key)).toEqual(expect.any(String));
    }
  });
  it('maps known errors and uses safe translated fallback copy for unknown responses', () => {
    expect(authErrorKey(undefined, 'auth.loginFailed')).toBeUndefined();
    expect(
      authErrorKey({ code: 'INVALID_EMAIL_OR_PASSWORD' }, 'auth.loginFailed'),
    ).toBe('auth.invalidCredentials');
    expect(authErrorKey({ code: 'SESSION_EXPIRED' }, 'auth.loginFailed')).toBe(
      'auth.sessionExpired',
    );
    expect(authErrorKey({ code: 'UNKNOWN' }, 'auth.loginFailed')).toBe(
      'auth.loginFailed',
    );
  });
  it('shows translated success and stops offering a second reset', async () => {
    resetState.success = true;
    try {
      const value = await runtime();
      renderPage(value, <ResetPasswordPage />);
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your password has been reset.',
      );
      expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
      await act(() => value.changeLanguage('zh-CN'));
      expect(screen.getByRole('status')).toHaveTextContent(
        '密码已重置，请用新密码登录。',
      );
      await act(() => value.changeLanguage('pl-PL'));
      expect(screen.getByRole('status')).toHaveTextContent(
        'Hasło zostało zmienione.',
      );
      expect(screen.queryByLabelText('Nowe hasło')).not.toBeInTheDocument();
    } finally {
      resetState.success = false;
    }
  });
  it('hides the form when capability is disabled and allows retry after a failed lookup', async () => {
    resetState.available = false;
    try {
      const value = await runtime();
      const view = renderPage(value, <ResetPasswordPage />);
      expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
      resetState.failed = true;
      view.rerender(
        <I18nProvider runtime={value}>
          <MemoryRouter>
            <ResetPasswordPage />
          </MemoryRouter>
        </I18nProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(resetState.retry).toHaveBeenCalledOnce();
    } finally {
      resetState.available = true;
      resetState.failed = false;
      resetState.retry.mockReset();
    }
  });

  it('updates the login page, brand panel and visibility control on language change', async () => {
    const value = await runtime();
    renderPage(value, <LoginPage />);
    await act(() => value.changeLanguage('zh-CN'));
    expect(screen.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
    expect(screen.getByLabelText('用户名或邮箱')).toBeVisible();
    expect(screen.getByRole('button', { name: '显示密码' })).toBeVisible();
    expect(screen.getByRole('link', { name: '注册' })).toBeVisible();
    expect(screen.getByText('AI 原生应用平台')).toBeVisible();
    await act(() => value.changeLanguage('en-US'));
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });
  it('retranslates an existing password mismatch', async () => {
    const value = await runtime();
    const { container } = renderPage(value, <RegisterPage />);
    for (const [label, text] of [
      ['Name', 'Test'],
      ['Username', 'tester'],
      ['Email', 'tester@example.test'],
    ]) {
      fireEvent.change(screen.getByLabelText(label!), {
        target: { value: text },
      });
    }
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'one' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'two' },
    });
    fireEvent.submit(container.querySelector('form')!);
    expect(screen.getByText("Passwords don't match.")).toBeVisible();
    await act(() => value.changeLanguage('zh-CN'));
    expect(screen.getByText('两次输入的密码不一致。')).toBeVisible();
  });
  it('translates reset states and generic loading', async () => {
    const value = await runtime();
    renderPage(
      value,
      <>
        <ResetPasswordPage />
        <ForgotPasswordPage />
        <Loading />
      </>,
    );
    await act(() => value.changeLanguage('zh-CN'));
    expect(screen.getByText('此密码重置链接无效或已过期。')).toBeVisible();
    expect(screen.getByText('如果账户存在，重置链接已发送。')).toBeVisible();
    expect(await screen.findByRole('status', { name: '加载中' })).toBeVisible();
    await act(() => value.changeLanguage('pl-PL'));
    expect(
      screen.getByText(
        'Ten link do zmiany hasła jest nieprawidłowy lub wygasł.',
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        'Jeśli konto istnieje, link do zmiany hasła został wysłany.',
      ),
    ).toBeVisible();
  });
});
