import { renderWithApp } from '@nocobase/app-testing/client';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import packageMetadata from '../../package.json' with { type: 'json' };
import enUS from '../../client/locales/en-US.js';
import HomePage from '../../client/pages/home/index.js';

const dashboardState = vi.hoisted(() => ({
  permissions: [
    'crm.opportunities',
    'crm.leads',
    'crm.tasks',
    'crm.companies',
    'crm.contacts',
  ],
  calls: [] as Array<{ repository: string; enabled: boolean }>,
  reloads: {
    crmOpportunities: vi.fn(),
    crmLeads: vi.fn(),
    crmTasks: vi.fn(),
    crmCompanies: vi.fn(),
    crmContacts: vi.fn(),
  },
  rows: {
    crmOpportunities: [
      {
        id: 'opp-1',
        companyId: 'company-1',
        title: 'Annual support renewal',
        stage: 'proposal',
        lifecycleVersion: 1,
        ownerId: 'user-1',
        expectedCloseDate: '2027-01-15',
      },
    ],
    crmLeads: [
      {
        id: 'lead-1',
        title: 'New manufacturing enquiry',
        ownerId: 'user-1',
        labels: [],
      },
    ],
    crmTasks: [
      {
        id: 'task-1',
        subject: 'Call Acme about renewal',
        status: 'open',
        dueAt: '2027-01-04T10:00:00.000Z',
        companyId: 'company-1',
      },
    ],
    crmCompanies: [{ id: 'company-1', name: 'Acme Ltd' }],
    crmContacts: [
      {
        id: 'contact-1',
        companyId: 'company-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
      },
    ],
  },
}));

vi.mock('@nocobase/app-plugin-authorization/client', () => ({
  useCan: ({ resource }: { resource: { id: string } }) => ({
    can: dashboardState.permissions.includes(resource.id),
  }),
}));

vi.mock('../../client/pages/crm/model.js', () => ({
  OPPORTUNITY_STAGES: [
    'new',
    'qualified',
    'proposal',
    'negotiation',
    'won',
    'lost',
  ],
  useCrmRows: (
    repository: keyof typeof dashboardState.rows,
    options?: { readonly enabled?: boolean },
  ) => {
    dashboardState.calls.push({
      repository,
      enabled: options?.enabled ?? true,
    });
    return {
      api: {},
      rows: dashboardState.rows[repository],
      loading: false,
      error: null,
      errorStatus: undefined,
      reload: dashboardState.reloads[repository],
    };
  },
}));

async function renderHome() {
  return renderWithApp(<HomePage />, {
    namespace: packageMetadata.name,
    namespaces: { [packageMetadata.name]: enUS },
  });
}

describe('CRM dashboard', () => {
  beforeEach(() => {
    dashboardState.permissions = [
      'crm.opportunities',
      'crm.leads',
      'crm.tasks',
      'crm.companies',
      'crm.contacts',
    ];
    dashboardState.calls = [];
    Object.values(dashboardState.reloads).forEach((reload) => reload.mockClear());
  });

  it('shows scoped sales metrics, pipeline stages and next actions', async () => {
    await renderHome();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Sales overview' }),
    ).toBeVisible();

    const metrics = screen.getByRole('region', { name: 'Sales metrics' });
    expect(within(metrics).getByText('Open opportunities')).toBeVisible();
    expect(within(metrics).getByText('Leads to review')).toBeVisible();
    expect(within(metrics).getByText('Open tasks')).toBeVisible();
    expect(within(metrics).getByText('Companies')).toBeVisible();

    expect(screen.getByText('Annual support renewal')).toBeVisible();
    expect(screen.getByText('Call Acme about renewal')).toBeVisible();
    expect(screen.getAllByText('Acme Ltd').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('img', {
        name: 'Proposal: 1 opportunities (100%)',
      }),
    ).toBeInTheDocument();

    expect(
      screen.getAllByRole('link', { name: 'Open' })[0],
    ).toHaveAttribute('href', '/crm/opportunities');
  });

  it('does not request CRM repositories the signed-in user cannot view', async () => {
    dashboardState.permissions = ['crm.opportunities', 'crm.tasks'];

    await renderHome();

    expect(dashboardState.calls).toEqual(
      expect.arrayContaining([
        { repository: 'crmOpportunities', enabled: true },
        { repository: 'crmTasks', enabled: true },
        { repository: 'crmLeads', enabled: false },
        { repository: 'crmCompanies', enabled: false },
        { repository: 'crmContacts', enabled: false },
      ]),
    );
    expect(screen.getByText('Leads to review')).toBeVisible();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('refreshes only the data sources the user can view', async () => {
    dashboardState.permissions = ['crm.opportunities', 'crm.tasks'];
    const user = userEvent.setup();
    await renderHome();

    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(dashboardState.reloads.crmOpportunities).toHaveBeenCalledOnce();
    expect(dashboardState.reloads.crmTasks).toHaveBeenCalledOnce();
    expect(dashboardState.reloads.crmLeads).not.toHaveBeenCalled();
    expect(dashboardState.reloads.crmCompanies).not.toHaveBeenCalled();
    expect(dashboardState.reloads.crmContacts).not.toHaveBeenCalled();
  });
});
