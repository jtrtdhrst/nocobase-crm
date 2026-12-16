import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect, useState, type ReactElement } from 'react';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { SettingsModulePage } from '../settings-module-page.js';

interface WorkflowDefinitionRow {
  readonly key: string;
  readonly latest?: string;
  readonly description?: string;
  readonly executionCount?: number;
  readonly latestAt?: string | null;
}

export default function WorkflowDefinitionsPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [rows, setRows] = useState<WorkflowDefinitionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const body = await api.request<{ data?: WorkflowDefinitionRow[] }>({
          path: '/workflows/definitions',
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
        <PageHeader title={t('settings.workflows.definitions')} />
        {loading ? <p>{t('loading')}</p> : null}
        {error ? <p className='text-sm text-destructive'>{error}</p> : null}
        {!loading && !error ? (
          <ul className='space-y-2'>
            {rows.map((row) => (
              <li key={row.key} className='rounded border p-3'>
                <div className='font-medium'>{row.key}</div>
                {row.description ? (
                  <div className='text-sm text-muted-foreground'>
                    {row.description}
                  </div>
                ) : null}
                <div className='text-xs text-muted-foreground'>
                  {t('settings.workflows.executions')}: {row.executionCount ?? 0}
                  {row.latestAt ? ` · ${row.latestAt}` : ''}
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
