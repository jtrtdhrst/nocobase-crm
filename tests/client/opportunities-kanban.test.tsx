import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import type { CrmOpportunity } from '../../client/pages/crm/model.js';
import { OpportunitiesKanban } from '../../client/pages/crm/opportunities-kanban.js';

async function renderKanban(element: ReactElement, locale = 'en-US') {
  const runtime = new I18nRuntime({
    applicationNamespace: 'app',
    defaultLocale: 'en-US',
    locales: ['en-US', 'pl-PL', 'zh-CN'],
  });
  runtime.registerApplicationNamespace('app', locales);
  await runtime.init(locale);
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
  ownerId: 'owner-1',
};

interface BoardOptions {
  readonly rows?: readonly CrmOpportunity[];
  readonly contactNames?: ReadonlyMap<string, string>;
  readonly canMarkWon?: boolean;
  readonly canMarkLost?: boolean;
  readonly onMove?: (opportunity: CrmOpportunity, stage: string) => void;
  readonly onView?: (opportunity: CrmOpportunity) => void;
  readonly onWin?: (opportunity: CrmOpportunity) => void;
  readonly onLose?: (opportunity: CrmOpportunity) => void;
}

function renderBoard(
  {
    rows = [demo],
    contactNames = new Map(),
    canMarkWon = false,
    canMarkLost = false,
    onMove = () => undefined,
    onView = () => undefined,
    onWin = () => undefined,
    onLose = () => undefined,
  }: BoardOptions = {},
  locale = 'en-US',
) {
  return renderKanban(
    <OpportunitiesKanban
      rows={rows}
      loading={false}
      companyNames={new Map([['company-1', 'Acme Kanban Ltd']])}
      contactNames={contactNames}
      movingId={null}
      tasksByOpportunity={new Map()}
      activityAccess='view'
      canCreateActivity={false}
      canMarkWon={canMarkWon}
      canMarkLost={canMarkLost}
      canDelete={false}
      onMove={onMove}
      onWin={onWin}
      onLose={onLose}
      onDelete={() => undefined}
      onView={onView}
    />,
    locale,
  );
}

describe('opportunities kanban board', () => {
  it('shows one column per pipeline stage', async () => {
    await renderBoard();
    for (const stage of ['New', 'Qualified', 'Proposal', 'Negotiation']) {
      expect(screen.getByRole('region', { name: stage })).toBeTruthy();
    }
    expect(screen.queryByRole('region', { name: 'Won' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Lost' })).toBeNull();
    expect(screen.getByText('Kanban demo deal')).toBeTruthy();
    expect(screen.getByText('Acme Kanban Ltd')).toBeTruthy();
  });

  it('shows the contact as the client when an opportunity has no company', async () => {
    const contactOnly: CrmOpportunity = {
      ...demo,
      companyId: null,
      contactId: 'contact-1',
    };
    await renderBoard({
      rows: [contactOnly],
      contactNames: new Map([['contact-1', 'Ada Contact']]),
    });
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    expect(card).toBeTruthy();
    expect(within(card as HTMLElement).getByText('Ada Contact')).toBeTruthy();
  });

  it('reports the target stage when a card is dropped on a later column', async () => {
    const onMove = vi.fn();
    await renderBoard({ onMove });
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

  it('ignores a drop on an earlier stage, which the lifecycle forbids', async () => {
    const onMove = vi.fn();
    const qualified: CrmOpportunity = { ...demo, stage: 'qualified' };
    await renderBoard({ rows: [qualified], onMove });
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    fireEvent.dragStart(card as Element, {
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'New' }), {
      dataTransfer: { getData: () => 'opp-demo' },
    });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('shows the stage only in the column header, not as a card pill or selector', async () => {
    await renderBoard();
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
    await renderBoard({ onView });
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
    await renderBoard({ onMove });
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    fireEvent.dragStart(card as Element, {
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'New' }), {
      dataTransfer: { getData: () => 'opp-demo' },
    });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('offers one advance action on the card as the keyboard alternative to dragging', async () => {
    const onMove = vi.fn();
    const user = userEvent.setup();
    await renderBoard({ onMove });
    const advance = screen.getByRole('button', {
      name: 'Advance to Qualified',
    });
    advance.focus();
    expect(advance).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(demo, 'qualified');
  });

  it('has no advance action at Negotiation and offers both outcomes instead', async () => {
    const negotiation: CrmOpportunity = { ...demo, stage: 'negotiation' };
    const user = userEvent.setup();
    await renderBoard({
      rows: [negotiation],
      canMarkWon: true,
      canMarkLost: true,
    });
    expect(screen.queryByRole('button', { name: /^Advance to/ })).toBeNull();
    await user.click(
      screen.getByRole('button', { name: 'Actions for Kanban demo deal' }),
    );
    expect(
      await screen.findByRole('menuitem', { name: 'Mark as won' }),
    ).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Lose' })).toBeTruthy();
  });

  it('renders the funnel in Polish', async () => {
    await renderBoard({}, 'pl-PL');
    expect(screen.getByRole('region', { name: 'Nowa' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Negocjacje' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Przejdź do: Zakwalifikowana' }),
    ).toBeTruthy();
    expect(screen.getAllByText('Brak szans na tym etapie').length).toBe(3);
  });

  it('runs the outcome actions through their callbacks', async () => {
    const onWin = vi.fn();
    const onLose = vi.fn();
    const user = userEvent.setup();
    const negotiation: CrmOpportunity = { ...demo, stage: 'negotiation' };
    await renderBoard({
      rows: [negotiation],
      canMarkWon: true,
      canMarkLost: true,
      onWin,
      onLose,
    });
    await user.click(
      screen.getByRole('button', { name: 'Actions for Kanban demo deal' }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Mark as won' }),
    );
    expect(onWin).toHaveBeenCalledWith(negotiation);
    await user.click(
      screen.getByRole('button', { name: 'Actions for Kanban demo deal' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Lose' }));
    expect(onLose).toHaveBeenCalledWith(negotiation);
  });
});
