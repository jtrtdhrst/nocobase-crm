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
import { listAllCrmRows } from '../../client/pages/crm/model.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const namespace = packageMetadata.name;
const namespaces = { [namespace]: locales };

let permissions: AuthorizationSnapshot = {
  unrestricted: true,
  permissions: [],
};

const companies = [
  {
    id: 'company-1',
    name: 'Acme Sp. z o.o.',
    industry: 'Construction',
    phone: '+48 500 100 200',
    nip: '1000000006',
  },
  {
    id: 'company-2',
    name: 'Beta Studio',
    industry: 'Software',
    phone: '+48 500 300 400',
    nip: '',
  },
];

const contactRows = [
  {
    id: 'contact-1',
    companyId: 'company-1',
    firstName: 'Ala',
    lastName: 'First',
    email: 'ala@acme.test',
  },
];

const reviewRows = [
  {
    id: 'review-1',
    companyId: 'company-1',
    companyName: 'Acme Sp. z o.o.',
    legacyEmail: 'old@acme.test',
    status: 'assigned',
    resolutionContactId: 'contact-1',
    resolvedAt: '2026-12-01T10:00:00.000Z',
    decisionNote: 'Moved to the person who owns the mailbox',
  },
];

let companiesAnswer: unknown = { data: companies };

const calls: ApiCall[] = [];

function normalizePath(path: string): string {
  return path.replace(/^\//u, '');
}

const api = vi.fn((call: ApiCall) => {
  calls.push(call);
  const path = normalizePath(call.path);
  if (path === 'authorization/permissions') return { data: permissions };
  if (path === 'crmCompanies/findMany') return companiesAnswer;
  if (path === 'crmContacts/findMany') return { data: contactRows };
  if (path === 'crmCompanyEmailMigrationReview/list') {
    return { data: reviewRows };
  }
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

describe('companies list', () => {
  beforeEach(() => {
    calls.length = 0;
    permissions = { unrestricted: true, permissions: [] };
    companiesAnswer = { data: companies };
    api.mockClear();
  });

  it('shows the company rows and narrows them with the search box', async () => {
    await renderPage();
    expect(await screen.findByText('Beta Studio')).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: 'Acme Sp. z o.o.' }).length,
    ).toBeGreaterThan(0);

    await userEvent.type(screen.getByLabelText('Search companies'), 'beta');
    await waitFor(() =>
      expect(
        screen.queryAllByRole('link', { name: 'Acme Sp. z o.o.' }),
      ).toHaveLength(0),
    );
    expect(screen.getByText('Beta Studio')).toBeInTheDocument();
  });

  it('reports a failed list and reloads it from the retry action', async () => {
    companiesAnswer = new Response(null, { status: 500 });
    await renderPage();
    expect(await screen.findByText('Unable to load list')).toBeInTheDocument();

    companiesAnswer = { data: companies };
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Beta Studio')).toBeInTheDocument();
  });

  it('never offers a company email in the list or the create form', async () => {
    await renderPage();
    await screen.findByText('Beta Studio');
    expect(
      screen.queryByRole('columnheader', { name: 'Email' }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New company' }));
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  });

  it('loads all repository rows in bounded pages', async () => {
    const offsets: number[] = [];
    const pageApi = {
      request: vi.fn(async ({ body }: { body?: string }) => {
        const input = JSON.parse(body ?? '{}') as { offset?: number };
        const offset = input.offset ?? 0;
        offsets.push(offset);
        const data =
          offset === 0
            ? Array.from({ length: 100 }, (_, index) => ({
                id: `contact-${index + 1}`,
              }))
            : [{ id: 'contact-101' }];
        return { data };
      }),
    };

    const rows = await listAllCrmRows<{ id: string }>(
      pageApi as never,
      'crmContacts',
    );

    expect(offsets).toEqual([0, 100]);
    expect(rows).toHaveLength(101);
    expect(rows.at(-1)?.id).toBe('contact-101');
  });
});

describe('legacy company email queue', () => {
  beforeEach(() => {
    calls.length = 0;
    companiesAnswer = { data: companies };
    api.mockClear();
  });

  it('is hidden, and reads nothing, without the migration permission', async () => {
    permissions = { unrestricted: false, permissions: [] };
    await renderPage();
    await screen.findByText('Beta Studio');
    expect(screen.queryByText('Legacy company emails')).not.toBeInTheDocument();
    expect(callsTo('crmCompanyEmailMigrationReview/list')).toHaveLength(0);
  });

  it('shows the decision trail when the migration permission is granted', async () => {
    permissions = {
      unrestricted: false,
      permissions: [
        {
          resource: { type: 'composite', id: 'crm.companyEmailMigration' },
          actions: ['view', 'resolve'],
        },
      ],
    };
    await renderPage();
    expect(await screen.findByText('Legacy company emails')).toBeVisible();
    expect(await screen.findByText('old@acme.test')).toBeVisible();
    expect(screen.getByText('Ala First')).toBeVisible();
    expect(
      screen.getByText('Moved to the person who owns the mailbox'),
    ).toBeVisible();
    expect(callsTo('crmCompanyEmailMigrationReview/list')).toHaveLength(1);
  });
});
