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
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const body = await api.request<{ data?: WorkflowExecutionRow[] }>({
          path: '/workflows/executions',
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
    id: row.id,
    record: row.recordLabel ?? row.recordId,
    workflow: row.definition,
    state: row.state,
    createdAt: row.createdAt ?? '',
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
        tab='executions'
        onTabChange={() => {}}
      >
        {rows.length === 0 && !loading ? (
          <ListFeedback
            state='empty'
            empty={t('settings.workflows.emptyExecutions')}
          />
        ) : (
          <WorkflowExecutionList
            rows={listRows}
            loaded={loaded}
            loading={loading}
            filters={<span />}
            labels={{
              record: t('settings.workflows.executions'),
              workflow: t('settings.workflows.definitions'),
              state: t('settings.workflows.executions'),
              createdAt: t('settings.workflows.executions'),
              previous: '',
              next: '',
            }}
            order='newest'
            onSort={() => {}}
            onRefresh={() => {}}
            pagination={<span />}
            previousDisabled={true}
            nextDisabled={true}
            onPrevious={() => {}}
            onNext={() => {}}
          />
        )}
      </WorkflowManagementLayout>
    </SettingsModulePage>
  );
}
