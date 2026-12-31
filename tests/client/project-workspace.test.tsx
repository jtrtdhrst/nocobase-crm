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
import type { ReactElement } from 'react';
import { Outlet, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import CrmProjectDetailPage from '../../client/pages/crm/project-detail.js';
import CrmProjectPreview from '../../client/pages/crm/project-preview.js';
import CrmProjectsPage from '../../client/pages/crm/projects.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const namespace = packageMetadata.name;
const namespaces = { [namespace]: locales };

// The project workspace grants: reading and editing projects, creating tasks.
const permissions: AuthorizationSnapshot = {
  unrestricted: false,
  permissions: [
    {
      resource: { type: 'composite', id: 'crm.projects' },
      actions: ['view', 'create', 'edit'],
    },
    {
      resource: { type: 'composite', id: 'crm.tasks' },
      actions: ['view', 'create'],
    },
  ],
};

const projects = [
  {
    id: 'project-1',
    title: 'Office buildout',
    description: 'Fit out the new office.',
    sourceOpportunityId: 'opportunity-1',
    companyId: 'company-1',
    contactId: null,
    ownerId: 'user-1',
    status: 'in_progress',
    createdAt: '2026-11-02T09:00:00.000Z',
    updatedAt: '2026-11-03T09:00:00.000Z',
  },
  {
    id: 'project-2',
    title: 'Warehouse move',
    description: null,
    sourceOpportunityId: 'opportunity-2',
    companyId: 'company-1',
    contactId: null,
    ownerId: 'user-1',
    status: 'completed',
    createdAt: '2026-10-02T09:00:00.000Z',
    updatedAt: '2026-10-03T09:00:00.000Z',
  },
  {
    id: 'project-3',
    title: 'Showroom refresh',
    description: null,
    sourceOpportunityId: 'opportunity-3',
    companyId: null,
    contactId: 'contact-1',
    ownerId: 'user-1',
    status: 'on_hold',
    createdAt: '2026-09-02T09:00:00.000Z',
    updatedAt: '2026-09-03T09:00:00.000Z',
  },
];

const projectList = {
  projects,
  opportunities: [
    { id: 'opportunity-1', title: 'Acme renewal' },
    { id: 'opportunity-2', title: 'Warehouse deal' },
  ],
  companies: [{ id: 'company-1', name: 'Acme Sp. z o.o.' }],
  contacts: [{ id: 'contact-1', firstName: 'Ada', lastName: 'Nowak' }],
};

let listFailure: number | undefined;
let viewFailure: number | undefined;
let viewTasks: Array<Record<string, unknown>> = [];

function projectView() {
  return {
    project: projects[0],
    opportunity: {
      id: 'opportunity-1',
      title: 'Acme renewal',
      stage: 'won',
      amountCents: 1250000,
      currency: 'PLN',
      companyId: 'company-1',
      contactId: null,
      ownerId: 'user-1',
    },
    company: { id: 'company-1', name: 'Acme Sp. z o.o.' },
    contact: null,
    tasks: viewTasks,
  };
}

const failure = (status: number) =>
  new Response(JSON.stringify({ error: { message: 'Request failed' } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const api = vi.fn((call: ApiCall) => {
  if (
    call.method === 'GET' &&
    call.path.includes('authorization/permissions')
  ) {
    return { data: permissions };
  }
  if (call.method === 'GET' && call.path === 'crmProjects/list') {
    return listFailure ? failure(listFailure) : { data: projectList };
  }
  if (call.method === 'GET' && call.path === 'crmProjects/project-1/view') {
    return viewFailure ? failure(viewFailure) : { data: projectView() };
  }
  if (call.method === 'POST' && call.path === 'crmTasks/create') {
    const input = call.json as { subject?: string; projectId?: string };
    viewTasks = [
      ...viewTasks,
      {
        id: `task-${viewTasks.length + 2}`,
        subject: input.subject,
        status: 'open',
        projectId: input.projectId,
      },
    ];
    return { data: { id: `task-${viewTasks.length + 1}` } };
  }
  return new Response(null, { status: 404 });
});

const getSession = vi.fn(async () => ({
  data: {
    user: { id: 'project-user', name: 'Project User' },
    session: { id: 'project-session' },
  },
}));

async function renderPage(ui: ReactElement, route: string): Promise<void> {
  await renderWithApp(<AuthenticationProvider>{ui}</AuthenticationProvider>, {
    route,
    locale: 'en-US',
    namespace,
    namespaces,
    fetch: answerApi(api),
    services: (app) => {
      app.container.instance(authenticationClientToken, {
        getSession,
      } as never);
      app.container.singleton(
        authorizationClientToken,
        (resolver) => new AuthorizationClient(resolver.resolve(apiClientToken)),
      );
    },
  });
}

function renderList(): Promise<void> {
  return renderPage(
    <Routes>
      <Route path='/crm/projects' element={<CrmProjectsPage />} />
    </Routes>,
    '/crm/projects',
  );
}

function renderDetail(): Promise<void> {
  return renderPage(
    <Routes>
      <Route
        path='/crm/projects/:projectId'
        element={<CrmProjectDetailPage />}
      />
    </Routes>,
    '/crm/projects/project-1',
  );
}

function renderPreview(
  route = '/crm/projects/project-1/drawer',
): Promise<void> {
  return renderPage(
    <Routes>
      <Route
        path='/crm/projects'
        element={<Outlet context={{ refreshProjects: async () => {} }} />}
      >
        <Route path=':id/drawer' element={<CrmProjectPreview />} />
      </Route>
    </Routes>,
    route,
  );
}

beforeEach(() => {
  api.mockClear();
  listFailure = undefined;
  viewFailure = undefined;
  viewTasks = [{ id: 'task-1', subject: 'Kickoff call', status: 'open' }];
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => vi.unstubAllGlobals());

describe('delivery projects workspace', () => {
  it('lists projects with a status written out beside its colour and with the client', async () => {
    await renderList();

    expect(
      await screen.findByRole('link', { name: 'Office buildout' }),
    ).toBeVisible();
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Acme Sp. z o.o.').length).toBeGreaterThan(0);
    // The source opportunity is a link into its own module.
    expect(screen.getByRole('link', { name: 'Acme renewal' })).toHaveAttribute(
      'href',
      '/crm/opportunities/opportunity-1/drawer',
    );
  });

  it('shows the contact person when a project has no company', async () => {
    await renderList();

    // project-3 has only a contactId: the list uses the same client fallback
    // as the preview and the detail page instead of showing a dash.
    expect(
      await screen.findByRole('link', { name: 'Ada Nowak' }),
    ).toHaveAttribute('href', '/crm/customers/contact/contact-1');
  });

  it('filters by status and clears the filter again', async () => {
    const user = userEvent.setup();
    await renderList();
    await screen.findByRole('link', { name: 'Office buildout' });

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'Completed' }));

    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Office buildout' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: 'Warehouse move' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Clear filters/ }));
    expect(
      await screen.findByRole('link', { name: 'Office buildout' }),
    ).toBeVisible();
  });

  it('searches by client and says when nothing matches', async () => {
    const user = userEvent.setup();
    await renderList();
    await screen.findByRole('link', { name: 'Office buildout' });

    const search = screen.getByRole('searchbox', {
      name: 'Search projects or clients',
    });
    await user.type(search, 'Acme{Enter}');
    expect(screen.getByRole('link', { name: 'Office buildout' })).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Showroom refresh' }),
    ).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'nothing like this{Enter}');
    expect(
      await screen.findByText('No projects match these filters.'),
    ).toBeVisible();
  });

  it('shows a failed list read with a retry that reads again', async () => {
    const user = userEvent.setup();
    listFailure = 500;
    await renderList();

    expect(await screen.findByText('Unable to load list')).toBeVisible();
    listFailure = undefined;
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(
      await screen.findByRole('link', { name: 'Office buildout' }),
    ).toBeVisible();
  });

  it('shows the phone card with the project, its status and its client', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 767px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    await renderList();

    expect(
      await screen.findByRole('link', { name: 'Office buildout' }),
    ).toBeVisible();
    // No table header on a phone: the cards replace the rows.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Acme Sp. z o.o.').length).toBeGreaterThan(0);
  });

  it('shows one project on its full page with the same status and client as the list', async () => {
    await renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Office buildout' }),
    ).toBeVisible();
    // The same badge text and tone source as the list, never a fixed tone.
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('link', { name: 'Acme Sp. z o.o.' }),
    ).toHaveAttribute('href', '/crm/customers/company/company-1');
    expect(screen.getByRole('link', { name: 'Acme renewal' })).toHaveAttribute(
      'href',
      '/crm/opportunities/opportunity-1/drawer',
    );
    expect(screen.getByText('Kickoff call')).toBeVisible();
  });

  it('denies a missing project without offering a retry', async () => {
    viewFailure = 404;
    await renderDetail();
    expect(
      await screen.findByText(
        'This project could not be found or your role cannot view it.',
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Retry' }),
    ).not.toBeInTheDocument();
  });

  it('offers a retry after a failed project read', async () => {
    const user = userEvent.setup();
    viewFailure = 500;
    await renderDetail();
    expect(
      await screen.findByText('Unable to load this project.'),
    ).toBeVisible();
    viewFailure = undefined;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByRole('heading', { name: 'Office buildout' }),
    ).toBeVisible();
  });

  it('keeps the list filters when the preview opens the full page', async () => {
    await renderPreview('/crm/projects/project-1/drawer?q=Acme&status=planned');

    expect(
      await screen.findByRole('link', { name: 'Open full page' }),
    ).toHaveAttribute('href', '/crm/projects/project-1?q=Acme&status=planned');
  });

  it('adds the only form action, a delivery task, from the project preview', async () => {
    const user = userEvent.setup();
    await renderPreview();

    const dialog = await screen.findByRole('dialog', {
      name: 'Office buildout',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'New delivery task' }),
    );
    const taskDialog = await screen.findByRole('dialog', {
      name: 'New delivery task',
    });
    await user.type(
      within(taskDialog).getByLabelText(/Subject/),
      'Site survey',
    );
    await user.click(
      within(taskDialog).getByRole('button', { name: 'Create' }),
    );

    expect(await screen.findByText('Site survey')).toBeVisible();
    expect(await screen.findByText('Delivery task added.')).toBeVisible();
    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: 'crmTasks/create',
        json: { subject: 'Site survey', projectId: 'project-1' },
      }),
    );
  });
});
