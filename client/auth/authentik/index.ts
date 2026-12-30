import { resolveAppUrl, useClientApplication } from '@nocobase/app-client';
import type { AuthClient } from '@nocobase/app-plugin-authentication/client';

declare module '@nocobase/app-client' {
  /** The Authentik OIDC provider summary the server publishes for the sign-in page. */
  interface PublicAppConfig {
    authentik: {
      enabled?: boolean;
      name?: string;
    };
  }
}

/** The Better Auth genericOAuth provider id configured in server/config/auth.ts. */
export const AUTHENTIK_PROVIDER_ID = 'authentik';

export interface AuthentikProviderSummary {
  readonly enabled: boolean;
  readonly name: string;
}

/** Reads whether Authentik sign-in is configured, without exposing any client credential. */
export function useAuthentikProvider(): AuthentikProviderSummary {
  const publicConfig = useClientApplication().config.public;
  const enabled =
    publicConfig.has('authentik.enabled') &&
    publicConfig.get('authentik.enabled') === true;
  const name =
    publicConfig.has('authentik.name') && publicConfig.get('authentik.name')
      ? (publicConfig.get('authentik.name') ?? 'Authentik')
      : 'Authentik';
  return { enabled, name };
}

/** Starts the native Better Auth OIDC redirect; the client store returns to the application home page. */
export function signInWithAuthentik(client: AuthClient) {
  return client.signIn.social({
    provider: AUTHENTIK_PROVIDER_ID,
    callbackURL: resolveAppUrl('/'),
  });
}
