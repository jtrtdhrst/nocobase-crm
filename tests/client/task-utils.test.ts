import { describe, expect, it } from 'vitest';

import type { CrmTask } from '../../client/pages/crm/model.js';
import {
  dateOnlyToDueAt,
  dueAtToDateOnly,
  formatTaskDueAt,
  isTaskOverdue,
  taskActivityType,
  taskStatusTone,
} from '../../client/pages/crm/task-utils.js';

const task: CrmTask = {
  id: 'task-1',
  subject: 'Call the client',
  status: 'open',
  activityType: 'call',
  dueAt: '2026-03-05T11:00:00.000Z',
};

describe('task utilities', () => {
  it('keeps the chosen calendar day through the stored timestamp', () => {
    for (const day of ['2026-03-05', '2026-12-31', '2028-02-29']) {
      expect(dueAtToDateOnly(dateOnlyToDueAt(day))).toBe(day);
    }
    expect(dateOnlyToDueAt('')).toBeUndefined();
    expect(dateOnlyToDueAt('2026-02-30')).toBeUndefined();
  });

  it('reads a legacy date-only value and a full timestamp', () => {
    expect(dueAtToDateOnly('2026-03-05')).toBe('2026-03-05');
    expect(dueAtToDateOnly(null)).toBe('');
  });

  it('formats the due date for the interface language', () => {
    expect(formatTaskDueAt(task.dueAt, 'en-US')).toContain('2026');
    expect(formatTaskDueAt(undefined, 'en-US')).toBeNull();
  });

  it('marks only an open task whose day has passed as overdue', () => {
    const now = new Date(2026, 2, 6, 9, 0, 0);
    expect(isTaskOverdue(task, now)).toBe(true);
    expect(isTaskOverdue({ ...task, status: 'done' }, now)).toBe(false);
    expect(isTaskOverdue({ ...task, status: 'cancelled' }, now)).toBe(false);
    expect(isTaskOverdue(task, new Date(2026, 2, 5, 23, 0, 0))).toBe(false);
  });

  it('maps statuses to a tone and legacy rows to the task activity type', () => {
    expect(taskStatusTone('done')).toBe('success');
    expect(taskStatusTone('in_progress')).toBe('warning');
    expect(taskStatusTone('unknown')).toBe('neutral');
    expect(taskActivityType({ activityType: 'meeting' })).toBe('meeting');
    expect(taskActivityType({})).toBe('task');
  });
});
