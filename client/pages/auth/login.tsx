import {
  useAuthentication,
  usePasswordResetCapability,
  useSignUpAvailable,
} from '@nocobase/app-plugin-authentication/client';
import { usePasswordLogin } from '@nocobase/app-plugin-authentication/client/actions';
import { useTranslation } from '@nocobase/i18n/client';
import { useState, type ReactElement } from 'react';
import { Link } from 'react-router';

import {
  AUTHENTIK_PROVIDER_ID,
  signInWithAuthentik,
  useAuthentikProvider,
} from '../../auth/authentik/index.js';
import { AuthFormStatus } from '#extensions/nocobase-auth-forms/form-parts';
import { PasswordLoginForm } from '#extensions/nocobase-auth-forms/password-login-form';
import { AuthMethods } from '#extensions/nocobase-auth-methods/auth-methods';

import { AuthPage } from './shared.js';

export default function LoginPage(): ReactElement {
  const { t } = useTranslation();
  const login = usePasswordLogin();
  const { client } = useAuthentication();
  const authentik = useAuthentikProvider();
  const [ssoError, setSsoError] = useState<string>();
  const [ssoPending, setSsoPending] = useState(false);
  // The sign-up link follows the server: it is hidden while `auth.emailAndPassword` turns sign-up off.
  const signUpAvailable = useSignUpAvailable();
  const resetCapability = usePasswordResetCapability();

  const handleAuthentikSignIn = (): void => {
    setSsoError(undefined);
    setSsoPending(true);
    void signInWithAuthentik(client)
      .then((result) => {
        if (result.error) {
          setSsoError(t('auth.authentikSignInFailed'));
          setSsoPending(false);
          return;
        }
        if (!result.data?.url) {
          setSsoError(t('auth.authentikSignInFailed'));
          setSsoPending(false);
        }
      })
      .catch(() => {
        setSsoError(t('auth.authentikSignInFailed'));
        setSsoPending(false);
      });
  };

  return (
    <AuthPage
      className='auth-login-page'
      description={t('auth.loginDescription')}
      title={t('auth.welcome')}
    >
      {/* Add another sign-in method to `methods`, or SSO buttons as `providers`; the guest route redirects once
          the session exists. */}
      <AuthMethods
        labels={{
          continueWith: t('auth.continueWith'),
          methods: t('auth.methods'),
          separator: t('auth.or'),
        }}
        methods={[
          {
            content: (
              <PasswordLoginForm
                error={login.error?.message}
                footer={
                  signUpAvailable ? (
                    <>
                      {t('auth.noAccount')}{' '}
                      <Link to='/register'>{t('auth.signUp')}</Link>
                    </>
                  ) : undefined
                }
                forgotPasswordLink={
                  resetCapability.data?.passwordResetAvailable === true ? (
                    <Link to='/forgot-password'>{t('auth.forgotLink')}</Link>
                  ) : undefined
                }
                labels={{
                  hidePassword: t('auth.hidePassword'),
                  identifier: t('auth.identifier'),
                  password: t('auth.password'),
                  showPassword: t('auth.showPassword'),
                  submit: t('auth.signIn'),
                  submitting: t('auth.signingIn'),
                }}
                onSubmit={login.submit}
                submitting={login.isPending}
              />
            ),
            id: 'password',
            label: t('auth.password'),
          },
        ]}
        providers={
          authentik.enabled
            ? [
                {
                  id: AUTHENTIK_PROVIDER_ID,
                  label: authentik.name,
                  disabled: ssoPending,
                  onClick: handleAuthentikSignIn,
                },
              ]
            : undefined
        }
      />
      {ssoError ? (
        <div className='mt-4'>
          <AuthFormStatus type='error'>{ssoError}</AuthFormStatus>
        </div>
      ) : null}
    </AuthPage>
  );
}
