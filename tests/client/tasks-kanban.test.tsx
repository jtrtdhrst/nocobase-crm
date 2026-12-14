import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import type { CrmTask } from '../../client/pages/crm/model.js';
import { TasksKanban } from '../../client/pages/crm/tasks-kanban.js';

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

const demo: CrmTask = {
  id: 'task-demo',
  subject: 'Prepare customer follow-up',
  status: 'open',
};

function renderBoard(onMove: (task: CrmTask, status: string) => void) {
  return renderKanban(
    <TasksKanban
      rows={[demo]}
      loading={false}
      companyNames={new Map()}
      trackedSeconds={new Map([['task-demo', 120]])}
      movingId={null}
      canMove
      canTrackTime
      formatDuration={(seconds) => `${seconds}s`}
      onMove={onMove}
      onView={() => undefined}
      onEdit={() => undefined}
      onTrackTime={() => undefined}
    />,
  );
}

describe('tasks kanban board', () => {
  it('shows each task status column and the task tracked-time total', async () => {
    await renderBoard(() => undefined);
    for (const status of ['Open', 'In progress', 'Done', 'Cancelled']) {
      expect(screen.getByRole('region', { name: status })).toBeTruthy();
    }
    expect(screen.getByText('Prepare customer follow-up')).toBeTruthy();
    expect(screen.getByText('120s')).toBeTruthy();
  });

  it('reports the target status when a task is dropped on another column', async () => {
    const onMove = vi.fn();
    await renderBoard(onMove);
    const card = document.querySelector('[data-task-id="task-demo"]');
    expect(card).toBeTruthy();
    fireEvent.dragStart(card as Element, {
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'In progress' }), {
      dataTransfer: { getData: () => 'task-demo' },
    });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(demo, 'in_progress');
  });

  it('does not request a status update when the card returns to its column', async () => {
    const onMove = vi.fn();
    await renderBoard(onMove);
    const card = document.querySelector('[data-task-id="task-demo"]');
    fireEvent.dragStart(card as Element, {
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    });
    fireEvent.drop(screen.getByRole('region', { name: 'Open' }), {
      dataTransfer: { getData: () => 'task-demo' },
    });
    expect(onMove).not.toHaveBeenCalled();
  });
});
