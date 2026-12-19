import { describe, expect, it } from 'vitest';

import type { CrmTask } from '../../client/pages/crm/model.js';
import {
  activityDueInstant,
  isDueToday,
  isOpenActivity,
  nextActivityState,
  normalizeActivityType,
} from '../../client/pages/crm/opportunity-board-utils.js';

function task(id: string, values: Partial<CrmTask> = {}): CrmTask {
  return { id, subject: id, status: 'open', ...values };
}

const NOW = new Date('2026-06-15T12:00:00.000Z');

describe('next activity health', () => {
  it('reports missing when the opportunity has no activity', () => {
    const state = nextActivityState([], NOW);
    expect(state).toMatchObject({ health: 'missing', activeCount: 0 });
    expect(state.activity).toBeUndefined();
  });

  it('ignores done, completed and cancelled activities', () => {
    const state = nextActivityState(
      [
        task('done', { status: 'done', dueAt: '2026-06-16T10:00:00Z' }),
        task('completed', {
          status: 'completed',
          dueAt: '2026-06-16T10:00:00Z',
        }),
        task('cancelled', {
          status: 'cancelled',
          dueAt: '2026-06-16T10:00:00Z',
        }),
      ],
      NOW,
    );
    expect(state).toMatchObject({ health: 'missing', activeCount: 0 });
  });

  it('reports missing for an open activity without a due date', () => {
    const state = nextActivityState(
      [task('call-back', { subject: 'Call back', activityType: 'call' })],
      NOW,
    );
    expect(state.health).toBe('missing');
    expect(state.activity?.subject).toBe('Call back');
    expect(state.dueAt).toBeUndefined();
  });

  it('reports missing for an open activity with an invalid due date', () => {
    const state = nextActivityState(
      [task('broken', { dueAt: 'next tuesday' })],
      NOW,
    );
    expect(state.health).toBe('missing');
    expect(state.dueAt).toBeUndefined();
  });

  it('reports scheduled for one future activity', () => {
    const state = nextActivityState(
      [task('future', { dueAt: '2026-06-16T09:00:00Z' })],
      NOW,
    );
    expect(state.health).toBe('scheduled');
    expect(state.dueAt?.toISOString()).toBe('2026-06-16T09:00:00.000Z');
  });

  it('reports overdue for one past activity', () => {
    const state = nextActivityState(
      [task('late', { dueAt: '2026-06-14T09:00:00Z' })],
      NOW,
    );
    expect(state.health).toBe('overdue');
  });

  it('treats a due instant equal to now as scheduled, not overdue', () => {
    const state = nextActivityState(
      [task('now', { dueAt: NOW.toISOString() })],
      NOW,
    );
    expect(state.health).toBe('scheduled');
  });

  it('picks the nearest active activity and lets a nearer overdue one win', () => {
    const state = nextActivityState(
      [
        task('later', { dueAt: '2026-06-18T09:00:00Z' }),
        task('nearest-overdue', { dueAt: '2026-06-15T09:00:00Z' }),
        task('finished-nearest', {
          status: 'done',
          dueAt: '2026-06-14T09:00:00Z',
        }),
        task('undated'),
      ],
      NOW,
    );
    expect(state.health).toBe('overdue');
    expect(state.activity?.id).toBe('nearest-overdue');
    expect(state.activeCount).toBe(3);
  });

  it('compares instants, so an offset date and a UTC date order by time', () => {
    // 10:00+02:00 is 08:00Z, earlier than 09:30Z, so it is the nearer one.
    const state = nextActivityState(
      [
        task('warsaw', { dueAt: '2026-06-16T10:00:00+02:00' }),
        task('utc', { dueAt: '2026-06-16T09:30:00Z' }),
      ],
      NOW,
    );
    expect(state.activity?.id).toBe('warsaw');
    expect(state.dueAt?.toISOString()).toBe('2026-06-16T08:00:00.000Z');
  });

  it('keeps a next-day activity scheduled across midnight', () => {
    const lateEvening = new Date(2026, 5, 15, 23, 30);
    const afterMidnight = new Date(2026, 5, 16, 0, 15);
    const state = nextActivityState(
      [task('after-midnight', { dueAt: afterMidnight.toISOString() })],
      lateEvening,
    );
    expect(state.health).toBe('scheduled');
    expect(isDueToday(state, lateEvening)).toBe(false);
  });

  it('orders correctly across a DST jump', () => {
    // Europe moves its clocks on 2026-03-29; both instants exist regardless.
    const beforeJump = new Date('2026-03-29T00:30:00Z');
    const state = nextActivityState(
      [task('after-jump', { dueAt: '2026-03-29T01:30:00Z' })],
      beforeJump,
    );
    expect(state.health).toBe('scheduled');
  });

  it('marks a scheduled activity due today in the local day', () => {
    const state = nextActivityState(
      [task('today', { dueAt: '2026-06-15T18:00:00Z' })],
      NOW,
    );
    expect(isDueToday(state, NOW)).toBe(true);
    const later = nextActivityState(
      [task('later', { dueAt: '2026-06-17T18:00:00Z' })],
      NOW,
    );
    expect(isDueToday(later, NOW)).toBe(false);
  });

  it('reads activity types without changing the task status', () => {
    const call = task('call', { activityType: 'call', status: 'open' });
    expect(normalizeActivityType(call.activityType)).toBe('call');
    const meeting = { ...call, activityType: 'meeting' };
    expect(normalizeActivityType(meeting.activityType)).toBe('meeting');
    expect(meeting.status).toBe('open');
    expect(normalizeActivityType(undefined)).toBe('task');
    expect(normalizeActivityType('legacy')).toBe('task');
  });

  it('counts in-progress as open and exposes invalid dates', () => {
    expect(isOpenActivity({ status: 'in_progress' })).toBe(true);
    expect(isOpenActivity({ status: 'done' })).toBe(false);
    expect(activityDueInstant({ dueAt: 'nope' })).toBeNull();
    expect(activityDueInstant({ dueAt: null })).toBeNull();
    expect(activityDueInstant({ dueAt: '2026-06-16T09:00:00Z' })).toBe(
      Date.parse('2026-06-16T09:00:00Z'),
    );
  });
});
