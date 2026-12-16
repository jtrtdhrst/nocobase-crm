// Reuse client/extensions/nocobase-workflow-management/* and client/components/lifecycle-diagram
import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { LifecycleDiagram } from '#components/lifecycle-diagram';
import { ListFeedback } from '#components/list-feedback';
import { SettingsModulePage } from '../settings-module-page.js';
import { WorkflowManagementLayout } from '#extensions/nocobase-workflow-management/layout';
import { WorkflowDefinitionList } from '#extensions/nocobase-workflow-management/definition-list';
import { WorkflowExecutionList } from '#extensions/nocobase-workflow-management/execution-list';
import { WorkflowExecutionDetail } from '#extensions/nocobase-workflow-management/execution-detail';
import { WorkflowVersionSelect } from '#extensions/nocobase-workflow-management/version-select';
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
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const body = await api.request<{ data?: WorkflowDefinitionRow[] }>({
          path: '/workflows/definitions',
          method: 'GET',
        });
        if (!cancelled) {
          setRows(Array.isArray(body?.data) ? body.data : []);
          setLoaded(true);
        }
      } catch {
        if (!cancelled) setRows([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  const listRows = rows.map((row) => ({
    id: row.key,
    name: row.key,
    title: row.key,
    activity: row.executionCount ?? 0,
  }));

  void [LifecycleDiagram, WorkflowDefinitionList, WorkflowExecutionList, WorkflowExecutionDetail, WorkflowVersionSelect];
  return (
    <SettingsModulePage>
      <WorkflowManagementLayout
        title={t('settings.workflows.title')}
        description={t('settings.workflows.description')}
        labels={{
          definitions: t('settings.workflows.definitions'),
          executions: t('settings.workflows.executions'),
        }}
        tab='definitions'
        onTabChange={() => {}}
      >
        {rows.length === 0 && !loading ? (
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
        ) : (
          <WorkflowDefinitionList
            rows={listRows}
            loaded={loaded}
            loading={loading}
            search={<span />}
            labels={{
              workflow: t('settings.workflows.definitions'),
              executionCount: t('settings.workflows.executions'),
              executionActivity: t('settings.workflows.executions'),
            }}
            onRefresh={() => {}}
          />
        )}
      </WorkflowManagementLayout>
    </SettingsModulePage>
  );
}
