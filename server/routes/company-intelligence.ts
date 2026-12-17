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
  dataResponse,
  defineApiRoutes,
  describeRoute,
} from '@nocobase/app-server/router';
import { databaseManagerToken, type DatabaseManager } from '@nocobase/db';
import { Hono } from 'hono';
import { z } from 'zod';

const IdParam = z.object({ id: z.string().trim().min(1).max(64) });

/**
 * Company intelligence tables are intentionally not exposed through generic
 * repository CRUD routes. The caller must first pass the existing CRM company
 * view policy; child rows are then read only for that verified company ID.
 */
export default defineApiRoutes(async (app: Application) => {
  const database: DatabaseManager = app.container.resolve(databaseManagerToken);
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
    '/crmCompanies/:id/intelligence',
    describeRoute({
      tags: ['CRM company intelligence'],
      summary: 'Read company intelligence available to the current CRM user',
      operationId: 'crmGetCompanyIntelligence',
      security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
      'x-agent-read-opt-out':
        'Company intelligence is part of the CRM company profile; agents read company data through the CRM company commands.',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    async (c) => {
      const { id } = IdParam.parse({ id: c.req.param('id') });
      const decision = await c.get('authz').authorize({
        resource: { type: 'composite', id: 'crm.companies' },
        action: 'view',
      });
      const policies = decision.conditions?.database as
        Record<string, unknown> | undefined;
      if (decision.effect === 'deny' || !policies?.crmCompanies) {
        throw new AuthorizationDeniedError(decision);
      }

      const visibleCompany = await database
        .repository('crmCompanies')
        .withPolicy(policies.crmCompanies as never)
        .findOne({
          filter: { id },
          select: (select) => select.fields('id', 'name'),
        });

      if (!visibleCompany) {
        throw new ApiError({
          status: 'NOT_FOUND',
          reason: 'CRM_COMPANY_NOT_FOUND',
          domain: 'crm',
          message: 'Company not found.',
        });
      }

      const [sourceSyncs, financialSnapshots, procurementEvents] =
        await Promise.all([
          database.repository('crmCompanySourceSyncs').findMany({
            filter: { companyId: id },
            sort: (sort) => sort.field('source').asc(),
            limit: 50,
          }),
          database.repository('crmCompanyFinancialSnapshots').findMany({
            filter: { companyId: id },
            sort: (sort) => [
              sort.field('financialYear').desc(),
              sort.field('fetchedAt').desc(),
            ],
            limit: 100,
          }),
          database.repository('crmCompanyProcurementEvents').findMany({
            filter: { companyId: id },
            sort: (sort) => [
              sort.field('publishedAt').desc(),
              sort.field('awardedAt').desc(),
            ],
            limit: 100,
          }),
        ]);

      return c.json({
        data: {
          company: visibleCompany,
          sourceSyncs,
          financialSnapshots,
          procurementEvents,
        },
      });
    },
  );

  return new Hono().route('/', router);
});
