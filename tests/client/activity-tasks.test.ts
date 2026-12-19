import { describe, expect, it } from 'vitest';

import {
  CRM_TASK_PAGE_SIZE,
  fetchAllCrmTasks,
} from '../../client/pages/crm/activity-tasks.js';
import type { CrmApiClient, CrmTask } from '../../client/pages/crm/model.js';

function task(id: string): CrmTask {
  return { id, subject: id, status: 'open' };
}

function fakeApi(pages: CrmTask[][]) {
  const calls: { filter?: unknown; limit?: number; offset?: number }[] = [];
  const api = {
    request: async (options: { body?: string }) => {
      const input = JSON.parse(options.body ?? '{}') as {
        filter?: unknown;
        limit?: number;
        offset?: number;
      };
      calls.push(input);
      return { data: pages[calls.length - 1] ?? [] };
    },
  } as unknown as CrmApiClient;
  return { api, calls };
}

describe('fetchAllCrmTasks', () => {
  it('reads every page instead of stopping at the first cap', async () => {
    const first = Array.from({ length: CRM_TASK_PAGE_SIZE }, (_, index) =>
      task(`t${index}`),
    );
    const { api, calls } = fakeApi([first, [task('last')]]);
    const tasks = await fetchAllCrmTasks(api, { opportunityId: 'o1' });
    expect(tasks).toHaveLength(CRM_TASK_PAGE_SIZE + 1);
    expect(calls.map((call) => call.offset)).toEqual([0, CRM_TASK_PAGE_SIZE]);
    expect(calls.every((call) => call.limit === CRM_TASK_PAGE_SIZE)).toBe(true);
    expect(calls[0]?.filter).toEqual({ opportunityId: 'o1' });
  });

  it('stops after one short page', async () => {
    const { api, calls } = fakeApi([[task('a'), task('b')]]);
    expect(await fetchAllCrmTasks(api, {})).toHaveLength(2);
    expect(calls).toHaveLength(1);
  });

  it('stops when a server repeats the same page instead of paging', async () => {
    const page = Array.from({ length: CRM_TASK_PAGE_SIZE }, (_, index) =>
      task(`t${index}`),
    );
    const { api, calls } = fakeApi([page, page]);
    expect(await fetchAllCrmTasks(api, {})).toHaveLength(CRM_TASK_PAGE_SIZE);
    expect(calls).toHaveLength(2);
  });
});
