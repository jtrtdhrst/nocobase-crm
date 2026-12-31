// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  AppConfig,
  buildVariablesManifest,
  defaultAppConfigs,
} from '@nocobase/app-server/config';
import auth from '../../server/config/auth.js';
import authentik, {
  AUTHENTIK_DEFAULT_ISSUER,
  AUTHENTIK_SCOPES,
  normalizeAuthentikIssuer,
  resolveAuthentikConfig,
} from '../../server/config/authentik.js';

const secret = 'synthetic-authentik-secret';
const clientId = 'synthetic-authentik-client';

async function loadConfig(env: Record<string, string> = {}) {
  const defaults = defaultAppConfigs({ auth, authentik });
  const config = new AppConfig();
  await config.loadAll();
  config.mergeDefaults(defaults({ env } as never));
  config.defineSections(defaults.sections!);
  return { config, defaults };
}

describe('Authentik OIDC configuration', () => {
  it('stays disabled without credentials and publishes no secret', async () => {
    const { config } = await loadConfig();
    await config.loadSectionEnvironment({});
    expect(await config.validate()).toEqual([]);
    expect(config.get('authentik')).toMatchObject({
      enabled: false,
      providerId: 'authentik',
      issuer: AUTHENTIK_DEFAULT_ISSUER,
      discoveryUrl: `${AUTHENTIK_DEFAULT_ISSUER.replace(/\/$/u, '')}/.well-known/openid-configuration`,
    });
    expect(config.publicValues()).toMatchObject({
      authentik: { enabled: false, name: 'Authentik' },
    });
    expect(JSON.stringify(config.publicValues())).not.toContain('clientSecret');
    expect(
      config
        .get<Array<{ id?: string }>>('auth.plugins')!
        .some((plugin) => plugin.id === 'generic-oauth'),
    ).toBe(false);
  });

  it('normalizes the issuer and derives discovery from it', () => {
    expect(
      normalizeAuthentikIssuer('https://id.example/application/o/crm'),
    ).toBe('https://id.example/application/o/crm/');
    expect(
      normalizeAuthentikIssuer('https://id.example/application/o/crm///'),
    ).toBe('https://id.example/application/o/crm/');
  });

  it('enables native Better Auth genericOAuth only when both env credentials exist', async () => {
    const env = {
      AUTH_AUTHENTIK_CLIENT_ID: clientId,
      AUTH_AUTHENTIK_CLIENT_SECRET: secret,
      AUTH_AUTHENTIK_ISSUER: 'https://id.example/application/o/crm/',
    };
    const { config } = await loadConfig(env);
    await config.loadSectionEnvironment(env);
    expect(await config.validate()).toEqual([]);
    const resolved =
      config.get<ReturnType<typeof resolveAuthentikConfig>>('authentik')!;
    expect(resolved).toMatchObject({
      enabled: true,
      issuer: 'https://id.example/application/o/crm/',
      discoveryUrl:
        'https://id.example/application/o/crm/.well-known/openid-configuration',
      clientId,
      clientSecret: secret,
    });
    expect(config.publicValues()).toMatchObject({
      authentik: { enabled: true, name: 'Authentik' },
    });
    expect(JSON.stringify(config.publicValues())).not.toContain(secret);
    expect(JSON.stringify(config.publicValues())).not.toContain(clientId);

    const plugins = config.get<
      Array<{
        id?: string;
        options?: { config?: Array<Record<string, unknown>> };
      }>
    >('auth.plugins')!;
    const generic = plugins.find((plugin) => plugin.id === 'generic-oauth');
    expect(generic?.options?.config).toEqual([
      expect.objectContaining({
        providerId: 'authentik',
        name: 'Authentik',
        discoveryUrl:
          'https://id.example/application/o/crm/.well-known/openid-configuration',
        clientId,
        clientSecret: secret,
        scopes: [...AUTHENTIK_SCOPES],
        requireIdTokenVerification: true,
        disableSignUp: false,
      }),
    ]);
    expect(
      config.get<{
        account?: { accountLinking?: { disableImplicitLinking?: boolean } };
      }>('auth').account?.accountLinking?.disableImplicitLinking,
    ).toBe(true);
    expect(
      config.get<{ emailAndPassword?: { enabled?: boolean } }>('auth')
        .emailAndPassword?.enabled,
    ).toBe(true);

    const variables = buildVariablesManifest({
      app: { name: 'synthetic' },
      variables: config.environmentVariableMappings(),
      defaults: config.layers().defaults,
    }).variables;
    const names = variables.map((variable) => variable.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'AUTH_AUTHENTIK_CLIENT_ID',
        'AUTH_AUTHENTIK_CLIENT_SECRET',
        'AUTH_AUTHENTIK_ISSUER',
      ]),
    );
    expect(
      variables.find(
        (variable) => variable.name === 'AUTH_AUTHENTIK_CLIENT_SECRET',
      ),
    ).toMatchObject({ secret: true, required: false });
    expect(
      variables.find(
        (variable) => variable.name === 'AUTH_AUTHENTIK_CLIENT_ID',
      ),
    ).toMatchObject({ secret: false, required: false });
  });

  it('refuses a partial credential pair and a non-normalized issuer', async () => {
    const partial = await loadConfig({ AUTH_AUTHENTIK_CLIENT_ID: clientId });
    await partial.config.loadSectionEnvironment({
      AUTH_AUTHENTIK_CLIENT_ID: clientId,
    });
    const partialIssues = await partial.config.validate();
    expect(partialIssues.some((issue) => issue.level === 'error')).toBe(true);

    const rawIssuer = resolveAuthentikConfig({
      AUTH_AUTHENTIK_ISSUER: 'https://id.example/application/o/crm',
    });
    expect(rawIssuer.issuer).toBe('https://id.example/application/o/crm/');
  });
});
