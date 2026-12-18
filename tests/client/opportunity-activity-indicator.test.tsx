import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import type { CrmTask } from '../../client/pages/crm/model.js';
import {
  OpportunityActivityIndicator,
  type OpportunityActivityIndicatorProps,
} from '../../client/pages/crm/opportunity-activity-indicator.js';

async function renderIndicator(
  props: Partial<OpportunityActivityIndicatorProps> = {},
) {
  const runtime = new I18nRuntime({
    applicationNamespace: 'app',
    defaultLocale: 'en-US',
    locales: ['en-US', 'zh-CN'],
  });
  runtime.registerApplicationNamespace('app', locales);
  await runtime.init('en-US');
  const element: ReactElement = (
    <OpportunityActivityIndicator activities={[]} access='view' {...props} />
  );
  return render(<I18nProvider runtime={runtime}>{element}</I18nProvider>);
}

function task(id: string, values: Partial<CrmTask> = {}): CrmTask {
  return { id, subject: id, status: 'open', ...values };
}

const NOW = new Date('2026-06-15T12:00:00.000Z');

describe('opportunity activity indicator', () => {
  it('shows the missing state as text, not only a colour', async () => {
    await renderIndicator({ now: NOW });
    const button = screen.getByRole('button', {
      name: /No scheduled activity/,
    });
    expect(button.getAttribute('data-activity-health')).toBe('missing');
  });

  it('shows scheduled for a future activity and its details on click', async () => {
    const user = userEvent.setup();
    await renderIndicator({
      now: NOW,
      activities: [
        task('call-back', {
          activityType: 'call',
          subject: 'Call the client back',
          dueAt: '2026-06-16T09:30:00Z',
          status: 'in_progress',
        }),
      ],
    });
    const button = screen.getByRole('button', {
      name: /Next activity scheduled.*Call.*Call the client back/,
    });
    expect(button.getAttribute('data-activity-health')).toBe('scheduled');
    await user.click(button);
    const popover = await screen.findByText('Call the client back');
    const panel = popover.closest('[data-slot="popover-content"]') ?? popover;
    expect(within(panel as HTMLElement).getByText('Call')).toBeTruthy();
    expect(within(panel as HTMLElement).getByText('In progress')).toBeTruthy();
    expect(within(panel as HTMLElement).getByText(/Jun 16, 2026/)).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Call the client back')).toBeNull();
  });

  it('shows overdue for a past due date', async () => {
    await renderIndicator({
      now: NOW,
      activities: [task('late', { dueAt: '2026-06-14T09:00:00Z' })],
    });
    expect(
      screen
        .getByRole('button', { name: /Next activity overdue/ })
        .getAttribute('data-activity-health'),
    ).toBe('overdue');
  });

  it('says No due date explicitly instead of inventing one', async () => {
    const user = userEvent.setup();
    await renderIndicator({
      now: NOW,
      activities: [task('undated', { activityType: 'email' })],
    });
    const button = screen.getByRole('button', {
      name: /has no due date/,
    });
    expect(button.getAttribute('data-activity-health')).toBe('missing');
    await user.click(button);
    expect(await screen.findByText('No due date')).toBeTruthy();
    expect(screen.getByText('Email')).toBeTruthy();
  });

  it('offers Add activity for the missing state when the viewer may create', async () => {
    const user = userEvent.setup();
    const onAddActivity = vi.fn();
    await renderIndicator({
      now: NOW,
      canCreate: true,
      onAddActivity,
    });
    await user.click(
      screen.getByRole('button', { name: /No scheduled activity/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(onAddActivity).toHaveBeenCalledTimes(1);
  });

  it('renders nothing without the tasks view permission', async () => {
    await renderIndicator({ access: 'denied' });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/No scheduled activity/)).toBeNull();
  });

  it('never presents an API error as no activity', async () => {
    await renderIndicator({ access: 'error' });
    const button = screen.getByRole('button', {
      name: 'Activity details unavailable',
    });
    expect(button.getAttribute('data-activity-health')).toBe('unavailable');
    expect(screen.queryByText(/No scheduled activity/)).toBeNull();
  });

  it('marks the loading state without claiming a health result', async () => {
    await renderIndicator({ access: 'loading' });
    expect(
      screen.getByRole('status').getAttribute('data-activity-health'),
    ).toBe('loading');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
