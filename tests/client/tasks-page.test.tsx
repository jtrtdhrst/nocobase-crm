import { apiClientToken } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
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
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import CrmTasksPage from '../../client/pages/crm/tasks.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const namespace = packageMetadata.name;
const namespaces = { [namespace]: locales };

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

const permissions: AuthorizationSnapshot = {
  unrestricted: false,
  permissions: [
    {
      resource: { type: 'composite', id: 'crm.tasks' },
      actions: ['view', 'create', 'edit', 'delete'],
    },
  ],
};

const tasks = [
  {
    id: 'task-1',
    subject: 'Call Acme',
    activityType: 'call',
    status: 'open',
    dueAt: '2026-12-18T09:00:00.000Z',
    companyId: 'company-1',
    projectId: 'project-1',
  },
  {
    id: 'task-2',
    subject: 'Done meeting',
    activityType: 'meeting',
    status: 'done',
    dueAt: null,
    companyId: null,
    projectId: null,
  },
];

const companies = [{ id: 'company-1', name: 'Acme' }];
const opportunities = [{ id: 'opp-1', title: 'Acme deal', stage: 'won' }];
const projects = {
  data: {
    projects: [
      {
        id: 'project-1',
        title: 'Acme delivery',
        status: 'planned',
        sourceOpportunityId: 'opp-1',
        ownerId: 'u1',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
  },
};

const getSession = vi.fn(async () => ({
  data: {
    user: { id: 'tasks-user', name: 'Tasks User' },
    session: { id: 'tasks-session' },
  },
}));

let taskListResponse: unknown = { data: tasks };
let taskCreateResponse: unknown = { data: { id: 'task-new' } };
let taskUpdateResponse: unknown = { data: { id: 'task-1' } };

const api = vi.fn((call: ApiCall) => {
  if (
    call.method === 'GET' &&
    call.path.includes('authorization/permissions')
  ) {
    return { data: permissions };
  }
  if (call.method === 'POST' && call.path.endsWith('crmTasks/findMany')) {
    if (taskListResponse instanceof Error) throw taskListResponse;
    return taskListResponse;
  }
  if (call.method === 'POST' && call.path.endsWith('crmCompanies/findMany')) {
    return { data: companies };
  }
  if (
    call.method === 'POST' &&
    call.path.endsWith('crmOpportunities/findMany')
  ) {
    return { data: opportunities };
  }
  if (
    (call.method === 'GET' || call.method === undefined) &&
    call.path.endsWith('crmProjects/list')
  ) {
    return projects;
  }
  if (call.method === 'POST' && call.path.endsWith('crmTasks/create')) {
    if (taskCreateResponse instanceof Error) throw taskCreateResponse;
    return taskCreateResponse;
  }
  if (call.method === 'POST' && call.path.endsWith('crmTasks/updateOne')) {
    if (taskUpdateResponse instanceof Error) throw taskUpdateResponse;
    return taskUpdateResponse;
  }
  return new Response(null, { status: 404 });
});

function LocationSearch() {
  const location = useLocation();
  return <div data-testid='location-search'>{location.search}</div>;
}

function FilteredTaskCountSamples() {
  const { t } = useTranslation();
  return (
    <div>
      {[1, 2, 5].map((count) => (
        <span key={count}>{t('crm.tasks.filteredCount', { count })}</span>
      ))}
    </div>
  );
}

async function renderTasks(initialEntry: string): Promise<void> {
  await renderWithApp(
    <AuthenticationProvider>
      <LocationSearch />
      <Routes>
        <Route path='/crm/tasks' element={<CrmTasksPage />} />
      </Routes>
    </AuthenticationProvider>,
    {
      route: initialEntry,
      namespaces,
      namespace,
      fetch: answerApi(api),
      services: (app) => {
        app.container.instance(authenticationClientToken, { getSession });
        app.container.singleton(
          authorizationClientToken,
          (resolver) =>
            new AuthorizationClient(resolver.resolve(apiClientToken)),
        );
      },
    },
  );
}

describe('CRM tasks page', () => {
  beforeEach(() => {
    api.mockClear();
    taskListResponse = { data: tasks };
    taskCreateResponse = { data: { id: 'task-new' } };
    taskUpdateResponse = { data: { id: 'task-1' } };
  });

  it('applies filters from the URL and updates the URL when filters change', async () => {
    await renderTasks('/crm/tasks?status=open&type=call');

    expect(await screen.findByText('Call Acme')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByText('Done meeting')).toBeNull();
    });

    await userEvent.click(
      screen.getByRole('combobox', { name: 'Filter by status' }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: 'All statuses' }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toContain(
        'type=call',
      );
      expect(screen.getByTestId('location-search').textContent).not.toContain(
        'status=',
      );
    });
  });

  it('uses Polish singular and plural forms for filtered task counts', async () => {
    await renderWithApp(<FilteredTaskCountSamples />, {
      namespaces,
      namespace,
      locale: 'pl-PL',
    });

    expect(screen.getByText('1 zadanie')).toBeVisible();
    expect(screen.getByText('2 zadania')).toBeVisible();
    expect(screen.getByText('5 zadań')).toBeVisible();
  });

  it('opens task detail from deep-link taskId', async () => {
    await renderTasks('/crm/tasks?taskId=task-1');

    expect(
      await screen.findByRole('dialog', { name: 'Call Acme' }),
    ).toBeVisible();
  });

  it('passes projectId when creating a task', async () => {
    await renderTasks('/crm/tasks');

    await screen.findByText('Call Acme');
    await userEvent.click(screen.getByRole('button', { name: 'New task' }));
    const dialog = await screen.findByRole('dialog', { name: 'New task' });
    await userEvent.type(
      within(dialog).getByLabelText(/^Subject/),
      'Ship feature',
    );

    // pick project
    await userEvent.click(within(dialog).getByLabelText('Project'));
    await userEvent.click(
      await screen.findByRole('option', { name: 'Acme delivery' }),
    );

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create' }),
    );

    await waitFor(() => {
      const createCall = api.mock.calls.find(
        (entry) =>
          (entry[0] as ApiCall).method === 'POST' &&
          (entry[0] as ApiCall).path.endsWith('crmTasks/create'),
      );
      expect(createCall).toBeTruthy();
      const body = (createCall as [ApiCall])[0].json as Record<string, unknown>;
      expect(body.projectId).toBe('project-1');
      expect(body.subject).toBe('Ship feature');
    });
  });

  it('shows load error and retries successfully', async () => {
    taskListResponse = new Error('boom');
    await renderTasks('/crm/tasks');

    const retry = await screen.findByRole('button', {
      name: /Retry|Try again/i,
    });
    taskListResponse = { data: tasks };
    await userEvent.click(retry);

    expect(await screen.findByText('Call Acme')).toBeVisible();
  });

  it('shows create errors inside the dialog and clears them when it is reopened', async () => {
    taskCreateResponse = new Error('create rejected');
    await renderTasks('/crm/tasks');

    await screen.findByText('Call Acme');
    await userEvent.click(screen.getByRole('button', { name: 'New task' }));
    let dialog = await screen.findByRole('dialog', { name: 'New task' });
    await userEvent.type(
      within(dialog).getByLabelText(/^Subject/),
      'Ship feature',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create' }),
    );

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The task could not be created.',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'New task' }));
    dialog = await screen.findByRole('dialog', { name: 'New task' });
    expect(
      within(dialog).queryByText('The task could not be created.'),
    ).not.toBeInTheDocument();
  });

  it('shows edit errors inside the dialog and clears them when it is reopened', async () => {
    taskUpdateResponse = new Error('update rejected');
    await renderTasks('/crm/tasks');

    await screen.findByText('Call Acme');
    await userEvent.click(
      screen.getByRole('button', { name: 'Actions for Call Acme' }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Edit' }),
    );

    let dialog = await screen.findByRole('dialog', { name: 'Edit task' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The task could not be saved.',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Actions for Call Acme' }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Edit' }),
    );
    dialog = await screen.findByRole('dialog', { name: 'Edit task' });
    expect(
      within(dialog).queryByText('The task could not be saved.'),
    ).not.toBeInTheDocument();
  });

  it('saves task edits without relation fields blocked by role permissions', async () => {
    await renderTasks('/crm/tasks');

    await screen.findByText('Call Acme');
    await userEvent.click(
      screen.getByRole('button', { name: 'Actions for Call Acme' }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Edit' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Edit task' });
    const subject = within(dialog).getByLabelText(/^Subject/);
    await userEvent.clear(subject);
    await userEvent.type(subject, 'Call Acme updated');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const updateCall = api.mock.calls.find(
        (entry) =>
          (entry[0] as ApiCall).method === 'POST' &&
          (entry[0] as ApiCall).path.endsWith('crmTasks/updateOne'),
      );
      expect(updateCall).toBeTruthy();
      const body = (updateCall as [ApiCall])[0].json as Record<string, unknown>;
      const values = body.values as Record<string, unknown>;
      expect(body.filter).toEqual({ id: 'task-1' });
      expect(values.subject).toBe('Call Acme updated');
      expect(values.status).toBe('open');
      expect(values.activityType).toBe('call');
      expect(values).not.toHaveProperty('companyId');
      expect(values).not.toHaveProperty('opportunityId');
      expect(values).not.toHaveProperty('projectId');
    });
  });
});
