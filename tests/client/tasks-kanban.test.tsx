import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  activityType: 'call',
};

function renderBoard(onMove: (task: CrmTask, status: string) => void) {
  return renderKanban(
    <TasksKanban
      rows={[demo]}
      loading={false}
      companyNames={new Map()}
      movingId={null}
      canMove
      onMove={onMove}
      onView={() => undefined}
      onEdit={() => undefined}
    />,
  );
}

describe('tasks kanban board', () => {
  it('shows task statuses and its activity type without time tracking', async () => {
    await renderBoard(() => undefined);
    for (const status of ['Open', 'In progress', 'Done', 'Cancelled']) {
      expect(screen.getByRole('region', { name: status })).toBeTruthy();
    }
    expect(screen.getByText('Prepare customer follow-up')).toBeTruthy();
    expect(screen.getByText('Call')).toBeTruthy();
    expect(screen.queryByText('Tracked time')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add time/ })).toBeNull();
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

  it('moves a task without drag and drop through its status selector', async () => {
    const onMove = vi.fn();
    const user = userEvent.setup();
    await renderBoard(onMove);
    const selector = screen.getByRole('combobox', {
      name: 'Status: Prepare customer follow-up',
    });
    selector.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onMove).toHaveBeenCalledWith(demo, 'in_progress');
  });

  it('shows the status as text, not only as a colour', async () => {
    await renderBoard(() => undefined);
    expect(screen.getByRole('region', { name: 'Open' })).toBeTruthy();
    expect(
      screen.getByRole('combobox', {
        name: 'Status: Prepare customer follow-up',
      }).textContent,
    ).toContain('Open');
  });
});
