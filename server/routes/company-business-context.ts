import {
  authenticationToken,
  type AuthEnv,
} from '@nocobase/app-plugin-authentication';
import {
  authorizationToken,
  type AuthorizationEnv,
} from '@nocobase/app-plugin-authorization';
import { AuthorizationDeniedError } from '@nocobase/authorization/core';
import type { Application } from '@nocobase/app-server/application';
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
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const CompanyParam = z.object({
  companyId: z.string().trim().min(1).max(64),
});

const BusinessContextInput = z.strictObject({
  celeBiznesowe: z.string().max(8000).default(''),
  problemyBiznesowe: z.string().max(8000).default(''),
  potrzebyZakupowe: z.string().max(8000).default(''),
  obecneRozwiazania: z.string().max(8000).default(''),
  konkurencja: z.string().max(8000).default(''),
  zakresBudzetu: z.string().max(255).default(''),
  kryteriaZakupu: z.string().max(8000).default(''),
  strukturaDecyzyjna: z.string().max(8000).default(''),
  obiekcje: z.string().max(8000).default(''),
  historiaNegocjacji: z.string().max(8000).default(''),
  warunkiHandlowe: z.string().max(8000).default(''),
  warunkiUmowy: z.string().max(8000).default(''),
  historiaRelacji: z.string().max(8000).default(''),
  nastepnyKrok: z.string().max(2000).default(''),
  dataNastepnegoKontaktu: z.union([z.iso.date(), z.literal('')]).default(''),
});

const EMPTY_CONTEXT = {
  celeBiznesowe: '',
  problemyBiznesowe: '',
  potrzebyZakupowe: '',
  obecneRozwiazania: '',
  konkurencja: '',
  zakresBudzetu: '',
  kryteriaZakupu: '',
  strukturaDecyzyjna: '',
  obiekcje: '',
  historiaNegocjacji: '',
  warunkiHandlowe: '',
  warunkiUmowy: '',
  historiaRelacji: '',
  nastepnyKrok: '',
  dataNastepnegoKontaktu: '',
};

async function requireCompanyAccess(
  authorization: AuthorizationContext,
  database: DatabaseManager,
  companyId: string,
  action: 'view' | 'edit',
): Promise<{ businessContextPolicy: unknown }> {
  const decision = await authorization.authorize({
    resource: { type: 'composite', id: 'crm.companies' },
    action,
  });
  const policies = decision.conditions?.database as
    | Record<string, unknown>
    | undefined;
  if (
    decision.effect === 'deny' ||
    !policies?.crmCompanies ||
    !policies.crmCompanyBusinessContext
  ) {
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
      domain: 'crm',
      message: 'Nie znaleziono firmy.',
    });
  }
  return { businessContextPolicy: policies.crmCompanyBusinessContext };
}

export default defineApiRoutes((app: Application) => {
  const database = app.container.resolve(databaseManagerToken);
  const authentication = app.container.resolve(authenticationToken);
  const authorization = app.container.resolve(authorizationToken);
  const router = new Hono<AuthEnv & AuthorizationEnv>();

  router.onError(apiErrorHandler);
  router.use(
    '/crmCompanies/*',
    authentication.required(),
    authorization.middleware(),
  );

  router.get(
    '/crmCompanies/:companyId/businessContext',
    describeRoute({
      tags: ['CRM company business context'],
      summary: 'Read non-identifying business context for a CRM company',
      operationId: 'crmCompanyBusinessContextRead',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    apiValidator('param', CompanyParam),
    async (c) => {
      const { companyId } = c.req.valid('param');
      const { businessContextPolicy } = await requireCompanyAccess(
        c.get('authz'),
        database,
        companyId,
        'view',
      );
      const record = await database
        .repository('crmCompanyBusinessContext')
        .withPolicy(businessContextPolicy as never)
        .findOne({ filter: { companyId } });
      const values = record
        ? Object.fromEntries(
            Object.keys(EMPTY_CONTEXT).map((field) => [
              field,
              field === 'dataNastepnegoKontaktu'
                ? String((record as Record<string, unknown>)[field] ?? '').slice(0, 10)
                : (record as Record<string, unknown>)[field] ?? '',
            ]),
          )
        : EMPTY_CONTEXT;
      return c.json({ data: { companyId, values } });
    },
  );

  router.put(
    '/crmCompanies/:companyId/businessContext',
    describeRoute({
      tags: ['CRM company business context'],
      summary: 'Store non-identifying company business context in plaintext',
      operationId: 'crmCompanyBusinessContextWrite',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    apiValidator('param', CompanyParam),
    apiValidator('json', BusinessContextInput),
    async (c) => {
      const { companyId } = c.req.valid('param');
      const { businessContextPolicy } = await requireCompanyAccess(
        c.get('authz'),
        database,
        companyId,
        'edit',
      );
      const actorUserId = String(c.get('auth')?.user?.id ?? '');
      const input = c.req.valid('json');
      const values = {
        ...input,
        dataNastepnegoKontaktu: input.dataNastepnegoKontaktu || null,
      };
      const now = new Date();
      const repository = database
        .repository('crmCompanyBusinessContext')
        .withPolicy(businessContextPolicy as never);
      const current = await repository.findOne({ filter: { companyId } });
      if (current) {
        await repository.updateOne({
          filter: { companyId },
          values: { ...values, updatedBy: actorUserId, updatedAt: now },
        });
      } else {
        await repository.createOne({
          values: {
            id: randomUUID(),
            companyId,
            ...values,
            createdBy: actorUserId,
            updatedBy: actorUserId,
            createdAt: now,
            updatedAt: now,
          },
        });
      }
      return c.json({ data: { companyId, saved: true } });
    },
  );

  return new Hono().route('/', router);
});
