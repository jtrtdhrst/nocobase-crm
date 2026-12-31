import {
  defineAppConfig,
  envString,
  type EnvMap,
  type AppConfigFactory,
} from '@nocobase/app-server/config';

/** The Better Auth genericOAuth provider id, and the id the sign-in page uses. */
export const AUTHENTIK_PROVIDER_ID = 'authentik';
/** The provider's display name in the sign-in page and the configured-provider list. */
export const AUTHENTIK_NAME = 'Authentik';
/**
 * The Authentik application slug this application expects. The identity provider administrator creates the
 * Authentik application under this slug, or sets AUTH_AUTHENTIK_ISSUER to its actual issuer.
 */
export const AUTHENTIK_APPLICATION_SLUG = 'nocobase-crm';
export const AUTHENTIK_DEFAULT_ISSUER = `https://authentik.kompaszbiorek.pl/application/o/${AUTHENTIK_APPLICATION_SLUG}/`;

export const AUTHENTIK_SCOPES = ['openid', 'email', 'profile'] as const;

export interface AuthentikConfig {
  /** Sign-in is offered only when both the client id and the client secret are configured. */
  readonly enabled: boolean;
  readonly providerId: string;
  readonly name: string;
  /** The exact Authentik issuer; discovery and ID-token issuer verification rely on it. */
  readonly issuer: string;
  /** Always derived from the issuer so the two cannot drift apart. */
  readonly discoveryUrl: string;
  readonly clientId: string | null;
  readonly clientSecret: string | null;
}

function trimmed(value: string | undefined): string | undefined {
  const result = value?.trim();
  return result ? result : undefined;
}

/** Keeps the issuer's path and normalizes one trailing slash, matching Authentik's discovery convention. */
export function normalizeAuthentikIssuer(value: string): string {
  const trimmedValue = value.trim();
  try {
    const url = new URL(trimmedValue);
    const path = url.pathname.replace(/\/+$/u, '');
    return `${url.origin}${path}/`;
  } catch {
    return trimmedValue;
  }
}

export function authentikDiscoveryUrl(issuer: string): string {
  return `${issuer.replace(/\/+$/u, '')}/.well-known/openid-configuration`;
}

/** Reads the deployment environment once for both the public settings section and the Better Auth plugin. */
export function resolveAuthentikConfig(
  env: EnvMap | undefined,
): AuthentikConfig {
  const values = env ?? {};
  const clientId = trimmed(values.AUTH_AUTHENTIK_CLIENT_ID) ?? null;
  const clientSecret = trimmed(values.AUTH_AUTHENTIK_CLIENT_SECRET) ?? null;
  const issuer = normalizeAuthentikIssuer(
    trimmed(values.AUTH_AUTHENTIK_ISSUER) ?? AUTHENTIK_DEFAULT_ISSUER,
  );
  return {
    enabled: Boolean(clientId && clientSecret),
    providerId: AUTHENTIK_PROVIDER_ID,
    name: AUTHENTIK_NAME,
    issuer,
    discoveryUrl: authentikDiscoveryUrl(issuer),
    clientId,
    clientSecret,
  };
}

function isHttpUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.username === '' &&
      url.password === '' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
}

const authentik: AppConfigFactory<AuthentikConfig> = defineAppConfig({
  env: {
    AUTH_AUTHENTIK_CLIENT_ID: envString('clientId', {
      required: false,
      description: 'Authentik OIDC provider client ID.',
    }),
    AUTH_AUTHENTIK_CLIENT_SECRET: envString('clientSecret', {
      required: false,
      secret: true,
      description: 'Authentik OIDC provider client secret.',
    }),
    AUTH_AUTHENTIK_ISSUER: envString('issuer', {
      required: false,
      description:
        'Authentik OIDC issuer, such as https://authentik.kompaszbiorek.pl/application/o/nocobase-crm/.',
    }),
  },
  defaults: (runtime) => resolveAuthentikConfig(runtime.env),
  public: ['enabled', 'name'],
  secret: ['clientSecret'],
  validate(value, context) {
    for (const field of ['clientId', 'clientSecret'] as const) {
      const configured = value[field];
      if (configured !== null && typeof configured !== 'string') {
        context.error(field, 'must be a string when set.');
      }
    }
    const hasClientId =
      typeof value.clientId === 'string' && value.clientId.trim() !== '';
    const hasClientSecret =
      typeof value.clientSecret === 'string' &&
      value.clientSecret.trim() !== '';
    if (hasClientId !== hasClientSecret) {
      context.error(
        hasClientId ? 'clientSecret' : 'clientId',
        'Both AUTH_AUTHENTIK_CLIENT_ID and AUTH_AUTHENTIK_CLIENT_SECRET are required to enable Authentik sign-in.',
      );
    }
    if (value.enabled !== (hasClientId && hasClientSecret)) {
      context.error(
        'enabled',
        'Authentik sign-in is configured only through the AUTH_AUTHENTIK_CLIENT_ID and AUTH_AUTHENTIK_CLIENT_SECRET environment variables.',
      );
    }
    if (!isHttpUrl(value.issuer)) {
      context.error(
        'issuer',
        'must be an http(s) URL without credentials, query or hash.',
      );
      return;
    }
    const normalized = normalizeAuthentikIssuer(value.issuer);
    if (value.issuer !== normalized) {
      context.error(
        'issuer',
        `must be normalized as ${normalized} so discovery and ID-token issuer checks agree.`,
      );
    }
    if (value.discoveryUrl !== authentikDiscoveryUrl(value.issuer)) {
      context.error(
        'discoveryUrl',
        'is derived from the issuer; change AUTH_AUTHENTIK_ISSUER instead.',
      );
    }
  },
});

export default authentik;
