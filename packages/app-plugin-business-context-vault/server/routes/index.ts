import {
  authenticationToken,
  type AuthEnv,
} from '@nocobase/app-plugin-authentication';
import {
  authorizationToken,
  type AuthorizationEnv,
} from '@nocobase/app-plugin-authorization';
import { settingsGuard } from '@nocobase/app-plugin-authorization/server/route-kit';
import { AuthorizationDeniedError } from '@nocobase/authorization/core';
import {
  ApiError,
  apiErrorHandler,
  apiErrorResponses,
  apiValidator,
  dataResponse,
  defineApiRoutes,
  describeRoute,
} from '@nocobase/app-server/router';
import { databaseManagerToken, type DatabaseManager } from '@nocobase/db';
import type { AuthorizationContext } from '@nocobase/app-plugin-authorization/server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  BUSINESS_CONTEXT_VAULT_SETTINGS_ID,
  BusinessContextVaultUnavailableError,
  businessContextVaultServiceToken,
} from '../tokens.js';

const CompanyParam = z.object({
  companyId: z.string().trim().min(1).max(64),
});

const ContextInput = z.strictObject({
  celeBiznesowe: z.string().max(8000).default(''),
  problemyBiznesowe: z.string().max(8000).default(''),
  potrzebyZakupowe: z.string().max(8000).default(''),
  obecneRozwiazania: z.string().max(8000).default(''),
  konkurencyjniDostawcy: z.string().max(8000).default(''),
  zakresBudzetu: z.string().max(8000).default(''),
  kryteriaZakupu: z.string().max(8000).default(''),
  procesDecyzyjny: z.string().max(8000).default(''),
  osobyDecyzyjne: z.string().max(8000).default(''),
  obiekcje: z.string().max(8000).default(''),
  historiaNegocjacji: z.string().max(8000).default(''),
  warunkiHandlowe: z.string().max(8000).default(''),
  warunkiUmowy: z.string().max(8000).default(''),
  notatkiWewnetrzne: z.string().max(8000).default(''),
  historiaRelacji: z.string().max(8000).default(''),
  nastepnyKrok: z.string().max(2000).default(''),
  dataNastepnegoKontaktu: z.string().max(64).default(''),
});

const EMPTY_CONTEXT = {
  celeBiznesowe: '',
  problemyBiznesowe: '',
  potrzebyZakupowe: '',
  obecneRozwiazania: '',
  konkurencyjniDostawcy: '',
  zakresBudzetu: '',
  kryteriaZakupu: '',
  procesDecyzyjny: '',
  osobyDecyzyjne: '',
  obiekcje: '',
  historiaNegocjacji: '',
  warunkiHandlowe: '',
  warunkiUmowy: '',
  notatkiWewnetrzne: '',
  historiaRelacji: '',
  nastepnyKrok: '',
  dataNastepnegoKontaktu: '',
} as const;

export const apiRoutes = defineApiRoutes(({ container }) => {
  const router = new Hono<AuthEnv & AuthorizationEnv>();
  const authentication = container.resolve(authenticationToken);
  const authorization = container.resolve(authorizationToken);
  const database = container.resolve(databaseManagerToken);
  const vault = () => container.resolve(businessContextVaultServiceToken);

  router.onError(apiErrorHandler);
  router.use(
    '/businessContextVault/*',
    bodyLimit({ maxSize: 160 * 1024 }),
    authentication.required(),
    authorization.middleware(),
  );

async function requireCompanyAccess(
  authorization: AuthorizationContext,
  database: DatabaseManager,
  companyId: string,
  action: 'view' | 'edit',
): Promise<void> {
  const decision = await authorization.authorize({
    resource: { type: 'composite', id: 'crm.companies' },
    action,
  });
  const policies = decision.conditions?.database as
    | Record<string, unknown>
    | undefined;
  if (decision.effect === 'deny' || !policies?.crmCompanies) {
    throw new AuthorizationDeniedError(decision as never);
  }
  const company = await database
    .repository('crmCompanies')
    .withPolicy(policies.crmCompanies as never)
    .findOne({ filter: { id: companyId }, fields: ['id'] });
  if (!company) {
    throw new ApiError({
      status: 'NOT_FOUND',
      reason: 'CRM_COMPANY_NOT_FOUND',
      domain: 'businessContextVault',
      message: 'Company not found.',
    });
  }
}


  const mapVaultError = (error: unknown): never => {
    if (error instanceof BusinessContextVaultUnavailableError) {
      throw new ApiError({
        status: 'UNAVAILABLE',
        reason: 'BUSINESS_CONTEXT_VAULT_UNAVAILABLE',
        domain: 'businessContextVault',
        message: 'Encrypted company context is temporarily unavailable.',
      });
    }
    throw error;
  };

  router.get(
    '/businessContextVault/companies/:companyId',
    settingsGuard(BUSINESS_CONTEXT_VAULT_SETTINGS_ID, 'read'),
    describeRoute({
      tags: ['Business context vault'],
      summary: 'Read authorized, decrypted context for one CRM company',
      operationId: 'businessContextVaultReadCompanyContext',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    apiValidator('param', CompanyParam),
    async (c) => {
      const { companyId } = c.req.valid('param');
      await requireCompanyAccess(c.get('authz'), database, companyId, 'view');
      const actorUserId = String(c.get('auth')?.user?.id ?? '');
      const correlationId = randomUUID();
      try {
        const context = await vault().read({
          companyId,
          actorUserId,
          correlationId,
        });
        return c.json({
          data: {
            companyId,
            context: context ?? EMPTY_CONTEXT,
            exists: context !== null,
            correlationId,
          },
        });
      } catch (error) {
        return mapVaultError(error);
      }
    },
  );

  router.put(
    '/businessContextVault/companies/:companyId',
    settingsGuard(BUSINESS_CONTEXT_VAULT_SETTINGS_ID, 'configure'),
    describeRoute({
      tags: ['Business context vault'],
      summary: 'Encrypt and store restricted context for one CRM company',
      operationId: 'businessContextVaultWriteCompanyContext',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    apiValidator('param', CompanyParam),
    apiValidator('json', ContextInput),
    async (c) => {
      const { companyId } = c.req.valid('param');
      await requireCompanyAccess(c.get('authz'), database, companyId, 'edit');
      const actorUserId = String(c.get('auth')?.user?.id ?? '');
      const correlationId = randomUUID();
      try {
        const result = await vault().write({
          companyId,
          actorUserId,
          correlationId,
          payload: c.req.valid('json'),
        });
        return c.json({ data: { companyId, ...result, correlationId } });
      } catch (error) {
        return mapVaultError(error);
      }
    },
  );

  router.post(
    '/businessContextVault/rotate-keys',
    settingsGuard(BUSINESS_CONTEXT_VAULT_SETTINGS_ID, 'configure'),
    describeRoute({
      tags: ['Business context vault'],
      summary: 'Re-wrap stored data-encryption keys with the active key',
      operationId: 'businessContextVaultRotateKeys',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    async (c) => {
      const actorUserId = String(c.get('auth')?.user?.id ?? '');
      try {
        const result = await vault().rotateKeys({
          actorUserId,
          correlationId: randomUUID(),
        });
        return c.json({ data: result });
      } catch (error) {
        return mapVaultError(error);
      }
    },
  );

  return new Hono().route('/', router);
});

const routes = [apiRoutes] as const;
export default routes;
