// @vitest-environment node
import { afterAll, expect } from 'vitest';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { userAdministrationServiceToken } from '@nocobase/app-plugin-authentication';
import { createStandaloneServer } from '../../server/standalone.js';
import {
  startFakeOidcServer,
  type FakeOidcUser,
} from '../helpers/fake-oidc-server.js';

const clientId = 'test-authentik-client';
const clientSecret = 'test-authentik-secret';

const fake = await startFakeOidcServer({
  path: '/application/o/nocobase-crm/',
  clientId,
  clientSecret,
});

const originalEnv = {
  issuer: process.env.AUTH_AUTHENTIK_ISSUER,
  clientId: process.env.AUTH_AUTHENTIK_CLIENT_ID,
  clientSecret: process.env.AUTH_AUTHENTIK_CLIENT_SECRET,
};
process.env.AUTH_AUTHENTIK_ISSUER = fake.issuer;
process.env.AUTH_AUTHENTIK_CLIENT_ID = clientId;
process.env.AUTH_AUTHENTIK_CLIENT_SECRET = clientSecret;

const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    auth: { secret: 'test-auth-secret-at-least-32-characters' },
    secrets: { keys: [{ version: 1, key: 'ab'.repeat(32) }] },
  },
});

afterAll(async () => {
  await fake.close();
  for (const [key, value] of [
    ['AUTH_AUTHENTIK_ISSUER', originalEnv.issuer],
    ['AUTH_AUTHENTIK_CLIENT_ID', originalEnv.clientId],
    ['AUTH_AUTHENTIK_CLIENT_SECRET', originalEnv.clientSecret],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const origin = { origin: 'http://localhost' };
const jsonInit = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...origin },
  body: JSON.stringify(body),
});

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((header) => header.split(';')[0])
    .join('; ');
}

interface StartedFlow {
  readonly authorizationUrl: URL;
  readonly state: string;
  readonly stateCookie: string;
}

