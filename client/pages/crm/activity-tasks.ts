import type { CrmApiClient, CrmTask } from './model.js';

/** One page of the CRM tasks repository; a shorter page is the last one. */
export const CRM_TASK_PAGE_SIZE = 100;

function taskRows(body: unknown): CrmTask[] {
  const outer = body as { data?: unknown } | null;
  const data = outer?.data;
  const nested = data as { data?: unknown } | null;
  const rows = Array.isArray(body)
    ? body
    : Array.isArray(data)
      ? data
      : Array.isArray(nested?.data)
        ? nested.data
        : [];
  return rows as CrmTask[];
}

/**
 * Every task matching `filter`, read page by page. The repository route pages
 * its answer, so one capped request would silently drop the activities past
 * its page and an opportunity with a real activity would claim it has none.
 * Duplicate ids also stop the loop, so a server that ignores `offset` cannot
 * make it run forever.
 */
export async function fetchAllCrmTasks(
  api: CrmApiClient,
  filter: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<CrmTask[]> {
  const tasks: CrmTask[] = [];
  const seen = new Set<string>();
  for (let offset = 0; ; offset += CRM_TASK_PAGE_SIZE) {
    const body = await api.request<unknown>({
      path: '/crmTasks/findMany',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filter, limit: CRM_TASK_PAGE_SIZE, offset }),
      signal,
    });
    const rows = taskRows(body);
    let added = 0;
    for (const row of rows) {
      if (row.id && seen.has(row.id)) continue;
      if (row.id) seen.add(row.id);
      tasks.push(row);
      added += 1;
    }
    if (rows.length < CRM_TASK_PAGE_SIZE || added === 0) return tasks;
  }
}
