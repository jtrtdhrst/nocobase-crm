import type { ListState } from '@nocobase/app-client';
import { useApiClient } from '@nocobase/app-client';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface WorkflowListMeta {
  readonly page?: number;
  readonly pageSize?: number;
  readonly total?: number;
}

export interface WorkflowListResult<T> {
  readonly rows: readonly T[];
  readonly meta: WorkflowListMeta;
  readonly state: ListState;
  readonly loading: boolean;
  readonly loaded: boolean;
  readonly reload: () => Promise<void>;
}

interface WorkflowListResponse<T> {
  readonly path: string;
  readonly rows: readonly T[];
  readonly meta: WorkflowListMeta;
  readonly failed: boolean;
}

/**
 * Reads one workflow-management endpoint and keeps its list state honest:
 * a failed request is `failed` (not an endless `loading`), and a response that
 * arrives after the query changed or the page unmounted is discarded.
 */
export function useWorkflowList<T>(path: string): WorkflowListResult<T> {
  const api = useApiClient();
  const [response, setResponse] = useState<WorkflowListResponse<T> | null>(
    null,
  );
  const generation = useRef(0);

  const load = useCallback(
    async (activePath: string) => {
      const current = ++generation.current;
      try {
        const body = await api.request<{
          data?: T[];
          meta?: WorkflowListMeta;
        }>({ path: activePath, method: 'GET' });
        if (generation.current !== current) return;
        setResponse({
          path: activePath,
          rows: Array.isArray(body?.data) ? body.data : [],
          meta: body?.meta ?? {},
          failed: false,
        });
      } catch {
        if (generation.current !== current) return;
        setResponse({ path: activePath, rows: [], meta: {}, failed: true });
      }
    },
    [api],
  );

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; state updates only after the response arrives.
    void load(path);
    return () => {
      generation.current += 1;
    };
  }, [load, path]);

  const reload = useCallback(async () => {
    setResponse(null);
    await load(path);
  }, [load, path]);

  const current = response?.path === path ? response : null;
  const loading = current === null;
  const rows = current?.rows ?? [];
  const state: ListState = loading
    ? 'loading'
    : current.failed
      ? 'failed'
      : rows.length
        ? 'ready'
        : 'empty';

  return {
    rows,
    meta: current?.meta ?? {},
    state,
    loading,
    loaded: current !== null && !current.failed,
    reload,
  };
}
