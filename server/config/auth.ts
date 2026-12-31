import type { AppConfigFactory } from '@nocobase/app-server/config';
import { apiKey } from '@nocobase/app-plugin-api-keys/server';
import {
  defineAuthConfig,
  type AuthConfig,
} from '@nocobase/app-plugin-authentication/server';
import {
  bearer,
  deviceAuthorization,
  genericOAuth,
  username,
} from 'better-auth/plugins';

import { AUTHENTIK_SCOPES, resolveAuthentikConfig } from './authentik.js';

/**
 * The command-line clients that may sign in through the browser (`deviceAuthorization()`): `nocobase-cli`, the
 * id `@nocobase/app-cli-client` sends unless a branded CLI names its own. Add the id of any other CLI that should sign in.
 */
const CLI_CLIENT_IDS: readonly string[] = ['nocobase-cli'];

// Select a named sender with passwordReset.mailer; defineAuthConfig retains AUTH_EMAIL_* for legacy inline senders.
// Automatic recovery requires passwordReset.enabled: true; leave the switch absent for custom callback compatibility.
const auth: AppConfigFactory<AuthConfig> = defineAuthConfig({
  defaults: (runtime) => {
    // Authentik is configured through the AUTH_AUTHENTIK_* deployment variables declared in ./authentik.ts.
    // Reading the same resolver keeps the Better Auth provider and the public settings section in step.
    const authentik = resolveAuthentikConfig(runtime.env);
    const plugins = [
      username({ displayUsername: false }),
      apiKey(),
      // A CLI signs in through the browser (RFC 8628): it shows a code the person approves on `/device`, below the
      // application's base path, and receives a session token it sends as `Authorization: Bearer` (`bearer()`).
      deviceAuthorization({
        verificationUri: '/device',
        expiresIn: '10m',
        interval: '5s',
        validateClient: (clientId) => CLI_CLIENT_IDS.includes(clientId),
      }),
      bearer(),
      ...(authentik.enabled && authentik.clientId && authentik.clientSecret
        ? [
            genericOAuth({
              config: [
                {
                  providerId: authentik.providerId,
                  name: authentik.name,
                  discoveryUrl: authentik.discoveryUrl,
                  clientId: authentik.clientId,
                  clientSecret: authentik.clientSecret,
                  scopes: [...AUTHENTIK_SCOPES],
                  // Authentik publishes a JWKS with its discovery document; require verified ID tokens instead of
                  // silently falling back to unverified token claims when discovery is incomplete.
                  requireIdTokenVerification: true,
                  // First sign-in creates an ordinary account with the application's default permissions (member,
                  // no business grants). Business roles are assigned explicitly in User management.
                  disableSignUp: false,
                },
              ],
            }),
          ]
        : []),
    ];
    return {
      plugins,
      emailAndPassword: { enabled: true, autoSignIn: true },
      session: { storeSessionInDatabase: true },
      account: {
        encryptOAuthTokens: true,
        // Identity is issuer + subject. Never merge an OIDC sign-in into an existing account by matching email;
        // a person can still link the provider explicitly from Account and security.
        accountLinking: { disableImplicitLinking: true },
      },
    };
  },
});

export default auth;
