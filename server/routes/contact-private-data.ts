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
import { bodyLimit } from 'hono/body-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import {
  contactPrivateDataVaultToken,
} from '../providers/contact-private-data.js';
import {
  ContactPrivateDataVaultUnavailableError,
  type ContactPrivateData,
} from '../services/contact-private-data.js';

const ContactParam = z.object({
  contactId: z.string().trim().min(1).max(64),
});

function isValidPesel(value: string): boolean {
  if (!/^\d{11}$/.test(value)) return false;
  const weights = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const sum = weights.reduce(
    (total, weight, index) => total + weight * Number(value[index]),
    0,
  );
  return (10 - (sum % 10)) % 10 === Number(value[10]);
}

const EmptyData: ContactPrivateData = {
  pesel: '',
  dataUrodzenia: '',
  typDokumentuTozsamosci: '',
  numerDokumentuTozsamosci: '',
  numerPaszportu: '',
  adresPrywatny: '',
  telefonPrywatny: '',
  emailPrywatny: '',
  numerRachunkuBankowego: '',
  pozostaleIdentyfikatory: '',
};

const PrivateDataInput = z
  .strictObject({
    pesel: z.string().trim().max(11).default(''),
    dataUrodzenia: z.union([z.iso.date(), z.literal('')]).default(''),
    typDokumentuTozsamosci: z
      .enum(['', 'dowod_osobisty', 'paszport', 'karta_pobytu', 'inny'])
      .default(''),
    numerDokumentuTozsamosci: z.string().trim().max(64).default(''),
    numerPaszportu: z.string().trim().max(64).default(''),
    adresPrywatny: z.string().trim().max(1000).default(''),
    telefonPrywatny: z.string().trim().max(64).default(''),
    emailPrywatny: z.string().trim().max(255).default(''),
    numerRachunkuBankowego: z.string().trim().max(64).default(''),
    pozostaleIdentyfikatory: z.string().trim().max(2000).default(''),
  })
  .superRefine((value, context) => {
    if (value.pesel && !isValidPesel(value.pesel)) {
      context.addIssue({
        code: 'custom',
        message: 'Podaj prawidłowy numer PESEL.',
        path: ['pesel'],
      });
    }
    if (value.dataUrodzenia && !/^\d{4}-\d{2}-\d{2}$/.test(value.dataUrodzenia)) {
      context.addIssue({
        code: 'custom',
        message: 'Data urodzenia musi mieć format RRRR-MM-DD.',
        path: ['dataUrodzenia'],
      });
    }
    if (value.emailPrywatny && !z.string().email().safeParse(value.emailPrywatny).success) {
      context.addIssue({
        code: 'custom',
        message: 'Podaj prawidłowy prywatny adres e-mail.',
        path: ['emailPrywatny'],
      });
    }
  });

async function requireContactAccess(
  authorization: AuthorizationContext,
  database: DatabaseManager,
  contactId: string,
  action: 'view' | 'edit',
): Promise<void> {
  const decision = await authorization.authorize({
    resource: { type: 'composite', id: 'crm.contacts' },
    action,
  });
  const policies = decision.conditions?.database as
    | Record<string, unknown>
    | undefined;
  if (decision.effect === 'deny' || !policies?.crmContacts) {
    throw new AuthorizationDeniedError(decision as never);
  }
  const contact = await database
    .repository('crmContacts')
    .withPolicy(policies.crmContacts as never)
    .findOne({ filter: { id: contactId }, fields: ['id'] });
  if (!contact) {
    throw new ApiError({
      status: 'NOT_FOUND',
      reason: 'CRM_CONTACT_NOT_FOUND',
      domain: 'crm',
      message: 'Nie znaleziono kontaktu.',
    });
  }
}

function unavailable(error: unknown): never {
  if (error instanceof ContactPrivateDataVaultUnavailableError) {
    throw new ApiError({
      status: 'UNAVAILABLE',
      reason: 'CONTACT_PRIVATE_DATA_UNAVAILABLE',
      domain: 'crmPrivacy',
      message: 'Zaszyfrowane dane osobowe są chwilowo niedostępne.',
    });
  }
  throw new ApiError({
    status: 'UNAVAILABLE',
    reason: 'CONTACT_PRIVATE_DATA_UNAVAILABLE',
    domain: 'crmPrivacy',
    message: 'Nie udało się bezpiecznie obsłużyć danych osobowych.',
  });
}

export default defineApiRoutes((app: Application) => {
  const database = app.container.resolve(databaseManagerToken);
  const authentication = app.container.resolve(authenticationToken);
  const authorization = app.container.resolve(authorizationToken);
  const vault = () => app.container.resolve(contactPrivateDataVaultToken);
  const router = new Hono<AuthEnv & AuthorizationEnv>();

  router.onError(apiErrorHandler);
  router.use(
    '/crmContactPrivateData/*',
    bodyLimit({ maxSize: 64 * 1024 }),
    authentication.required(),
    authorization.middleware(),
  );

  router.get(
    '/crmContactPrivateData/contacts/:contactId',
    settingsGuard('crmContactPrivateData.access', 'read'),
    describeRoute({
      tags: ['CRM personal data protection'],
      summary: 'Read personal identifiers for an authorized CRM contact',
      operationId: 'crmContactPrivateDataRead',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    apiValidator('param', ContactParam),
    async (c) => {
      const { contactId } = c.req.valid('param');
      await requireContactAccess(c.get('authz'), database, contactId, 'view');
      const actorUserId = String(c.get('auth')?.user?.id ?? '');
      try {
        const data = await vault().read({
          contactId,
          actorUserId,
          correlationId: randomUUID(),
        });
        return c.json({ data: { contactId, values: data ?? EmptyData } });
      } catch (error) {
        return unavailable(error);
      }
    },
  );

  router.put(
    '/crmContactPrivateData/contacts/:contactId',
    settingsGuard('crmContactPrivateData.access', 'configure'),
    describeRoute({
      tags: ['CRM personal data protection'],
      summary: 'Encrypt and store personal identifiers for a CRM contact',
      operationId: 'crmContactPrivateDataWrite',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    apiValidator('param', ContactParam),
    apiValidator('json', PrivateDataInput),
    async (c) => {
      const { contactId } = c.req.valid('param');
      await requireContactAccess(c.get('authz'), database, contactId, 'edit');
      const actorUserId = String(c.get('auth')?.user?.id ?? '');
      try {
        const result = await vault().write({
          contactId,
          actorUserId,
          correlationId: randomUUID(),
          payload: c.req.valid('json'),
        });
        return c.json({ data: { contactId, ...result } });
      } catch (error) {
        return unavailable(error);
      }
    },
  );

  router.post(
    '/crmContactPrivateData/rotate-keys',
    settingsGuard('crmContactPrivateData.access', 'configure'),
    describeRoute({
      tags: ['CRM personal data protection'],
      summary: 'Re-wrap encrypted contact data keys with the active key',
      operationId: 'crmContactPrivateDataRotateKeys',
      responses: { 200: dataResponse(z.unknown()), ...apiErrorResponses },
    }),
    async (c) => {
      try {
        const result = await vault().rotateKeys({
          actorUserId: String(c.get('auth')?.user?.id ?? ''),
          correlationId: randomUUID(),
        });
        return c.json({ data: result });
      } catch (error) {
        return unavailable(error);
      }
    },
  );

  return new Hono().route('/', router);
});
