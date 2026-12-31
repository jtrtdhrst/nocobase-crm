import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer, type Server } from 'node:http';

export interface FakeOidcUser {
  readonly sub: string;
  readonly email: string;
  readonly emailVerified?: boolean;
  readonly name?: string;
}

export interface FakeOidcServerOptions {
  readonly path: string;
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface FakeOidcServer {
  readonly baseUrl: string;
  readonly issuer: string;
  readonly discoveryUrl: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly requests: {
    readonly authorize: URL[];
    readonly token: URL[];
    readonly endSession: URL[];
  };
  setNextUser(user: FakeOidcUser): void;
  setTokenClaimsOverride(claims: Readonly<Record<string, unknown>>): void;
  close(): Promise<void>;
}

interface AuthorizationRecord {
  readonly code: string;
  readonly user: FakeOidcUser;
  readonly redirectUri: string;
  readonly nonce: string;
  readonly codeChallenge: string;
  readonly scope: string;
  used: boolean;
}

const base64url = (value: string | Buffer): string =>
  Buffer.from(value).toString('base64url');

function json(
  response: import('node:http').ServerResponse,
  body: unknown,
  status = 200,
): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(body));
}

/**
 * A deterministic OpenID provider speaking the Authentik discovery, authorization, token, JWKS and end-session
 * endpoints. No real credential is involved; the signing key exists only in this test process.
 */
export async function startFakeOidcServer(
  options: FakeOidcServerOptions,
): Promise<FakeOidcServer> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const kid = 'fake-oidc-key';
  const publicJwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid,
    alg: 'RS256',
    use: 'sig',
  };
  let nextUser: FakeOidcUser = {
    sub: 'default-sub',
    email: 'default@example.test',
    emailVerified: true,
    name: 'Default Person',
  };
  let tokenClaimsOverride: Readonly<Record<string, unknown>> = {};
  const codes = new Map<string, AuthorizationRecord>();
  const authorizeRequests: URL[] = [];
  const tokenRequests: URL[] = [];
  const endSessionRequests: URL[] = [];

  let baseUrl = '';
  let issuer = '';

  const signIdToken = (claims: Record<string, unknown>): string => {
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
    const payload = base64url(JSON.stringify(claims));
    const signature = sign(
      'RSA-SHA256',
      Buffer.from(`${header}.${payload}`),
      privateKey,
    );
    return `${header}.${payload}.${base64url(signature)}`;
  };

  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', baseUrl || 'http://127.0.0.1');
    const path = url.pathname;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const bodyText = Buffer.concat(chunks).toString('utf8');

    if (path.endsWith('/.well-known/openid-configuration')) {
      return json(response, {
        issuer,
        authorization_endpoint: `${issuer}authorize/`,
        token_endpoint: `${issuer}token/`,
        userinfo_endpoint: `${issuer}userinfo/`,
        jwks_uri: `${issuer}jwks/`,
        end_session_endpoint: `${issuer}end-session/`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        scopes_supported: ['openid', 'email', 'profile'],
      });
    }
    if (path.replace(/\/+$/u, '') === `${options.path}jwks`) {
      return json(response, { keys: [publicJwk] });
    }
    if (path.replace(/\/+$/u, '') === `${options.path}authorize`) {
      authorizeRequests.push(url);
      const redirectUri = url.searchParams.get('redirect_uri') ?? '';
      const clientId = url.searchParams.get('client_id');
      const state = url.searchParams.get('state');
      const nonce = url.searchParams.get('nonce');
      const codeChallenge = url.searchParams.get('code_challenge');
      const scopes = (url.searchParams.get('scope') ?? '').split(' ');
      const valid =
        clientId === options.clientId &&
        url.searchParams.get('response_type') === 'code' &&
        redirectUri.includes('/api/auth/callback/authentik') &&
        Boolean(state) &&
        Boolean(nonce) &&
        url.searchParams.get('code_challenge_method') === 'S256' &&
        Boolean(codeChallenge) &&
        ['openid', 'email', 'profile'].every((scope) => scopes.includes(scope));
      if (!valid) {
        return json(
          response,
          {
            error: 'invalid_request',
            error_description: 'Bad OIDC authorization request.',
          },
          400,
        );
      }
      const code = `code-${randomUUID()}`;
      codes.set(code, {
        code,
        user: nextUser,
        redirectUri,
        nonce: nonce!,
        codeChallenge: codeChallenge!,
        // The provider's own copy of the requested scope; the authorization request already checked it.
        scope: url.searchParams.get('scope') ?? '',
        used: false,
      });
      const target = new URL(redirectUri);
      target.searchParams.set('code', code);
      target.searchParams.set('state', state!);
      response.statusCode = 302;
      response.setHeader('location', target.toString());
      return response.end();
    }
    if (
      path.replace(/\/+$/u, '') === `${options.path}token` &&
      request.method === 'POST'
    ) {
      tokenRequests.push(url);
      const form = new URLSearchParams(bodyText);
      const basic = request.headers.authorization?.match(/^Basic (.+)$/u)?.[1];
      let clientId = form.get('client_id');
      let clientSecret = form.get('client_secret');
      if (basic) {
        const decoded = Buffer.from(basic, 'base64').toString('utf8');
        [clientId, clientSecret] = decoded.split(':');
      }
      const code = form.get('code') ?? '';
      const record = codes.get(code);
      const codeVerifier = form.get('code_verifier') ?? '';
      const computedChallenge = base64url(
        createHash('sha256').update(codeVerifier).digest(),
      );
      if (
        clientId !== options.clientId ||
        clientSecret !== options.clientSecret
      ) {
        return json(response, { error: 'invalid_client' }, 401);
      }
      if (
        !record ||
        record.used ||
        record.redirectUri !== form.get('redirect_uri') ||
        record.codeChallenge !== computedChallenge
      ) {
        return json(response, { error: 'invalid_grant' }, 400);
      }
      record.used = true;
      const now = Math.floor(Date.now() / 1000);
      const idToken = signIdToken({
        iss: issuer,
        aud: options.clientId,
        sub: record.user.sub,
        email: record.user.email,
        email_verified: record.user.emailVerified ?? true,
        name: record.user.name ?? record.user.email,
        nonce: record.nonce,
        iat: now,
        exp: now + 3600,
        ...tokenClaimsOverride,
      });
      return json(response, {
        access_token: `access-${randomUUID()}`,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: `refresh-${randomUUID()}`,
        id_token: idToken,
        scope: record.scope,
      });
    }
    if (path.replace(/\/+$/u, '') === `${options.path}userinfo`) {
      return json(response, {
        sub: nextUser.sub,
        email: nextUser.email,
        email_verified: nextUser.emailVerified ?? true,
        name: nextUser.name ?? nextUser.email,
      });
    }
    if (path.replace(/\/+$/u, '') === `${options.path}end-session`) {
      endSessionRequests.push(url);
      response.statusCode = 200;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      return response.end('<html><body>Signed out</body></html>');
    }
    json(response, { error: 'not_found', path }, 404);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The fake OIDC server did not bind a port.');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
  issuer = `${baseUrl}${options.path}`;
  return {
    baseUrl,
    issuer,
    discoveryUrl: `${issuer.replace(/\/+$/u, '')}/.well-known/openid-configuration`,
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    requests: {
      authorize: authorizeRequests,
      token: tokenRequests,
      endSession: endSessionRequests,
    },
    setNextUser: (user) => {
      nextUser = user;
    },
    setTokenClaimsOverride: (claims) => {
      tokenClaimsOverride = claims;
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
