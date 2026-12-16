import { useTranslation } from '@nocobase/i18n/client';
import { useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { WorkflowExecutionList } from '#extensions/nocobase-workflow-management/execution-list';
import { WorkflowManagementLayout } from '#extensions/nocobase-workflow-management/layout';
import { SettingsModulePage } from '../settings-module-page.js';
import { useWorkflowList } from './use-workflow-list.js';

const PAGE_SIZE = 20;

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
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState<'newest' | 'oldest'>('newest');
  const { rows, meta, state, loading, loaded, reload } =
    useWorkflowList<WorkflowExecutionRow>(
      `/workflows/executions?page=${page}&pageSize=${PAGE_SIZE}&order=${order}`,
    );

  const total = meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (meta.pageSize ?? PAGE_SIZE)));
  const listRows = rows.map((row) => ({
    id: row.id,
    record: row.recordLabel ?? row.recordId,
    workflow: row.definition,
    state: row.state,
    createdAt: row.createdAt ?? '',
  }));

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
        onTabChange={(tab) => {
          void navigate(
            tab === 'definitions'
              ? '/settings/workflows/definitions'
              : '/settings/workflows/executions',
          );
        }}
      >
        <WorkflowExecutionList
          rows={listRows}
          listState={state}
          loaded={loaded}
          loading={loading}
          filters={
            <p className='text-sm text-muted-foreground'>
              {t('workflowManagement.executionsTotal', { count: total })}
            </p>
          }
          empty={t('settings.workflows.emptyExecutions')}
          labels={{
            record: t('workflowManagement.record'),
            workflow: t('workflowManagement.workflow'),
            state: t('workflowManagement.state'),
            createdAt: t('workflowManagement.createdAt'),
            previous: t('workflowManagement.previous'),
            next: t('workflowManagement.next'),
          }}
          order={order}
          onSort={() => {
            setPage(1);
            setOrder(order === 'newest' ? 'oldest' : 'newest');
          }}
          onRefresh={() => void reload()}
          pagination={t('workflowManagement.pageOf', { page, pages })}
          previousDisabled={page <= 1 || loading}
          nextDisabled={page >= pages || loading}
          onPrevious={() => setPage((current) => Math.max(1, current - 1))}
          onNext={() => setPage((current) => Math.min(pages, current + 1))}
        />
      </WorkflowManagementLayout>
    </SettingsModulePage>
  );
}
