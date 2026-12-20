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
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import ContactsPage from '../../client/pages/crm/contacts.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const namespace = packageMetadata.name;
const namespaces = { [namespace]: locales };

const permissions: AuthorizationSnapshot = {
  unrestricted: true,
  permissions: [],
};

interface ContactRow {
  id: string;
  companyId?: string | null;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  title?: string | null;
}

let contacts: ContactRow[] = [];
const companies = [
  { id: 'company-1', name: 'Acme Sp. z o.o.' },
  { id: 'company-2', name: 'Second Co.' },
];
const calls: ApiCall[] = [];
let createAnswer: () => unknown = () => ({ data: { id: 'created' } });

const api = vi.fn((call: ApiCall) => {
  calls.push(call);
  if (
    call.method === 'GET' &&
    call.path.includes('authorization/permissions')
  ) {
    return { data: permissions };
  }
  if (call.path === 'crmContacts/findMany') return { data: contacts };
  if (call.path === 'crmCompanies/findMany') return { data: companies };
  if (call.path === 'crmContacts/create') return createAnswer();
  if (call.path === 'crmContacts/updateOne') return { data: {} };
  return new Response(null, { status: 404 });
});

const getSession = vi.fn(async () => ({
  data: {
    user: { id: 'contacts-user', name: 'Contacts User' },
    session: { id: 'contacts-session' },
  },
}));

async function renderContacts(locale = 'en-US'): Promise<void> {
  await renderWithApp(
    <AuthenticationProvider>
      <Routes>
        <Route path='/crm/contacts' element={<ContactsPage />} />
      </Routes>
    </AuthenticationProvider>,
    {
      route: '/crm/contacts',
      locale,
      namespace,
      namespaces,
      fetch: answerApi(api),
      services: (app) => {
        app.container.instance(authenticationClientToken, {
          getSession,
        } as never);
        app.container.singleton(
          authorizationClientToken,
          (resolver) =>
            new AuthorizationClient(resolver.resolve(apiClientToken)),
        );
      },
    },
  );
}

function callsTo(path: string): ApiCall[] {
  return calls.filter((call) => call.path === path);
}

