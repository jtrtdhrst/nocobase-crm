import { apiClientToken } from '@nocobase/app-client';
import {
  AuthenticationProvider,
  authenticationClientToken,
} from '@nocobase/app-plugin-authentication/client';
import {
  AuthorizationClient,
  authorizationClientToken,
  type AuthorizationSnapshot,
} from '@nocobase/app-plugin-authorization/client';
import {
  answerApi,
  renderWithApp,
  type ApiCall,
} from '@nocobase/app-testing/client';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import CrmCompaniesPage from '../../client/pages/crm/companies.js';
import {
  EMPTY_COMPANY_FORM,
  companyCreatePayload,
  companyUpdatePayload,
} from '../../client/pages/crm/company-form.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const namespace = packageMetadata.name;
const namespaces = { [namespace]: locales };

const permissions: AuthorizationSnapshot = {
  unrestricted: true,
  permissions: [],
};

const calls: ApiCall[] = [];
let lookupAnswer: unknown = { data: { kind: 'notFound' } };
const pendingLookups: Array<Promise<unknown>> = [];

function normalizePath(path: string): string {
  return path.replace(/^\//u, '');
}

const api = vi.fn((call: ApiCall) => {
  calls.push(call);
  const path = normalizePath(call.path);
  if (path === 'authorization/permissions') return { data: permissions };
  if (path === 'crmCompanies/findMany') return { data: [] };
  if (path === 'crmCompanies/lookupVat') {
    return pendingLookups.length ? pendingLookups.shift() : lookupAnswer;
  }
  if (path === 'crmCompanies/create') return { data: { id: 'company-1' } };
  return new Response(null, { status: 404 });
});

function callsTo(path: string): ApiCall[] {
  return calls.filter((call) => normalizePath(call.path) === path);
}

async function renderPage() {
  return renderWithApp(
    <AuthenticationProvider>
      <CrmCompaniesPage />
    </AuthenticationProvider>,
    {
      namespace,
      namespaces,
      fetch: answerApi(api),
      services: (app) => {
        app.container.instance(authenticationClientToken, {
          getSession: async () => ({ data: null }),
        });
        app.container.singleton(
          authorizationClientToken,
          (resolver) =>
            new AuthorizationClient(resolver.resolve(apiClientToken)),
        );
      },
    },
  );
}

async function openCreate(): Promise<void> {
  await userEvent.click(
    await screen.findByRole('button', { name: 'New company' }),
  );
}

describe('company NIP form', () => {
  beforeEach(() => {
    calls.length = 0;
    pendingLookups.length = 0;
    lookupAnswer = { data: { kind: 'notFound' } };
    api.mockClear();
  });

  it('blocks the create submit for an invalid NIP with an error at the field', async () => {
    await renderPage();
    await openCreate();

    await userEvent.type(screen.getByLabelText('NIP'), '1234567890');
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid NIP');
    expect(callsTo('crmCompanies/create')).toHaveLength(0);
  });

  it('fills only what the registry returned and never the CRM address', async () => {
    lookupAnswer = {
      data: {
        kind: 'found',
        subject: {
          name: 'Acme SA',
          regon: '1234567890',
          workingAddress: 'ul. Testowa 1',
        },
      },
    };
    await renderPage();
    await openCreate();

    // A field the user already edited must survive the lookup answer.
    await userEvent.type(screen.getByLabelText('KRS'), '999');
    await userEvent.type(screen.getByLabelText('NIP'), '1000000006');
    await userEvent.tab();

    await waitFor(() =>
      expect(screen.getByLabelText('REGON')).toHaveValue('1234567890'),
    );
    expect(screen.getByLabelText('Name')).toHaveValue('Acme SA');
    expect(screen.getByLabelText('KRS')).toHaveValue('999');
    // The registry working address has its own field; it is not the CRM address.
    expect(screen.getByLabelText('Working address')).toHaveValue(
      'ul. Testowa 1',
    );
    expect(screen.getByLabelText('Address')).toHaveValue('');
  });

  it('keeps a field the user typed before the lookup started', async () => {
    lookupAnswer = {
      data: {
        kind: 'found',
        subject: { name: 'Acme SA', regon: '1234567890' },
      },
    };
    await renderPage();
    await openCreate();

    await userEvent.type(screen.getByLabelText('Name'), 'My own name');
    await userEvent.type(screen.getByLabelText('NIP'), '1000000006');
    await userEvent.tab();

    await waitFor(() =>
      expect(screen.getByLabelText('REGON')).toHaveValue('1234567890'),
    );
    expect(screen.getByLabelText('Name')).toHaveValue('My own name');
  });

  it('keeps the newest answer when an older lookup answers late', async () => {
    const older = Promise.withResolvers<unknown>();
    const newer = Promise.withResolvers<unknown>();
    pendingLookups.push(older.promise, newer.promise);
    await renderPage();
    await openCreate();

    const nip = screen.getByLabelText('NIP');
    await userEvent.type(nip, '1000000006');
    await userEvent.tab();
    await waitFor(() =>
      expect(callsTo('crmCompanies/lookupVat')).toHaveLength(1),
    );

    await userEvent.clear(nip);
    await userEvent.type(nip, '0100000011');
    await userEvent.tab();
    await waitFor(() =>
      expect(callsTo('crmCompanies/lookupVat')).toHaveLength(2),
    );

    newer.resolve({ data: { kind: 'found', subject: { name: 'Newest' } } });
    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveValue('Newest'),
    );

    older.resolve({ data: { kind: 'found', subject: { name: 'Older' } } });
    await waitFor(() =>
      expect(callsTo('crmCompanies/lookupVat')).toHaveLength(2),
    );
    expect(screen.getByLabelText('Name')).toHaveValue('Newest');
  });
});

describe('company payloads', () => {
  it('sends the required name but marks a preview-filled name as registry data', () => {
    const payload = companyCreatePayload(
      {
        ...EMPTY_COMPANY_FORM,
        name: 'Acme',
        nip: '100-000-00-06',
        regon: '1234567890',
      },
      new Set(['nip']),
    );
    // The name satisfies the create contract but was not typed by the user,
    // so the server must not record it as a manual entry. REGON is not sent
    // at all: the server's own lookup fills it after the save.
    expect(payload).toEqual({
      name: 'Acme',
      nip: '1000000006',
      registryFields: ['name'],
    });
  });

  it('does not mark a typed create name as registry data', () => {
    const payload = companyCreatePayload(
      { ...EMPTY_COMPANY_FORM, name: 'Typed', nip: '100-000-00-06' },
      new Set(['nip', 'name']),
    );
    expect(payload).toEqual({ name: 'Typed', nip: '1000000006' });
  });

  it('sends only edited fields on update and a cleared NIP as null', () => {
    const payload = companyUpdatePayload(
      {
        ...EMPTY_COMPANY_FORM,
        name: 'Ignored',
        nip: ' 100-000-00-06 ',
        phone: '',
      },
      new Set(['nip', 'phone']),
    );
    expect(payload).toEqual({ nip: '1000000006', phone: null });
  });

  it('sends nothing when the edit form is unchanged', () => {
    expect(companyUpdatePayload(EMPTY_COMPANY_FORM, new Set())).toBeNull();
  });
});
