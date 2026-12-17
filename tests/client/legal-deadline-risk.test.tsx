import { renderWithApp } from '@nocobase/app-testing/client';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeadlineRiskView } from '../../client/pages/crm/legal-deadline-risk.js';
import type {
  CrmLegalDeadline,
  CrmLegalDeadlineRisk,
  CrmLegalRiskSummary,
} from '../../client/pages/crm/model.js';
import enUS from '../../client/locales/en-US.js';

const namespace = '@nocobase/legal-risk-view-test';
const namespaces = {
  [namespace]: { 'en-US': async () => ({ default: enUS }) },
};

function deadline(
  id: string,
  title: string,
  dueAt: string,
  risk: CrmLegalDeadlineRisk,
  overrides: Partial<CrmLegalDeadline> = {},
): CrmLegalDeadline {
  return {
    id,
    title,
    type: 'court_procedural',
    dueAt,
    caseId: 'case-1',
    responsibleId: 'user-1',
    verificationStatus: risk.flags.includes('missingVerification')
      ? 'unverified'
      : 'verified',
    fulfillmentStatus: 'open',
    ownerId: 'user-1',
    createdAt: '2026-12-01T08:00:00.000Z',
    risk,
    ...overrides,
  };
}

const summary: CrmLegalRiskSummary = {
  total: 3,
  atRisk: 2,
  critical: 1,
  warning: 1,
  attention: 0,
  fulfilled: 0,
  flags: {
    overdue: 1,
    approaching: 1,
    unfulfilled: 1,
    missingVerification: 1,
    missingResponsible: 0,
  },
  byLevel: { none: 1, attention: 0, warning: 1, critical: 1 },
  byFulfillmentStatus: { open: 2, fulfilled: 1 },
};

const rows = [
  deadline('overdue', 'Overdue reply', '2026-12-16T09:00:00.000Z', {
    level: 'critical',
    flags: ['overdue', 'unfulfilled'],
    hoursUntilDue: -27,
  }),
  deadline('approaching', 'Approaching filing', '2026-12-19T09:00:00.000Z', {
    level: 'warning',
    flags: ['approaching', 'missingVerification'],
    hoursUntilDue: 45,
  }),
  deadline('safe', 'Distant hearing', '2027-06-01T09:00:00.000Z', {
    level: 'none',
    flags: [],
    hoursUntilDue: 4000,
  }),
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DeadlineRiskView', () => {
  it('shows indicators, breakdowns and only the flagged deadlines', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    await renderWithApp(
      <DeadlineRiskView
        deadlines={rows}
        summary={summary}
        caseLabel={(id) => `Case ${id}`}
        responsibleName={(id) => `Person ${id}`}
        locale='en-US'
        canEdit
        busyId={null}
        onOpen={() => {}}
        onSetStatus={() => {}}
      />,
      { namespace, namespaces },
    );

    // The register indicators come from the summary.
    for (const label of [
      'At risk',
      'Overdue',
      'Due soon',
      'Unfulfilled',
      'Unverified',
      'No responsible person',
    ]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    // Both breakdowns list every status and level, including empty ones.
    expect(screen.getByText('Fulfillment status')).toBeVisible();
    expect(screen.getByText('Risk severity')).toBeVisible();
    expect(screen.getByText('On track')).toBeVisible();

    // The table lists the flagged deadlines only, and says why each is flagged.
    expect(screen.getByText('Overdue reply')).toBeVisible();
    expect(screen.getByText('Approaching filing')).toBeVisible();
    expect(screen.queryByText('Distant hearing')).not.toBeInTheDocument();
    expect(screen.getAllByText('Critical').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Warning').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Overdue').length).toBeGreaterThan(0);
  });

  it('offers fulfillment actions that report the chosen status', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const setStatus = vi.fn();
    const user = userEvent.setup();
    await renderWithApp(
      <DeadlineRiskView
        deadlines={rows}
        summary={summary}
        caseLabel={(id) => `Case ${id}`}
        responsibleName={(id) => `Person ${id}`}
        locale='en-US'
        canEdit
        busyId={null}
        onOpen={() => {}}
        onSetStatus={setStatus}
      />,
      { namespace, namespaces },
    );

    const row = screen.getByText('Overdue reply').closest('tr');
    expect(row).not.toBeNull();
    await user.click(
      within(row as HTMLElement).getByRole('button', {
        name: 'Actions for Overdue reply',
      }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Mark fulfilled' }),
    );
    expect(setStatus).toHaveBeenCalledTimes(1);
    expect(setStatus.mock.calls[0]?.[0]).toMatchObject({ id: 'overdue' });
    expect(setStatus.mock.calls[0]?.[1]).toBe('fulfilled');
  });
});
