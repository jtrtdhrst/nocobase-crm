import { listStateShowsData, resolveListState } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { UsersClient } from '@nocobase/app-plugin-users/client/user-client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import {
  Outlet,
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router';
import {
  DataTable,
  DataTableColumnHeader,
  DataTableFilter,
  DataTableSearch,
} from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import { useTableUrlState } from '#hooks/use-table-url-state';
import {
  getCrmLeadOptions,
  useCrmRows,
  type CrmApiClient,
  type CrmLead,
  type CrmLeadOptions,
} from './model.js';
import type { LeadsInboxOutletContext } from './leads-context.js';
import { leadLabelTone, leadLabels } from './lead-utils.js';
import { MailLeadIntake } from './mail-lead-intake.js';

const SORT_COLUMNS = ['title', 'companyId', 'ownerId'] as const;
const ALL_LABELS = '__all_labels__';
const EMPTY_OPTIONS: CrmLeadOptions = { companies: [], contacts: [] };

export default function CrmLeadsInboxPage(): ReactElement {
  const { t } = useTranslation();
  const { session } = useAuthentication();
  const navigate = useNavigate();
  const { api, rows, loading, errorCause, errorStatus, reload } = useLeads();
  const { can: canCreateLead } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'create',
  });
  const { can: canEditLead } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'edit',
  });
  const { can: canLinkTask } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'linkTask',
  });
  const { can: canCreateTask } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });
  const { can: canEditTask } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'edit',
  });
  const viewRelatedPermission = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'viewRelated',
  });
  const userReadPermission = useCan({
    resource: { type: 'user', id: '*' },
    action: 'read',
  });
  const optionsPurpose = viewRelatedPermission.can ? 'viewRelated' : undefined;
  const [relatedOptions, setRelatedOptions] = useState(EMPTY_OPTIONS);
  const [relatedOptionsError, setRelatedOptionsError] = useState(false);
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  useEffect(() => {
    let active = true;
    if (!optionsPurpose) {
      // oxlint-disable-next-line react/set-state-in-effect -- Drop cached related values when permission is revoked.
      setRelatedOptions(EMPTY_OPTIONS);
      setRelatedOptionsError(false);
      return () => {
        active = false;
      };
    }
    void getCrmLeadOptions(api, optionsPurpose).then(
      (options) => {
        if (!active) return;
        setRelatedOptions(options);
        setRelatedOptionsError(false);
      },
      () => {
        if (!active) return;
        setRelatedOptions(EMPTY_OPTIONS);
        setRelatedOptionsError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [api, optionsPurpose]);

  const search = params.get('q')?.trim() ?? '';
  const selectedLabel = params.get('label') ?? '';
  const queueFilter = params.get('queue') === 'inbox' ? 'inbox' : 'all';
  const ownerFilter = params.get('owner') === 'mine' ? 'mine' : 'everyone';
  const userId = session?.user.id ? String(session.user.id) : '';
  const ownerIds = useMemo(
    () => rows.map((lead) => lead.ownerId).filter(Boolean),
    [rows],
  );
  const ownerNames = useLeadOwnerNames(api, ownerIds, userReadPermission.can);
  const ownerName = useCallback(
    (lead: CrmLead): string => {
      if (!lead.ownerId) return '—';
      if (lead.ownerId === userId) {
        return session?.user.name || session?.user.email || t('crm.leads.you');
      }
      return ownerNames[lead.ownerId] || t('crm.leads.otherOwner');
    },
    [ownerNames, session?.user.email, session?.user.name, t, userId],
  );

  const companyNames = useMemo(
    () =>
      new Map(
        relatedOptions.companies.map((company) => [company.id, company.name]),
      ),
    [relatedOptions.companies],
  );
  const contactNames = useMemo(
    () =>
      new Map(
        relatedOptions.contacts.map((contact) => [
          contact.id,
          `${contact.firstName} ${contact.lastName}`.trim(),
        ]),
      ),
    [relatedOptions.contacts],
  );
  const labelOptions = useMemo(
    () =>
      [...new Set(rows.flatMap((lead) => leadLabels(lead)))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [rows],
  );
  const filteredRows = useMemo(() => {
    const query = search.toLocaleLowerCase();
    return rows.filter((lead) => {
      if (
        queueFilter === 'inbox' &&
        (lead.convertedOpportunityId || lead.rejectedAt)
      )
        return false;
      if (ownerFilter === 'mine' && (!userId || lead.ownerId !== userId))
        return false;
      const labels = leadLabels(lead);
      if (selectedLabel && !labels.includes(selectedLabel)) return false;
      if (!query) return true;
      const haystack = [
        lead.title,
        lead.contactId ? contactNames.get(lead.contactId) : '',
        lead.companyId ? companyNames.get(lead.companyId) : '',
        lead.intakeSummary ?? '',
        lead.requestedOutcome ?? '',
        ...labels,
      ]
        .join(' ')
        .toLocaleLowerCase();
      return haystack.includes(query);
    });
  }, [
    companyNames,
    contactNames,
    ownerFilter,
    queueFilter,
    rows,
    search,
    selectedLabel,
    userId,
  ]);
  const activeFilters = Boolean(
    search || selectedLabel || ownerFilter === 'mine',
  );
  const tableState = useTableUrlState({
    sortColumns: SORT_COLUMNS,
    defaultSorting: [{ id: 'title', desc: false }],
    rowCount: filteredRows.length,
  });
  const listState = resolveListState(
    {
      // A failed first load reads as an error, never as an empty list; a
      // failed refresh keeps the rows already loaded and shows the warning.
      data: errorCause && rows.length === 0 ? undefined : rows,
      error: errorCause,
      isPending: loading && rows.length === 0,
    },
    filteredRows.length,
    activeFilters,
  );
  const visibleRows = listStateShowsData(listState) ? filteredRows : [];

  const changeParam = (
    key: string,
    value: string,
    defaultValue: string,
  ): void => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === defaultValue) next.delete(key);
        else next.set(key, value);
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  };
  const clearFilters = (): void => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('q');
        next.delete('label');
        next.delete('owner');
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  const columns = useMemo<ColumnDef<CrmLead>[]>(
    () => [
      {
        accessorKey: 'title',
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t('crm.leads.name')} />
        ),
        enableHiding: false,
        cell: ({ row }) => (
          <div className='flex min-w-0 items-center gap-2'>
            <RecordLink
              to={{ pathname: row.original.id, search: location.search }}
              className='block max-w-64 truncate'
              title={row.original.title}
            >
              {row.original.title}
            </RecordLink>
            {row.original.convertedOpportunityId ? (
              <StatusBadge tone='success'>
                {t('crm.leads.converted')}
              </StatusBadge>
            ) : null}
          </div>
        ),
      },
      {
        id: 'contact',
        accessorFn: (lead) =>
          lead.contactId ? (contactNames.get(lead.contactId) ?? '') : '',
        header: t('crm.leads.contact'),
        cell: ({ row }) =>
          row.original.contactId
            ? (contactNames.get(row.original.contactId) ?? '—')
            : '—',
      },
      {
        accessorKey: 'companyId',
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t('crm.leads.company')}
          />
        ),
        cell: ({ row }) =>
          row.original.companyId
            ? (companyNames.get(row.original.companyId) ?? '—')
            : '—',
      },
      {
        accessorKey: 'ownerId',
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t('crm.leads.owner')} />
        ),
        cell: ({ row }) => (
          <span
            className='block max-w-40 truncate'
            title={ownerName(row.original)}
          >
            {ownerName(row.original)}
          </span>
        ),
      },
      {
        id: 'labels',
        accessorFn: (lead) => leadLabels(lead).join(', '),
        header: t('crm.leads.labels'),
        enableSorting: false,
        cell: ({ row }) => <LabelList labels={leadLabels(row.original)} />,
      },
      {
        id: 'actions',
        header: () => <span className='sr-only'>{t('crm.actions')}</span>,
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
          const lead = row.original;
          const base = `/crm/leads/${encodeURIComponent(lead.id)}`;
          return (
            <RowActions
              label={t('crm.actionsFor', { subject: lead.title })}
              actions={[
                {
                  key: 'view',
                  label: t('crm.view'),
                  render: (
                    <Link to={{ pathname: base, search: location.search }} />
                  ),
                },
                canEditLead && {
                  key: 'edit',
                  label: t('crm.edit'),
                  render: (
                    <Link
                      to={{
                        pathname: `${base}/edit-labels`,
                        search: location.search,
                      }}
                    />
                  ),
                },
                canCreateTask && {
                  key: 'createTask',
                  label: t('crm.leads.createTask'),
                  render: (
                    <Link
                      to={{
                        pathname: `${base}/create-task`,
                        search: location.search,
                      }}
                    />
                  ),
                },
                canLinkTask &&
                  canEditTask && {
                    key: 'linkTask',
                    label: t('crm.leads.linkTask'),
                    render: (
                      <Link
                        to={{
                          pathname: `${base}/link-task`,
                          search: location.search,
                        }}
                      />
                    ),
                  },
              ]}
            />
          );
        },
      },
    ],
    [
      canCreateTask,
      canEditLead,
      canEditTask,
      canLinkTask,
      companyNames,
      contactNames,
      location.search,
      ownerName,
      t,
    ],
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.leads.title')}
        description={t('crm.leads.count', { count: rows.length })}
        actions={
          canCreateLead ? (
            <Button
              onClick={() =>
                void navigate({ pathname: 'new', search: location.search })
              }
            >
              <Plus data-icon='inline-start' aria-hidden='true' />
              {t('crm.leads.new')}
            </Button>
          ) : undefined
        }
      />
      <MailLeadIntake leads={rows} onCaptured={reload} />
      <Tabs
        value={queueFilter}
        onValueChange={(value) => changeParam('queue', String(value), 'all')}
      >
        <TabsList aria-label={t('crm.leads.views')}>
          <TabsTrigger value='all'>{t('crm.leads.queueAll')}</TabsTrigger>
          <TabsTrigger value='inbox'>{t('crm.leads.queueInbox')}</TabsTrigger>
        </TabsList>
      </Tabs>
      <DataTable
        {...tableState}
        columns={columns}
        data={visibleRows}
        getRowId={(lead) => lead.id}
        loading={loading}
        listState={listState}
        onRetry={() => void reload()}
        search={
          <DataTableSearch
            value={search}
            onSearch={(value) => changeParam('q', value, '')}
            label={t('crm.leads.search')}
          />
        }
        filters={
          <>
            <DataTableFilter label={t('crm.leads.labels')}>
              <Select
                value={selectedLabel || ALL_LABELS}
                onValueChange={(value) =>
                  changeParam('label', String(value), ALL_LABELS)
                }
              >
                <SelectTrigger
                  id='crm-leads-label-filter'
                  aria-label={t('crm.leads.labelPlaceholder')}
                >
                  <SelectValue>
                    {(value: unknown) =>
                      value === ALL_LABELS
                        ? t('crm.leads.allLabels')
                        : typeof value === 'string'
                          ? value
                          : ''
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_LABELS}>
                    {t('crm.leads.allLabels')}
                  </SelectItem>
                  {labelOptions.map((label) => (
                    <SelectItem key={label} value={label}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </DataTableFilter>
            <DataTableFilter label={t('crm.leads.owner')}>
              <Select
                value={ownerFilter}
                onValueChange={(value) =>
                  changeParam('owner', String(value), 'everyone')
                }
              >
                <SelectTrigger
                  id='crm-leads-owner-filter'
                  aria-label={t('crm.leads.owner')}
                >
                  <SelectValue>
                    {(value: unknown) =>
                      value === 'mine'
                        ? t('crm.leads.myLeads')
                        : t('crm.leads.everyone')
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='everyone'>
                    {t('crm.leads.everyone')}
                  </SelectItem>
                  <SelectItem value='mine'>{t('crm.leads.myLeads')}</SelectItem>
                </SelectContent>
              </Select>
            </DataTableFilter>
          </>
        }
        filterCount={
          Number(Boolean(selectedLabel)) + Number(ownerFilter === 'mine')
        }
        filtered={activeFilters}
        onClearFilters={clearFilters}
        emptyMessage={
          activeFilters
            ? t('crm.leads.noResults')
            : queueFilter === 'inbox'
              ? t('crm.leads.inboxEmpty')
              : t('crm.leads.empty')
        }
        getColumnLabel={(column) =>
          column.id === 'title'
            ? t('crm.leads.name')
            : column.id === 'companyId'
              ? t('crm.leads.company')
              : column.id === 'ownerId'
                ? t('crm.leads.owner')
                : column.id === 'actions'
                  ? t('crm.actions')
                  : column.id
        }
        renderCard={(row, card) => (
          <div className='grid gap-3 rounded-lg border bg-card p-4'>
            <div className='flex min-w-0 items-start justify-between gap-3'>
              <div className='min-w-0'>
                <RecordLink
                  to={{ pathname: row.original.id, search: location.search }}
                  className='block max-w-full truncate'
                  title={row.original.title}
                >
                  {row.original.title}
                </RecordLink>
                {row.original.convertedOpportunityId ? (
                  <StatusBadge tone='success' className='mt-1'>
                    {t('crm.leads.converted')}
                  </StatusBadge>
                ) : null}
              </div>
              {card.actions}
            </div>
            <dl className='grid min-w-0 gap-2 text-sm'>
              <CardValue
                label={t('crm.leads.contact')}
                value={
                  row.original.contactId
                    ? (contactNames.get(row.original.contactId) ?? '')
                    : ''
                }
              />
              <CardValue
                label={t('crm.leads.company')}
                value={
                  row.original.companyId
                    ? (companyNames.get(row.original.companyId) ?? '')
                    : ''
                }
              />
              <CardValue
                label={t('crm.leads.owner')}
                value={ownerName(row.original)}
              />
              <div className='grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] items-start gap-2'>
                <dt className='text-muted-foreground'>
                  {t('crm.leads.labels')}
                </dt>
                <dd className='min-w-0'>
                  <LabelList labels={leadLabels(row.original)} />
                </dd>
              </div>
            </dl>
          </div>
        )}
      />
      {relatedOptionsError ? (
        <p className='text-sm text-muted-foreground' role='status'>
          {t('crm.leads.relatedLoadFailed')}
        </p>
      ) : null}
      <Outlet
        context={
          {
            companies: relatedOptions.companies,
            contacts: relatedOptions.contacts,
            api,
            leads: rows,
            loading,
            errorStatus,
            refreshLeads: reload,
          } satisfies LeadsInboxOutletContext
        }
      />
    </PageContainer>
  );
}

function useLeads() {
  return useCrmRows<CrmLead>('crmLeads', { limit: 100 });
}

function useLeadOwnerNames(
  api: CrmApiClient,
  ownerIds: readonly string[],
  allowed: boolean,
): Readonly<Record<string, string>> {
  const uniqueIds = useMemo(() => [...new Set(ownerIds)].sort(), [ownerIds]);
  const idKey = useMemo(() => uniqueIds.join('\u0000'), [uniqueIds]);
  const [result, setResult] = useState<{
    readonly idKey: string;
    readonly names: Readonly<Record<string, string>>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (!allowed || uniqueIds.length === 0) return;
    const users = new UsersClient(api);
    const chunks: string[][] = [];
    for (let index = 0; index < uniqueIds.length; index += 100) {
      chunks.push(uniqueIds.slice(index, index + 100));
    }
    void Promise.all(
      chunks.map((chunk) => users.listScopeCandidates({ ids: chunk })),
    )
      .then((pages) => {
        if (!active) return;
        setResult({
          idKey,
          names: Object.fromEntries(
            pages.flatMap((page) =>
              page.items.map((person) => [person.id, person.name]),
            ),
          ),
        });
      })
      .catch(() => {
        if (active) setResult({ idKey, names: {} });
      });
    return () => {
      active = false;
    };
  }, [allowed, api, idKey, uniqueIds]);

  return allowed && result?.idKey === idKey ? result.names : {};
}

function LabelList({
  labels,
}: {
  readonly labels: readonly string[];
}): ReactElement {
  if (labels.length === 0)
    return <span className='text-muted-foreground'>—</span>;
  return (
    <span className='flex min-w-0 flex-wrap gap-1.5'>
      {labels.map((label) => (
        <StatusBadge
          key={label}
          tone={leadLabelTone(label)}
          className='max-w-40 truncate'
          title={label}
        >
          {label}
        </StatusBadge>
      ))}
    </span>
  );
}

function CardValue({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <div className='grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-2'>
      <dt className='text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 truncate' title={value || undefined}>
        {value || t('crm.leads.emptyValue')}
      </dd>
    </div>
  );
}