beforeEach(() => {
  api.mockClear();
  calls.length = 0;
  createAnswer = () => ({ data: { id: 'created' } });
  contacts = [
    {
      id: 'contact-1',
      companyId: 'company-1',
      firstName: 'Jan',
      lastName: 'Kowalski',
      email: 'jan@acme.test',
      phone: '+48 500 100 200',
      title: 'Director',
    },
    {
      id: 'contact-2',
      companyId: null,
      firstName: 'Anna',
      lastName: 'Nowak',
      email: 'anna@private.test',
      phone: null,
      title: null,
    },
  ];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('contacts page', () => {
  it('lists contacts, names their company and marks a person without one as an individual client', async () => {
    await renderContacts();
    expect(await screen.findByText('Jan Kowalski')).toBeVisible();
    expect(screen.getByText('Acme Sp. z o.o.')).toBeVisible();
    expect(screen.getByText('Anna Nowak')).toBeVisible();
    expect(screen.getByText('Individual client')).toBeVisible();
    // The person without a company is never shown as an empty company.
    expect(screen.queryByText('No company (private person)')).toBeNull();
  });

  it('searches across the person, company and contact data and clears the filters', async () => {
    const user = userEvent.setup();
    await renderContacts();
    await screen.findByText('Jan Kowalski');
    const search = screen.getByRole('searchbox', { name: /Search people/u });
    await user.type(search, 'second');
    await waitFor(() =>
      expect(screen.queryByText('Jan Kowalski')).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Anna Nowak')).not.toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Clear filters' }),
    ).toBeVisible();
    await user.clear(search);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Jan Kowalski')).toBeVisible();
  });

  it('filters by company, including the people without one', async () => {
    const user = userEvent.setup();
    await renderContacts();
    await screen.findByText('Jan Kowalski');
    await user.click(screen.getByRole('combobox', { name: 'Company' }));
    await user.click(
      await screen.findByRole('option', { name: 'Acme Sp. z o.o.' }),
    );
    expect(screen.getByText('Jan Kowalski')).toBeVisible();
    expect(screen.queryByText('Anna Nowak')).not.toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Company' }));
    await user.click(
      await screen.findByRole('option', { name: 'Individual client' }),
    );
    expect(screen.getByText('Anna Nowak')).toBeVisible();
    expect(screen.queryByText('Jan Kowalski')).not.toBeInTheDocument();
  });

  it('validates the create form and sends the trimmed fields once', async () => {
    const user = userEvent.setup();
    await renderContacts();
    await screen.findByText('Jan Kowalski');
    await user.click(screen.getByRole('button', { name: 'New contact' }));
    const dialog = screen.getByRole('dialog', { name: 'New contact' });
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(within(dialog).getAllByText('This field is required.')).toHaveLength(
      2,
    );
    await user.type(within(dialog).getByLabelText(/First name/u), '  Ewa ');
    await user.type(within(dialog).getByLabelText(/Last name/u), ' Zielinska ');
    await user.type(within(dialog).getByLabelText('Email'), 'not-an-email');
    expect(within(dialog).getByLabelText(/Email/u)).toHaveValue('not-an-email');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(
      await within(dialog).findByText('Enter a valid email address.'),
    ).toBeVisible();
    expect(callsTo('crmContacts/create')).toHaveLength(0);

    await user.clear(within(dialog).getByLabelText('Email'));
    await user.type(within(dialog).getByLabelText('Email'), 'ewa@example.test');
    await user.click(within(dialog).getByRole('combobox', { name: 'Company' }));
    await user.click(await screen.findByRole('option', { name: 'Second Co.' }));
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(callsTo('crmContacts/create')).toHaveLength(1));
    expect(callsTo('crmContacts/create')[0]?.json).toEqual({
      firstName: 'Ewa',
      lastName: 'Zielinska',
      email: 'ewa@example.test',
      companyId: 'company-2',
    });
  });

  it('changes a contact company without touching the email and clears a company with null', async () => {
    const user = userEvent.setup();
    await renderContacts();
    await screen.findByText('Jan Kowalski');
    await user.click(
      screen.getByRole('button', { name: 'Actions for Jan Kowalski' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit contact' });
    expect(within(dialog).getByLabelText('Email')).toHaveValue('jan@acme.test');
    await user.click(within(dialog).getByRole('combobox', { name: 'Company' }));
    await user.click(await screen.findByRole('option', { name: 'Second Co.' }));
    expect(within(dialog).getByLabelText('Email')).toHaveValue('jan@acme.test');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(callsTo('crmContacts/updateOne')).toHaveLength(1),
    );
    expect(callsTo('crmContacts/updateOne')[0]?.json).toEqual({
      filter: { id: 'contact-1' },
      values: {
        firstName: 'Jan',
        lastName: 'Kowalski',
        email: 'jan@acme.test',
        phone: '+48 500 100 200',
        title: 'Director',
        companyId: 'company-2',
      },
    });

    await user.click(
      screen.getByRole('button', { name: 'Actions for Jan Kowalski' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const secondDialog = screen.getByRole('dialog', { name: 'Edit contact' });
    await user.click(
      within(secondDialog).getByRole('combobox', { name: 'Company' }),
    );
    await user.click(
      await screen.findByRole('option', {
        name: 'No company (private person)',
      }),
    );
    expect(within(secondDialog).getByLabelText('Email')).toHaveValue(
      'jan@acme.test',
    );
    await user.click(
      within(secondDialog).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() =>
      expect(callsTo('crmContacts/updateOne')).toHaveLength(2),
    );
    expect(callsTo('crmContacts/updateOne')[1]?.json).toMatchObject({
      values: { companyId: null, email: 'jan@acme.test' },
    });
  });

  it('keeps the dialog open and explains a failed request', async () => {
    const user = userEvent.setup();
    createAnswer = () => new Response(null, { status: 500 });
    await renderContacts();
    await screen.findByText('Jan Kowalski');
    await user.click(screen.getByRole('button', { name: 'New contact' }));
    const dialog = screen.getByRole('dialog', { name: 'New contact' });
    await user.type(within(dialog).getByLabelText(/First name/u), 'Ewa');
    await user.type(within(dialog).getByLabelText(/Last name/u), 'Zielinska');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(
      await within(dialog).findByText(
        'The contact could not be created. Please try again.',
      ),
    ).toBeVisible();
    expect(dialog).toBeVisible();
  });

  it('pages the list and keeps the page in the URL', async () => {
    const user = userEvent.setup();
    contacts = Array.from({ length: 12 }, (_, index) => ({
      id: `contact-${index + 1}`,
      companyId: null,
      firstName: `Person ${index + 1}`,
      lastName: 'Test',
    }));
    await renderContacts();
    expect(await screen.findByText('Person 1 Test')).toBeVisible();
    expect(screen.queryByText('Person 11 Test')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Go to next page' }));
    expect(await screen.findByText('Person 11 Test')).toBeVisible();
    expect(screen.queryByText('Person 1 Test')).not.toBeInTheDocument();
  });

  it('sorts from a column header', async () => {
    const user = userEvent.setup();
    await renderContacts();
    await screen.findByText('Jan Kowalski');
    await user.click(screen.getByRole('button', { name: 'Name' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Asc' }));
    const [, firstRow] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(firstRow).getByText('Anna Nowak')).toBeVisible();
  });

  it('uses complete Polish copy for the list and its controls', async () => {
    await renderContacts('pl-PL');
    expect(
      await screen.findByRole('heading', { name: 'Kontakty' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Nowy kontakt' })).toBeVisible();
    expect(
      screen.getByRole('searchbox', { name: /Szukaj osoby/u }),
    ).toBeVisible();
    expect(screen.getByText('Klient indywidualny')).toBeVisible();
    expect(screen.getByText('Wierszy na stronę')).toBeVisible();
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument();
  });

  it('renders phone cards with the row actions as a touch menu', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const user = userEvent.setup();
    await renderContacts();
    expect(await screen.findByText('Jan Kowalski')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Actions for Jan Kowalski' }),
    ).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Actions for Jan Kowalski' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'View' }));
    const dialog = screen.getByRole('dialog', { name: 'Jan Kowalski' });
    expect(within(dialog).getByText('jan@acme.test')).toBeVisible();
    expect(
      within(dialog).getByRole('button', { name: 'Open Customer 360' }),
    ).toHaveAttribute('href', '/crm/customers/contact/contact-1');
  });
});
