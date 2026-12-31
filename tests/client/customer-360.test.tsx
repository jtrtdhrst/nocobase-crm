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
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import { AttachmentDialog } from '../../client/pages/crm/customer-forms.js';
import Customer360Page from '../../client/pages/crm/customer-profile.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const namespace = packageMetadata.name;
const namespaces = { [namespace]: locales };

const permissions: AuthorizationSnapshot = {
  unrestricted: false,
  permissions: [
    {
      resource: { type: 'composite', id: 'crm.customers' },
      actions: ['view', 'create', 'edit', 'delete'],
    },
    {
      resource: { type: 'composite', id: 'crm.contacts' },
      actions: ['create'],
    },
    {
      resource: { type: 'composite', id: 'crm.leads' },
      actions: ['create'],
    },
    {
      resource: { type: 'composite', id: 'crm.projects' },
      actions: ['view', 'create'],
    },
  ],
};

let wonOpportunities: Array<Record<string, unknown>> = [];
let profileFailure: Response | null = null;
let contactProfileFailure: Response | null = null;
let projectsFailure: Response | null = null;
let projects: Array<Record<string, unknown>> = [];

const profile = {
  customer: {
    kind: 'company',
    id: 'company-1',
    label: 'Acme Sp. z o.o.',
    company: {
      id: 'company-1',
      name: 'Acme Sp. z o.o.',
      // A stale server value must never reach the company identity.
      email: 'office@acme.test',
      phone: '123',
    },
    contact: null,
    contacts: [
      {
        id: 'contact-1',
        companyId: 'company-1',
        firstName: 'Jan',
        lastName: 'Kowalski',
        title: 'Director',
        email: 'jan@acme.test',
      },
    ],
  },
  opportunities: [
    {
      id: 'opportunity-1',
      companyId: 'company-1',
      title: 'Acme renewal',
      amountCents: 1250000,
      currency: 'PLN',
      stage: 'qualified',
      statusChangedAt: '2026-12-16T10:00:00.000Z',
    },
  ],
  leads: [
    {
      id: 'lead-1',
      title: 'Acme inbound question',
      companyId: 'company-1',
      labels: ['EMAIL'],
    },
  ],
  tasks: [
    {
      id: 'task-1',
      subject: 'Call Acme',
      status: 'open',
      dueAt: '2026-12-18T09:00:00.000Z',
      statusChangedAt: '2026-12-16T09:00:00.000Z',
    },
  ],
  timeEntries: [],
  notes: [
    {
      id: 'note-decision',
      companyId: 'company-1',
      kind: 'decision',
      title: 'Renewal terms accepted',
      occurredAt: '2026-12-17T09:00:00.000Z',
    },
    {
      id: 'note-email',
      companyId: 'company-1',
      kind: 'email',
      title: 'Pricing question',
      address: 'jan@acme.test',
      direction: 'inbound',
      occurredAt: '2026-12-15T09:00:00.000Z',
    },
  ],
  matters: [
    {
      id: 'matter-1',
      matterNumber: 'MAT-1',
      clientCompanyId: 'company-1',
      title: 'Contract dispute',
      status: 'open',
      openedAt: '2026-12-14T09:00:00.000Z',
    },
  ],
  attachments: [
    {
      id: 'attachment-1',
      filename: 'contract.pdf',
      mimeType: 'application/pdf',
      size: 2048,
      createdAt: '2026-12-13T09:00:00.000Z',
      contentUrl: '/main/api/crmAttachments/attachment-1/content',
    },
  ],
  timeline: [
    {
      id: 'opportunity:opportunity-1:state',
      kind: 'opportunity.state',
      at: '2026-12-16T10:00:00.000Z',
      record: {
        type: 'opportunity',
        id: 'opportunity-1',
        label: 'Acme renewal',
      },
      detail: { stage: 'qualified', amountCents: 1250000, currency: 'PLN' },
    },
    {
      id: 'opportunity:opportunity-1:transition:1',
      kind: 'opportunity.stage',
      at: '2026-12-16T10:00:00.000Z',
      record: {
        type: 'opportunity',
        id: 'opportunity-1',
        label: 'Acme renewal',
      },
      detail: { from: 'new', to: 'qualified', transition: 'qualify' },
    },
    {
      id: 'note:note-decision',
      kind: 'note.decision',
      at: '2026-12-17T09:00:00.000Z',
      record: {
        type: 'note',
        id: 'note-decision',
        label: 'Renewal terms accepted',
      },
      detail: { noteKind: 'decision', title: 'Renewal terms accepted' },
    },
    {
      id: 'matter:matter-1:opened',
      kind: 'matter.opened',
      at: '2026-12-14T09:00:00.000Z',
      record: { type: 'matter', id: 'matter-1', label: 'Contract dispute' },
      detail: { status: 'open', reference: 'MAT-1' },
    },
  ],
  meta: { counts: {} },
};

