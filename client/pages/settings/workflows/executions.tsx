import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { ListFeedback } from '#components/list-feedback';
import { SettingsModulePage } from '../settings-module-page.js';
import { useEffect, useState, type ReactElement } from 'react';

interface WorkflowExecutionRow {
  readonly id: string;
  readonly lifecycle: string;
  readonly definition: string;
  readonly recordId: string;
  readonly recordLabel?: string;
  readonly state: string;
  readonly latestTransition?: string;
  readonly createdAt?: string;
}

export default function WorkflowExecutionsPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [rows, setRows] = useState<WorkflowExecutionRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const body = await api.request<{ data?: WorkflowExecutionRow[] }>({
          path: '/workflows/executions',
          method: 'GET',
        });
        if (!cancelled) {
          setRows(Array.isArray(body?.data) ? body.data : []);
        }
      } catch {
        if (!cancelled) setRows([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  return (
    <SettingsModulePage>
      {rows.length > 0 ? (
        <ul className='space-y-2'>
          {rows.map((row) => (
            <li key={row.id} className='rounded border p-3'>
              <div className='font-medium'>{row.recordLabel ?? row.recordId}</div>
              <div className='text-sm text-muted-foreground'>
                {row.definition} \u00b7 {row.state}
              </div>
              <div className='text-xs text-muted-foreground'>
                {row.createdAt ?? ''}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ListFeedback
          state='empty'
          empty={t('settings.workflows.emptyExecutions')}
        />
      )}
    </SettingsModulePage>
  );
}
