import { useTranslation } from '@nocobase/i18n/client';
import { useMemo, useState, type ReactElement } from 'react';
import { DataTableSearch } from '#components/data-table/search';
import { WorkflowDefinitionList } from '#extensions/nocobase-workflow-management/definition-list';
import { SettingsModulePage } from '../settings-module-page.js';
import { useWorkflowList } from './use-workflow-list.js';

interface WorkflowDefinitionRow {
  readonly key: string;
  readonly latest?: string;
  readonly description?: string;
  readonly executionCount?: number;
  readonly latestAt?: string | null;
}

export default function WorkflowDefinitionsPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState('');
  const { rows, state, loading, loaded, reload } =
    useWorkflowList<WorkflowDefinitionRow>('/workflows/definitions');

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) =>
      `${row.key} ${row.latest ?? ''} ${row.description ?? ''}`
        .toLowerCase()
        .includes(query),
    );
  }, [rows, search]);

  const listRows = visible.map((row) => ({
    id: row.key,
    name: row.latest,
    title: row.key,
    activity: row.executionCount ?? 0,
  }));

  return (
    <SettingsModulePage
      description={
        <>
          {t('settings.workflows.description')}{' '}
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
    >
      <WorkflowDefinitionList
        rows={listRows}
        listState={state}
        loaded={loaded}
        loading={loading}
        empty={t('workflowManagement.emptyDefinitions')}
        search={
          <DataTableSearch
            value={search}
            onSearch={setSearch}
            label={t('workflowManagement.searchDefinitions')}
          />
        }
        labels={{
          workflow: t('workflowManagement.workflow'),
          executionCount: t('workflowManagement.executionCount'),
          executionActivity: t('workflowManagement.executions'),
        }}
        onRefresh={() => void reload()}
      />
    </SettingsModulePage>
  );
}