const getSession = vi.fn(async () => ({
  data: {
    user: { id: 'customer-360-user', name: 'Customer 360 User' },
    session: { id: 'customer-360-session' },
  },
}));

const api = vi.fn((call: ApiCall) => {
  if (
    call.method === 'GET' &&
    call.path.includes('authorization/permissions')
  ) {
    return { data: permissions };
  }
  if (
    call.method === 'GET' &&
    call.path.includes('crmCustomers') &&
    call.path.endsWith('/360')
  ) {
    if (call.path.includes('/contact/')) {
      return contactProfileFailure ?? { data: profile };
    }
    return profileFailure ?? { data: profile };
  }
  if (call.method === 'GET' && call.path.endsWith('/wonOpportunities')) {
    return { data: wonOpportunities };
  }
  if (call.method === 'GET' && call.path.endsWith('crmProjects/list')) {
    return (
      projectsFailure ?? {
        data: { projects, opportunities: [], companies: [] },
      }
    );
  }
  return new Response(null, { status: 404 });
});

async function renderProfile(locale = 'en-US'): Promise<void> {
  await renderWithApp(
    <AuthenticationProvider>
      <Routes>
        <Route
          path='/crm/customers/:customerType/:customerId'
          element={<Customer360Page />}
        />
      </Routes>
    </AuthenticationProvider>,
    {
      route: '/crm/customers/company/company-1',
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

async function renderAttachmentDialog(locale = 'en-US'): Promise<void> {
  await renderWithApp(
    <AuthenticationProvider>
      <AttachmentDialog
        open
        onOpenChange={vi.fn()}
        customerKind='company'
        customerId='company-1'
        onUploaded={vi.fn(async () => undefined)}
      />
    </AuthenticationProvider>,
    {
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

describe('Customer 360 profile', () => {
  beforeEach(() => {
    api.mockClear();
    wonOpportunities = [];
    profileFailure = null;
    contactProfileFailure = null;
    projectsFailure = null;
    projects = [];
  });

  it('shows the identity, every relationship section and a linked timeline', async () => {
    await renderProfile();

    expect(
      await screen.findByRole('heading', { name: /Acme Sp\. z o\.o\./ }),
    ).toBeVisible();
    // The contact person is reachable as its own Client Identity profile.
    expect(screen.getByRole('link', { name: 'Jan Kowalski' })).toHaveAttribute(
      'href',
      '/crm/customers/contact/contact-1',
    );
    // A related opportunity opens its own module page.
    expect(screen.getByRole('link', { name: 'Acme renewal' })).toHaveAttribute(
      'href',
      '/crm/opportunities/opportunity-1/drawer',
    );
    // A supporting record opens the profile's own record drawer.
    expect(
      screen.getByRole('link', { name: 'Contract dispute' }),
    ).toHaveAttribute(
      'href',
      '/crm/customers/company/company-1/record/matter/matter-1',
    );
    expect(screen.getByRole('link', { name: 'contract.pdf' })).toHaveAttribute(
      'href',
      '/crm/customers/company/company-1/record/attachment/attachment-1',
    );
    expect(
      screen.getByRole('link', { name: 'Pricing question' }),
    ).toHaveAttribute(
      'href',
      '/crm/customers/company/company-1/record/note/note-email',
    );

    // The timeline mixes areas in one list and each entry describes its source.
    // Recent activity repeats the newest entries, so each text appears twice.
    for (const copy of [
      'Moved from New to Qualified',
      'Opportunity at stage Qualified',
      'Decision recorded',
      'Legal matter opened (Open)',
    ]) {
      expect(screen.getAllByText(copy)[0]).toBeVisible();
    }

    // The company identity carries people, never an organization email field.
    expect(screen.queryByText('office@acme.test')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Jan Kowalski' })).toBeVisible();
    expect(
      await screen.findByRole('button', { name: 'Create lead' }),
    ).toBeVisible();
    expect(
      await screen.findByRole('button', { name: 'Create project' }),
    ).toBeDisabled();
    expect(
      await screen.findByText(/Lead → Opportunity → Won → Project/),
    ).toBeVisible();
  });

  it.each([
    ['pl-PL', 'Firma i osoba kontaktowa', 'Dodaj notatkę'],
    ['zh-CN', '公司与联系人', '添加备注'],
  ])(
    'renders Customer 360 actions and form entry points in %s',
    async (locale, identity, addNote) => {
      await renderProfile(locale);
      expect(await screen.findByText(identity, { exact: true })).toBeVisible();
      expect(screen.getByRole('button', { name: addNote })).toBeVisible();
    },
  );

  it('offers a won opportunity when creating a project', async () => {
    wonOpportunities = [
      {
        id: 'opportunity-1',
        title: 'Acme renewal',
        amountCents: 1250000,
        currency: 'PLN',
        projectId: null,
      },
    ];
    await renderProfile();
    const button = await screen.findByRole('button', {
      name: 'Create project',
    });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(
      await screen.findByRole('dialog', { name: 'Create project' }),
    ).toBeVisible();
    expect(await screen.findByText('Acme renewal')).toBeVisible();
  });

  it('lists this customer’s delivery projects in their own section', async () => {
    projects = [
      {
        id: 'project-1',
        title: 'Acme delivery',
        companyId: 'company-1',
        status: 'in_progress',
        createdAt: '2026-12-18T09:00:00.000Z',
      },
      {
        id: 'project-2',
        title: 'Another company’s delivery',
        companyId: 'company-2',
        status: 'planned',
        createdAt: '2026-12-18T10:00:00.000Z',
      },
      {
        id: 'project-3',
        title: 'Jan’s delivery through the company',
        contactId: 'contact-1',
        status: 'planned',
        createdAt: '2026-12-18T11:00:00.000Z',
      },
    ];
    await renderProfile();
    const link = await screen.findByRole('link', { name: 'Acme delivery' });
    expect(link).toHaveAttribute('href', '/crm/projects/project-1');
    expect(
      await screen.findByRole('link', {
        name: 'Jan’s delivery through the company',
      }),
    ).toHaveAttribute('href', '/crm/projects/project-3');
    expect(screen.getByText('In progress')).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Another company’s delivery' }),
    ).not.toBeInTheDocument();
  });

  it('shows a failed project read as an error, not as no projects', async () => {
    projectsFailure = new Response(null, { status: 500 });
    await renderProfile();
    await screen.findByRole('heading', { name: /Acme Sp\. z o\.o\./ });
    expect(
      (await screen.findAllByText('This section could not be loaded.')).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByText('No delivery projects for this customer.'),
    ).not.toBeInTheDocument();
  });

  it('retries a failed project read and shows the returned project', async () => {
    projectsFailure = new Response(null, { status: 500 });
    await renderProfile();
    await screen.findByText('This section could not be loaded.');
    projectsFailure = null;
    projects = [
      {
        id: 'project-retried',
        title: 'Recovered delivery',
        companyId: 'company-1',
        status: 'planned',
      },
    ];
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByRole('link', { name: 'Recovered delivery' }),
    ).toHaveAttribute('href', '/crm/projects/project-retried');
  });

  it('does not show the previous customer after a route change fails to load', async () => {
    await renderProfile();
    expect(
      await screen.findByRole('heading', { name: /Acme Sp\. z o\.o\./ }),
    ).toBeVisible();
    contactProfileFailure = new Response(null, { status: 503 });

    fireEvent.click(screen.getByRole('link', { name: 'Jan Kowalski' }));

    expect(
      (await screen.findAllByText('This section could not be loaded.')).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole('heading', { name: /Acme Sp\. z o\.o\./ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Jan Kowalski' })).toBeNull();
    expect(
      screen.queryByText('No delivery projects for this customer.'),
    ).not.toBeInTheDocument();
  });

  it('preserves the file upload validation message', async () => {
    await renderAttachmentDialog();
    const file = new File(
      [new Uint8Array(20 * 1024 * 1024 + 1)],
      'oversized-contract.pdf',
      { type: 'application/pdf' },
    );

    fireEvent.change(screen.getByLabelText('Choose file'), {
      target: { files: [file] },
    });

    expect(
      await screen.findByText('File exceeds the maximum size.', {
        exact: true,
      }),
    ).toBeVisible();
    expect(
      screen.queryByText('The request failed. Please try again.'),
    ).not.toBeInTheDocument();
  });

  it('keeps a failed contacts read visible as an error instead of an empty company', async () => {
    profileFailure = new Response(null, { status: 500 });
    await renderProfile();
    expect(
      await screen.findByText('Contact persons could not be loaded.'),
    ).toBeVisible();
    expect(
      screen.queryByText('No contact person is recorded yet.'),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByText('Unable to load this customer.').length,
    ).toBeGreaterThan(0);
  });
});
