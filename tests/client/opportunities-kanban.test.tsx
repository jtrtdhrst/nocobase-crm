import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { fireEvent, render, screen } from '@testing-library/react';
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
) {
  return renderKanban(
    <OpportunitiesKanban
      rows={[demo]}
      loading={false}
      companyNames={new Map([['company-1', 'Acme Kanban Ltd']])}
      movingId={null}
      onMove={onMove}
      onView={() => undefined}
      onEdit={() => undefined}
    />,
  );
}

describe('opportunities kanban board', () => {
  it('shows one column per pipeline stage', async () => {
    await renderBoard(() => undefined);
    for (const stage of [
      'New',
      'Qualified',
      'Proposal',
      'Negotiation',
      'Won',
      'Lost',
    ]) {
      expect(screen.getByRole('region', { name: stage })).toBeTruthy();
    }
    expect(screen.getByText('Kanban demo deal')).toBeTruthy();
    expect(screen.getByText('Acme Kanban Ltd')).toBeTruthy();
  });

  it('uses only the dragged opportunity card as its native drag preview', async () => {
    await renderBoard(() => undefined);
    const card = document.querySelector(
      '[data-opportunity-id="opp-demo"]',
    ) as HTMLElement;
    const setDragImage = vi.fn();

    fireEvent.dragStart(card, {
      dataTransfer: {
        setData: vi.fn(),
        setDragImage,
        effectAllowed: '',
      },
    });

    expect(setDragImage).toHaveBeenCalledExactlyOnceWith(card, 0, 0);
    expect(
      document.querySelectorAll('[data-testid="opportunities-kanban"]'),
    ).toHaveLength(1);
    expect(document.querySelectorAll('[data-opportunity-id]')).toHaveLength(1);
  });

  it('reports the target stage when a card is dropped on another column', async () => {
    const onMove = vi.fn();
    await renderBoard(onMove);
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    expect(card).toBeTruthy();
    fireEvent.dragStart(card as Element, {
      dataTransfer: {
        setData: vi.fn(),
        setDragImage: vi.fn(),
        effectAllowed: '',
      },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'Proposal' }), {
      dataTransfer: { getData: () => 'opp-demo' },
    });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(demo, 'proposal');
  });

  it('does not move a card dropped back on its own column', async () => {
    const onMove = vi.fn();
    await renderBoard(onMove);
    const card = document.querySelector('[data-opportunity-id="opp-demo"]');
    fireEvent.dragStart(card as Element, {
      dataTransfer: {
        setData: vi.fn(),
        setDragImage: vi.fn(),
        effectAllowed: '',
      },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'New' }), {
      dataTransfer: { getData: () => 'opp-demo' },
    });
    expect(onMove).not.toHaveBeenCalled();
  });
});
