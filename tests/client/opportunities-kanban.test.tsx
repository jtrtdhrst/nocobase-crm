import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import type { CrmOpportunity } from '../../client/pages/crm/model.js';
import { OpportunitiesKanban } from '../../client/pages/crm/opportunities-kanban.js';

async function renderKanban(element: ReactElement) {
  const runtime = new I18nRuntime({
    applicationNamespace: 'app',
    defaultLocale: 'en-US',
    locales: ['en-US', 'zh-CN'],
  });
  runtime.registerApplicationNamespace('app', locales);
  await runtime.init('en-US');
  return render(<I18nProvider runtime={runtime}>{element}</I18nProvider>);
}

const demo: CrmOpportunity = {
  id: 'opp-demo',
  companyId: 'company-1',
  title: 'Kanban demo deal',
  amountCents: 125000,
  currency: 'PLN',
  stage: 'new',
  lifecycleVersion: 0,
};

function renderBoard(
  onMove: (opportunity: CrmOpportunity, stage: string) => void,
  onView: (opportunity: CrmOpportunity) => void = () => undefined,
) {
  return renderKanban(
    <OpportunitiesKanban
      rows={[demo]}
      loading={false}
      companyNames={new Map([['company-1', 'Acme Kanban Ltd']])}
      movingId={null}
      tasksByOpportunity={new Map()}
      activityAccess='view'
      canCreateActivity={false}
      canMarkWon={false}
      canMarkLost={false}
      canDelete={false}
      onMove={onMove}
      onWin={() => undefined}
      onLose={() => undefined}
      onDelete={() => undefined}
      onView={onView}
    />,
  );
}

describe('opportunities kanban board', () => {
  it('shows one column per pipeline stage', async () => {
    await renderBoard(() => undefined);
    for (const stage of ['New', 'Qualified', 'Proposal', 'Negotiation']) {
      expect(screen.getByRole('region', { name: stage })).toBeTruthy();
    }
    expect(screen.queryByRole('region', { name: 'Won' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Lost' })).toBeNull();
    expect(screen.getByText('Kanban demo deal')).toBeTruthy();
    expect(screen.getByText('Acme Kanban Ltd')).toBeTruthy();
  });

  it('reports the target stage when a card is dropped on another column', async () => {
    const onMove = vi.fn();
    await renderBoard(onMove);
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    expect(card).toBeTruthy();
    fireEvent.dragStart(card as Element, {
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'Proposal' }), {
      dataTransfer: { getData: () => 'opp-demo' },
    });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(demo, 'proposal');
  });

  it('shows the stage only in the column header, not as a card pill or selector', async () => {
    await renderBoard(() => undefined);
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    expect(card).toBeTruthy();
    expect(
      within(card as HTMLElement).queryByTestId('stage-select-opp-demo'),
    ).toBeNull();
    expect(within(card as HTMLElement).queryByText('New')).toBeNull();
    expect(screen.getByRole('region', { name: 'New' })).toBeTruthy();
  });

  it('opens the detail view from the card title without view or edit icon buttons', async () => {
    const onView = vi.fn();
    const user = userEvent.setup();
    await renderBoard(() => undefined, onView);
    expect(
      screen.queryByRole('button', { name: 'View', exact: true }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Edit', exact: true }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Kanban demo deal' }));
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledWith(demo);
  });

  it('does not move a card dropped back on its own column', async () => {
    const onMove = vi.fn();
    await renderBoard(onMove);
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    fireEvent.dragStart(card as Element, {
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'New' }), {
      dataTransfer: { getData: () => 'opp-demo' },
    });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('offers the card actions in a context menu and advances to the next stage', async () => {
    const onMove = vi.fn();
    const user = userEvent.setup();
    await renderBoard(onMove);
    await user.click(
      screen.getByRole('button', { name: 'Actions for Kanban demo deal' }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Advance to Qualified' }),
    );
    expect(onMove).toHaveBeenCalledWith(demo, 'qualified');
  });
});
