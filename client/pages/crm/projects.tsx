import { ApiClientError } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, type ReactElement } from 'react';
import {
  useLocation,
  useNavigate,
  useOutlet,
  useSearchParams,
} from 'react-router';
import { useListData } from '#hooks/use-list-data';
import {
  DataTable,
  DataTableFilter,
  DataTableSearch,
} from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import {
  CRM_PROJECT_STATUSES,
  type CrmProject,
  type CrmProjectList,
} from './model.js';
import { projectClientFromNames } from './project-format.js';
import { projectStatusTone } from './project-status.js';

const ALL_STATUSES = 'all';

/**
 * Delivery projects. A project is never created here: it opens from a won
 * opportunity, so the page lists and opens them and points back to the source.
 */
export default function CrmProjectsPage(): ReactElement {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const request = useListData<{ data: CrmProjectList }>('/crmProjects/list', {
    scopes: ['crmProjects'],
  });
  const rows = useMemo(() => request.data?.data.projects ?? [], [request.data]);
  const error = request.error;
  const errorStatus =
    error instanceof ApiClientError ? error.status : undefined;
  const reload = async (): Promise<void> => {
    request.reload();
  };
  const outlet = useOutlet({ refreshProjects: reload });
  const query = params.get('q') ?? '';
  const requestedStatus = params.get('status') ?? ALL_STATUSES;
  const status = CRM_PROJECT_STATUSES.includes(requestedStatus as never)
    ? requestedStatus
    : ALL_STATUSES;
  const update = (next: { query?: string; status?: string }): void => {
    setParams(
      (current) => {
        const result = new URLSearchParams(current);
        if (next.query !== undefined) {
          if (next.query.trim()) result.set('q', next.query);
          else result.delete('q');
        }
        if (next.status !== undefined) {
          if (next.status === ALL_STATUSES) result.delete('status');
          else result.set('status', next.status);
        }
        return result;
      },
      { replace: true },
    );
  };
  const opportunityTitles = useMemo(
    () =>
      new Map(
        (request.data?.data.opportunities ?? []).map((item) => [
          item.id,
          item.title,
        ]),
      ),
    [request.data],
  );
  const companyNames = useMemo(
    () =>
      new Map(
        (request.data?.data.companies ?? []).map((company) => [
          company.id,
          company.name,
        ]),
      ),
    [request.data],
  );
  const contactNames = useMemo(
    () =>
      new Map(
        (request.data?.data.contacts ?? []).map((contact) => [
          contact.id,
          contact,
        ]),
      ),
    [request.data],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((project) => {
      if (status !== ALL_STATUSES && project.status !== status) return false;
      if (!needle) return true;
      return [
        project.title,
        t(`crm.projects.statuses.${project.status}`),
        projectClientFromNames(project, companyNames, contactNames)?.label ??
          '',
        opportunityTitles.get(project.sourceOpportunityId) ?? '',
      ].some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [companyNames, contactNames, opportunityTitles, query, rows, status, t]);
  const openPreview = (project: CrmProject): void => {
    void navigate({
      pathname: `${encodeURIComponent(project.id)}/drawer`,
      search: location.search,
    });
  };
  const openFullPage = (project: CrmProject): void => {
    void navigate({
      pathname: `/crm/projects/${encodeURIComponent(project.id)}`,
      search: location.search,
    });
  };
  const filteredByControls = Boolean(query.trim()) || status !== ALL_STATUSES;

  const columns: ColumnDef<CrmProject>[] = [
    {
      accessorKey: 'title',
      header: t('crm.projects.projectTitle'),
      cell: ({ row }) => (
        <RecordLink
          to={{
            pathname: `${encodeURIComponent(row.original.id)}/drawer`,
            search: location.search,
          }}
          className='block max-w-64 truncate'
          title={row.original.title}
        >
          {row.original.title}
        </RecordLink>
      ),
    },
    {
      accessorKey: 'status',
      header: t('crm.projects.status'),
      cell: ({ row }) => (
        <StatusBadge tone={projectStatusTone(row.original.status)}>
          {t(`crm.projects.statuses.${row.original.status}`)}
        </StatusBadge>
      ),
    },
    {
      id: 'client',
      header: t('crm.projects.client'),
      cell: ({ row }) => {
        const client = projectClientFromNames(
          row.original,
          companyNames,
          contactNames,
        );
        return client ? (
          <RecordLink
            to={client.to}
            className='block max-w-52 truncate'
            title={client.label}
          >
            {client.label}
          </RecordLink>
        ) : (
          <span className='block max-w-52 truncate text-muted-foreground'>
            —
          </span>
        );
      },
    },
    {
      id: 'source',
      header: t('crm.projects.sourceOpportunity'),
      cell: ({ row }) => {
        const title = opportunityTitles.get(row.original.sourceOpportunityId);
        return title ? (
          <RecordLink
            to={`/crm/opportunities/${encodeURIComponent(row.original.sourceOpportunityId)}/drawer`}
            className='block max-w-52 truncate'
            title={title}
          >
            {title}
          </RecordLink>
        ) : (
          <span className='block max-w-52 truncate text-muted-foreground'>
            —
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => (
        <RowActions
          label={t('crm.actionsFor', { subject: row.original.title })}
          actions={[
            {
              key: 'view',
              label: t('crm.view'),
              onClick: () => openPreview(row.original),
            },
            {
              key: 'open-page',
              label: t('crm.projects.openFullPage'),
              onClick: () => openFullPage(row.original),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.projects.title')}
        description={t('crm.projects.pageDescription')}
      />
      <DataTable
        columns={columns}
        data={filtered}
        loading={request.loading}
        getRowId={(row) => row.id}
        listState={
          error
            ? errorStatus === 403
              ? 'forbidden'
              : errorStatus === 401
                ? 'unauthenticated'
                : 'failed'
            : undefined
        }
        onRetry={error ? () => void reload() : undefined}
        search={
          <DataTableSearch
            value={query}
            onSearch={(value) => update({ query: value })}
            label={t('crm.projects.search')}
          />
        }
        filters={
          <DataTableFilter label={t('crm.projects.status')}>
            <Select
              value={status}
              onValueChange={(value) => update({ status: String(value) })}
            >
              <SelectTrigger
                id='crm-projects-status-filter'
                aria-label={t('crm.projects.status')}
              >
                <SelectValue>
                  {(value: unknown) =>
                    value === ALL_STATUSES
                      ? t('crm.projects.allStatuses')
                      : t(`crm.projects.statuses.${String(value)}`)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_STATUSES}>
                  {t('crm.projects.allStatuses')}
                </SelectItem>
                {CRM_PROJECT_STATUSES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(`crm.projects.statuses.${option}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DataTableFilter>
        }
        filterCount={status !== ALL_STATUSES ? 1 : 0}
        summary={
          error
            ? undefined
            : t('crm.projects.count', { count: filtered.length })
        }
        filtered={filteredByControls}
        onClearFilters={() => update({ query: '', status: ALL_STATUSES })}
        emptyMessage={
          filteredByControls
            ? t('crm.projects.noResults')
            : t('crm.projects.empty')
        }
        renderCard={(row, card) => {
          const project = row.original;
          const client = projectClientFromNames(
            project,
            companyNames,
            contactNames,
          );
          const opportunityTitle = opportunityTitles.get(
            project.sourceOpportunityId,
          );
          return (
            <div className='flex min-w-0 items-start gap-3 rounded-lg border p-3'>
              <div className='min-w-0 flex-1 space-y-2'>
                <RecordLink
                  to={{
                    pathname: `${encodeURIComponent(project.id)}/drawer`,
                    search: location.search,
                  }}
                  className='block break-words font-medium'
                >
                  {project.title}
                </RecordLink>
                <div className='flex flex-wrap items-center gap-2'>
                  <StatusBadge tone={projectStatusTone(project.status)}>
                    {t(`crm.projects.statuses.${project.status}`)}
                  </StatusBadge>
                  <span
                    className='min-w-0 truncate text-sm text-muted-foreground'
                    title={client?.label}
                  >
                    {client?.label ?? '—'}
                  </span>
                </div>
                {opportunityTitle ? (
                  <p
                    className='truncate text-xs text-muted-foreground'
                    title={opportunityTitle}
                  >
                    {t('crm.projects.sourceOpportunity')}: {opportunityTitle}
                  </p>
                ) : null}
              </div>
              {card.actions}
            </div>
          );
        }}
      />
      {outlet}
    </PageContainer>
  );
}
