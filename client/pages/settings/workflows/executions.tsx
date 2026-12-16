import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect, useState, type ReactElement } from 'react';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { SettingsModulePage } from '../settings-module-page.js';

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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const body = await api.request<{ data?: WorkflowExecutionRow[] }>({
          path: '/workflows/executions',
          method: 'GET',
        });
        if (!cancelled) {
          setRows(Array.isArray(body?.data) ? body.data : []);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  return (
    <SettingsModulePage>
      <PageContainer>
        <PageHeader title={t('settings.workflows.executions')} />
        {loading ? <p>{t('loading')}</p> : null}
        {error ? <p className='text-sm text-destructive'>{error}</p> : null}
        {!loading && !error ? (
          <ul className='space-y-2'>
            {rows.map((row) => (
              <li key={row.id} className='rounded border p-3'>
                <div className='font-medium'>{row.recordLabel ?? row.recordId}</div>
                <div className='text-sm text-muted-foreground'>
                  {row.definition} ? {row.state}
                </div>
                <div className='text-xs text-muted-foreground'>
                  {row.createdAt ?? ''}
                </div>
              </li>
            ))}
            {rows.length === 0 ? (
              <li className='text-sm text-muted-foreground'>
                {t('settings.workflows.emptyExecutions')}
              </li>
            ) : null}
          </ul>
        ) : null}
      </PageContainer>
    </SettingsModulePage>
  );
}