async function startSignIn(
  testApp: Parameters<Parameters<typeof test>[1]>[0]['testApp'],
  callbackURL = '/',
): Promise<StartedFlow> {
  const response = await testApp.request(
    '/auth/sign-in/social',
    jsonInit({ provider: 'authentik', callbackURL }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as { url?: string; redirect?: boolean };
  expect(body.redirect).toBe(true);
  expect(body.url).toContain(fake.baseUrl);
  const authorizationUrl = new URL(body.url!);
  return {
    authorizationUrl,
    state: authorizationUrl.searchParams.get('state') ?? '',
    stateCookie: cookieHeader(response),
  };
}

async function authorizeAtProvider(
  flow: StartedFlow,
  user: FakeOidcUser,
): Promise<{ callbackUrl: URL }> {
  fake.setNextUser(user);
  const response = await fetch(flow.authorizationUrl, { redirect: 'manual' });
  expect(response.status).toBe(302);
  const callbackUrl = new URL(response.headers.get('location')!);
  expect(callbackUrl.origin).toBe('http://localhost');
  expect(callbackUrl.pathname).toBe('/main/api/auth/callback/authentik');
  expect(callbackUrl.searchParams.get('state')).toBe(flow.state);
  expect(callbackUrl.searchParams.get('code')).toBeTruthy();
  return { callbackUrl };
}

async function finishSignIn(
  testApp: Parameters<Parameters<typeof test>[1]>[0]['testApp'],
  flow: StartedFlow,
  user: FakeOidcUser,
  options: { readonly tamperCode?: boolean } = {},
) {
  const { callbackUrl } = await authorizeAtProvider(flow, user);
  const target = options.tamperCode ? new URL(callbackUrl) : callbackUrl;
  if (options.tamperCode) target.searchParams.set('code', 'tampered-code');
  return testApp.fetch(
    new Request(target, {
      headers: {
        cookie: flow.stateCookie,
        ...origin,
      },
    }),
  );
}

function errorOf(response: Response): string | null {
  const location = response.headers.get('location');
  if (!location) return null;
  return new URL(location).searchParams.get('error');
}

function sessionCookieOf(response: Response): string {
  return response.headers
    .getSetCookie()
    .filter((cookie) => !cookie.includes('state'))
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

async function sessionUser(
  testApp: Parameters<Parameters<typeof test>[1]>[0]['testApp'],
  cookie: string,
) {
  const response = await testApp.request('/auth/get-session', {
    headers: { cookie },
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    user?: { id: string; email: string };
    session?: unknown;
  } | null;
  return body?.user ?? null;
}

const alice: FakeOidcUser = {
  sub: 'alice-subject',
  email: 'alice@example.test',
  emailVerified: true,
  name: 'Alice Example',
};

test(
  'signs a new user in through Authentik OIDC with least-privilege defaults',
  { timeout: 120_000 },
  async ({ testApp, app, connection }) => {
    // A guest reaches neither the UI guard nor the API without a session.
    const anonymousLeadList = await testApp.request('/crmLeads/findMany', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(anonymousLeadList.status).toBe(401);

    const flow = await startSignIn(testApp);
    expect(flow.authorizationUrl.origin).toBe(
      `http://127.0.0.1:${new URL(fake.baseUrl).port}`,
    );
    expect(flow.authorizationUrl.pathname).toBe(
      '/application/o/nocobase-crm/authorize/',
    );
    expect(flow.authorizationUrl.searchParams.get('client_id')).toBe(clientId);
    expect(flow.authorizationUrl.searchParams.get('redirect_uri')).toBe(
      'http://localhost/main/api/auth/callback/authentik',
    );
    expect(flow.authorizationUrl.searchParams.get('response_type')).toBe(
      'code',
    );
    expect(flow.authorizationUrl.searchParams.get('scope')).toBe(
      'openid email profile',
    );
    expect(flow.authorizationUrl.searchParams.get('state')).toBeTruthy();
    expect(flow.authorizationUrl.searchParams.get('nonce')).toBeTruthy();
    expect(
      flow.authorizationUrl.searchParams.get('code_challenge_method'),
    ).toBe('S256');
    expect(fake.requests.token).toHaveLength(0);

    const callback = await finishSignIn(testApp, flow, alice);
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/main/');
    const cookie = sessionCookieOf(callback);
    expect(cookie).toContain('session');
    const user = await sessionUser(testApp, cookie);
    expect(user?.email).toBe(alice.email);

    // The provider exchange used the code once with PKCE and returned a verified ID token.
    expect(fake.requests.token).toHaveLength(1);

    // A new OIDC account receives only the platform member assignment, which carries no business grants.
    const roleAssignments = await connection.query
      .selectFrom('authorizationPermissionSetAssignments')
      .select(['permissionSetKey'])
      .where('subjectType', '=', 'user')
      .where('subjectId', '=', user!.id)
      .execute();
    expect(roleAssignments.map((row) => row.permissionSetKey)).toEqual([
      'member',
    ]);
    const accounts = await connection.query
      .selectFrom('account')
      .select(['providerId', 'accountId'])
      .where('userId', '=', user!.id)
      .execute();
    expect(accounts).toEqual([
      { providerId: 'authentik', accountId: alice.sub },
    ]);
    expect(
      (
        await testApp.request('/crmLeads/findMany', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie,
            ...origin,
          },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(403);

    // Repeated sign-in reuses the same account and user.
    const secondFlow = await startSignIn(testApp);
    const secondCallback = await finishSignIn(testApp, secondFlow, alice);
    expect(secondCallback.status).toBe(302);
    const secondCookie = sessionCookieOf(secondCallback);
    expect((await sessionUser(testApp, secondCookie))?.id).toBe(user!.id);
    const users = await connection.query
      .selectFrom('user')
      .select(['id'])
      .where('email', '=', alice.email)
      .execute();
    expect(users).toHaveLength(1);

    // An existing administrator keeps local password access and is never claimed by an email match.
    const adminBefore = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
    expect((await adminBefore.fetch('/users')).status).toBe(200);
    const takeoverFlow = await startSignIn(testApp);
    const takeover = await finishSignIn(testApp, takeoverFlow, {
      sub: 'not-the-admin',
      email: DEFAULT_ADMIN_CREDENTIALS.email,
      emailVerified: true,
      name: 'Impostor',
    });
    expect(takeover.status).toBe(302);
    expect(errorOf(takeover)).toBe('account_not_linked');
    const adminAccounts = await connection.query
      .selectFrom('account')
      .select(['providerId'])
      .where('userId', '=', adminBefore.user.id)
      .execute();
    expect(adminAccounts.some((row) => row.providerId === 'authentik')).toBe(
      false,
    );
    const adminAfter = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
    expect((await adminAfter.fetch('/users')).status).toBe(200);

    // Callback state, code and ID-token checks reject a forged or replayed return.
    const noState = await testApp.fetch(
      new Request(
        'http://localhost/main/api/auth/callback/authentik?code=code&state=unknown',
        { headers: { ...origin } },
      ),
    );
    expect(noState.status).toBe(302);
    expect(errorOf(noState)).toMatch(/^state_/u);
    const noSession = await sessionUser(testApp, cookieHeader(noState)).catch(
      () => null,
    );
    expect(noSession).toBeNull();

    const badCodeFlow = await startSignIn(testApp);
    const badCode = await finishSignIn(
      testApp,
      badCodeFlow,
      {
        ...alice,
        sub: 'bad-code-subject',
        email: 'bad-code@example.test',
      },
      { tamperCode: true },
    );
    expect(badCode.status).toBe(302);
    expect(errorOf(badCode)).toBeTruthy();
    expect(
      (
        await connection.query
          .selectFrom('user')
          .select(['id'])
          .where('email', '=', 'bad-code@example.test')
          .execute()
      ).length,
    ).toBe(0);

    const wrongNonceFlow = await startSignIn(testApp);
    fake.setTokenClaimsOverride({ nonce: 'wrong-nonce' });
    try {
      const wrongNonce = await finishSignIn(testApp, wrongNonceFlow, {
        ...alice,
        sub: 'wrong-nonce-subject',
        email: 'wrong-nonce@example.test',
      });
      expect(wrongNonce.status).toBe(302);
      expect(errorOf(wrongNonce)).toBeTruthy();
      expect(
        (
          await connection.query
            .selectFrom('user')
            .select(['id'])
            .where('email', '=', 'wrong-nonce@example.test')
            .execute()
        ).length,
      ).toBe(0);
    } finally {
      fake.setTokenClaimsOverride({});
    }

    // Re-enabling a disabled person restores their sign-in; their old session stays invalid.
    const service = app.container.resolve(userAdministrationServiceToken);
    await service.disable(user!.id);
    expect((await adminAfter.fetch('/users')).status).toBe(200);
    const afterDisable = await testApp.request('/crmLeads/findMany', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie,
        ...origin,
      },
      body: JSON.stringify({}),
    });
    expect(afterDisable.status).toBe(401);
    const disabledFlow = await startSignIn(testApp);
    const disabled = await finishSignIn(testApp, disabledFlow, alice);
    expect(disabled.status).toBe(302);
    expect(errorOf(disabled)?.toLowerCase()).toContain('account_disabled');
    expect(sessionCookieOf(disabled)).toBe('');
    expect(await sessionUser(testApp, cookie)).toBeNull();
    await service.enable(user!.id);
    const restoredFlow = await startSignIn(testApp);
    const restored = await finishSignIn(testApp, restoredFlow, alice);
    expect(restored.status).toBe(302);
    expect(restored.headers.get('location')).toBe('/main/');
    expect((await sessionUser(testApp, sessionCookieOf(restored)))?.id).toBe(
      user!.id,
    );

    // Signing out clears the local session and returns the provider end-session URL.
    const signedInCookie = sessionCookieOf(restored);
    expect(signedInCookie.length).toBeGreaterThan(0);
    const signOut = await testApp.request('/auth/sign-out', {
      ...jsonInit({}),
      headers: {
        'content-type': 'application/json',
        cookie: signedInCookie,
        ...origin,
      },
    });
    expect(signOut.status).toBe(200);
    const signOutBody = (await signOut.json()) as {
      success?: boolean;
      url?: string;
      redirect?: boolean;
    };
    expect(signOutBody.success).toBe(true);
    expect(signOutBody.redirect).toBe(true);
    expect(signOutBody.url).toBeTruthy();
    const endSession = new URL(signOutBody.url!);
    expect(`${endSession.origin}${endSession.pathname}`).toBe(
      `${fake.issuer}end-session/`,
    );
    expect(endSession.searchParams.get('id_token_hint')).toBeTruthy();
    expect(fake.requests.endSession).toHaveLength(0);
    const providerLogout = await fetch(signOutBody.url!, {
      redirect: 'manual',
    });
    expect(providerLogout.status).toBe(200);
    expect(fake.requests.endSession).toHaveLength(1);
    const afterSignOut = await testApp.request('/crmLeads/findMany', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: signedInCookie,
        ...origin,
      },
      body: JSON.stringify({}),
    });
    expect(afterSignOut.status).toBe(401);
    expect(await sessionUser(testApp, signedInCookie)).toBeNull();
  },
);
