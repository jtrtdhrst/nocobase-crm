import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { ListFeedback } from '#components/list-feedback';
import { SettingsModulePage } from '../settings-module-page.js';
import { useEffect, useState, type ReactElement } from 'react';

interface WorkflowDefinitionRow {
  readonly key: string;
  readonly latest?: string;
  readonly description?: string;
  readonly executionCount?: number;
  readonly latestAt?: string | null;
}

export default function WorkflowDefinitionsPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const api = useApiClient();
  const [rows, setRows] = useState<WorkflowDefinitionRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const body = await api.request<{ data?: WorkflowDefinitionRow[] }>({
          path: '/workflows/definitions',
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
            <li key={row.key} className='rounded border p-3'>
              <div className='font-medium'>{row.key}</div>
              {row.description ? (
                <div className='text-sm text-muted-foreground'>
                  {row.description}
                </div>
              ) : null}
              <div className='text-xs text-muted-foreground'>
                {t('settings.workflows.executions')}: {row.executionCount ?? 0}
                {row.latestAt ? ` \u00b7 ${row.latestAt}` : ''}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ListFeedback
          state='empty'
          empty={
            <>
              <span className='whitespace-normal'>
                {t('settings.workflows.managementHint')}
              </span>{' '}
              <a
                href={`https://docs.nocobase.com${i18n.language.startsWith('zh') ? '/zh-CN' : ''}/core/developing-apps/business-workflows/`}
                target='_blank'
                rel='noreferrer'
                className='whitespace-nowrap'
              >
                {t('settings.workflows.documentation')}
              </a>
            </>
          }
        />
      )}
    </SettingsModulePage>
  );
}
