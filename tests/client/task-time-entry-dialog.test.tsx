import { apiClientToken, useApiClient } from '@nocobase/app-client';
import {
  AuthenticationProvider,
  authenticationClientToken,
} from '@nocobase/app-plugin-authentication/client';
import {
  AuthorizationClient,
  authorizationClientToken,
  type AuthorizationSnapshot,
} from '@nocobase/app-plugin-authorization/client';
import {
  answerApi,
  renderWithApp,
  type ApiCall,
} from '@nocobase/app-testing/client';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Outlet, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import locales from '../../client/locales/index.js';
import type { CrmTask } from '../../client/pages/crm/model.js';
import TaskTimeEntryPage from '../../client/pages/crm/task-time-entry-dialog.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const namespace = packageMetadata.name;
const namespaces = { [namespace]: locales };
const task: CrmTask = {
  id: 'task-time-entry-test',
  subject: 'Time entry test task',
  status: 'open',
};
const permissions: AuthorizationSnapshot = {
  unrestricted: false,
  permissions: [
    {
      resource: { type: 'composite', id: 'crm.tasks' },
      actions: ['trackTime'],
    },
  ],
};

const getSession = vi.fn(async () => ({
  data: {
    user: { id: 'time-entry-user', name: 'Time Entry User' },
    session: { id: 'time-entry-session' },
  },
}));
const onSaved = vi.fn();
let savedEntry: unknown;

const api = vi.fn((call: ApiCall) => {
  if (
    call.method === 'GET' &&
    call.path.includes('authorization/permissions')
  ) {
    return { data: permissions };
  }
  if (call.method === 'GET' && call.path.endsWith('/timeEntries')) {
    return { data: { entries: [], totalSeconds: 0 } };
  }
  if (call.method === 'POST' && call.path.endsWith('/timeEntries')) {
    savedEntry = call.json;
    return { data: { id: 'saved-time-entry' } };
  }
  return new Response(null, { status: 404 });
});

function TaskOutlet(): ReactElement {
  const apiClient = useApiClient();
  return (
    <Outlet
      context={{
        api: apiClient,
        tasks: [task],
        loading: false,
        timeTotals: new Map(),
        onSaved,
      }}
    />
  );
}

async function renderTimeEntry(): Promise<void> {
  await renderWithApp(
    <AuthenticationProvider>
      <Routes>
        <Route path='/crm/tasks' element={<TaskOutlet />}>
          <Route path=':taskId/time' element={<TaskTimeEntryPage />} />
        </Route>
      </Routes>
    </AuthenticationProvider>,
    {
      route: `/crm/tasks/${task.id}/time`,
      locale: 'zh-CN',
      namespace,
      namespaces,
      fetch: answerApi(api),
      services: (app) => {
        app.container.instance(authenticationClientToken, {
          getSession,
        } as never);
        app.container.singleton(
          authorizationClientToken,
          (resolver) =>
            new AuthorizationClient(resolver.resolve(apiClientToken)),
        );
      },
    },
  );
}

describe('task time-entry dialog in zh-CN', () => {
  beforeEach(() => {
    savedEntry = undefined;
    api.mockClear();
    getSession.mockClear();
    onSaved.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves a stopped timer with canonical duration text', async () => {
    await renderTimeEntry();
    const duration = await screen.findByLabelText('时长');
    await screen.findByText('暂无工时记录');

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T08:00:00.000Z'));
    fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(screen.getByText('已计时 2秒')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '停止计时' }));
    expect(duration).toHaveValue('2s');

    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: '保存工时' }));
    await waitFor(() => expect(savedEntry).toBeDefined());

    const values = savedEntry as { startedAt: string; endedAt: string };
    expect(Date.parse(values.endedAt) - Date.parse(values.startedAt)).toBe(
      2_000,
    );
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('keeps end-time edits parseable as canonical duration text', async () => {
    await renderTimeEntry();
    await screen.findByLabelText('时长');

    fireEvent.change(screen.getByLabelText('开始', { exact: true }), {
      target: { value: '09:00' },
    });
    fireEvent.change(screen.getByLabelText('结束', { exact: true }), {
      target: { value: '10:00' },
    });

    expect(screen.getByLabelText('时长')).toHaveValue('1h');
  });
});
