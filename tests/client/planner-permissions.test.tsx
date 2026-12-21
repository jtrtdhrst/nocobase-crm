import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import { BacklogPanel } from '../../client/pages/planner/backlog-panel.js';
import type {
  PlannerBlock,
  PlannerTask,
} from '../../client/pages/planner/model.js';
import { WeekGrid } from '../../client/pages/planner/week-grid.js';
import { startOfWeek } from '../../client/pages/planner/week.js';

async function renderPlanner(element: ReactElement) {
  const runtime = new I18nRuntime({
    applicationNamespace: 'app',
    defaultLocale: 'en-US',
    locales: ['en-US', 'zh-CN'],
  });
  runtime.registerApplicationNamespace('app', locales);
  await runtime.init('en-US');
  return render(<I18nProvider runtime={runtime}>{element}</I18nProvider>);
}

const weekStart = startOfWeek(new Date(2026, 0, 5, 12, 0));
const now = new Date(2026, 0, 5, 12, 0);
const task: PlannerTask = {
  id: 'task-1',
  subject: 'Call the client',
  status: 'open',
  priority: 'normal',
  timeEstimateMinutes: 60,
};
const block: PlannerBlock = {
  id: 'block-1',
  taskId: task.id,
  userId: 'user-1',
  startAt: new Date(2026, 0, 5, 9, 0).toISOString(),
  endAt: new Date(2026, 0, 5, 10, 0).toISOString(),
  timezone: 'Europe/Warsaw',
  version: 1,
};
const taskById = new Map([[task.id, task]]);

function renderBacklog(canSchedule: boolean) {
  return renderPlanner(
    <BacklogPanel
      tasks={[task]}
      search=''
      priority='all'
      canSchedule={canSchedule}
      onSearch={() => undefined}
      onPriority={() => undefined}
      onOpenTask={() => undefined}
      onScheduleTask={() => undefined}
    />,
  );
}

function renderWeek(canCreate: boolean, canSchedule: boolean) {
  return renderPlanner(
    <WeekGrid
      weekStart={weekStart}
      locale='en-US'
      now={now}
      blocks={[block]}
      taskById={taskById}
      canCreate={canCreate}
      canSchedule={canSchedule}
      onCreateAt={vi.fn()}
      onOpenBlock={vi.fn()}
      onDropTask={vi.fn()}
      onMoveBlock={vi.fn()}
      onResizeBlock={vi.fn()}
    />,
  );
}

describe('Planner interaction without permission', () => {
  it('keeps the backlog readable but not draggable without the schedule permission', async () => {
    await renderBacklog(false);
    expect(screen.getByText('Call the client')).toBeTruthy();
    expect(
      screen.getByTestId('planner-backlog-item-task-1'),
    ).not.toHaveAttribute('draggable', 'true');
    expect(screen.queryByTestId('planner-schedule-task-1')).toBeNull();
  });

  it('lets the backlog be dragged and scheduled with the schedule permission', async () => {
    await renderBacklog(true);
    expect(screen.getByTestId('planner-backlog-item-task-1')).toHaveAttribute(
      'draggable',
      'true',
    );
    expect(screen.getByTestId('planner-schedule-task-1')).toBeTruthy();
  });

  it('disables the empty slots without the create permission', async () => {
    await renderWeek(false, true);
    expect(screen.getByTestId('planner-slot-2026-01-05-9')).toBeDisabled();
  });

  it('opens the empty slots with the create permission', async () => {
    await renderWeek(true, true);
    expect(screen.getByTestId('planner-slot-2026-01-05-9')).toBeEnabled();
  });

  it('keeps a block readable but neither draggable nor resizable without the schedule permission', async () => {
    await renderWeek(true, false);
    expect(screen.getByTestId('planner-block-block-1')).not.toHaveAttribute(
      'draggable',
      'true',
    );
    expect(screen.getByTestId('planner-resize-start-block-1')).toBeDisabled();
    expect(screen.getByTestId('planner-resize-end-block-1')).toBeDisabled();
  });

  it('lets a block be dragged and resized with the schedule permission', async () => {
    await renderWeek(true, true);
    expect(screen.getByTestId('planner-block-block-1')).toHaveAttribute(
      'draggable',
      'true',
    );
    expect(screen.getByTestId('planner-resize-start-block-1')).toBeEnabled();
    expect(screen.getByTestId('planner-resize-end-block-1')).toBeEnabled();
  });
});
