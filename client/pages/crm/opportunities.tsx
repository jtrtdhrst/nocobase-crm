import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { CalendarClock, Handshake, Target, TrendingUp, X } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import {
  useLocation,
  useNavigate,
  useOutlet,
  useSearchParams,
} from 'react-router';
import { useIsMobile } from '#hooks/use-mobile';
import { useTableUrlState } from '#hooks/use-table-url-state';
import {
  DataTable,
  DataTableColumnHeader,
  DataTableFilter,
  DataTableSearch,
} from '#components/data-table';
import { DataTableFilterSheet } from '#components/data-table/filters';
import { DatePicker } from '#components/date-picker';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { StatCard } from '#components/stat-card';
import { StatusBadge } from '#components/status-badge';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { Label } from '#components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import {
  createCrmRecord,
  fireOpportunity,
  FINAL_STAGES,
  NEXT_TRANSITION,
  OPPORTUNITY_STAGES,
  moveOpportunityToStage,
  transitionsForStageMove,
  dateToDateOnly,
  parseDateOnly,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
  type CrmOpportunity,
} from './model.js';
import { OpportunitiesKanban } from './opportunities-kanban.js';
import {
  closeDateState,
  formatDateOnly,
  formatMoney,
  opportunitySummary,
} from './opportunity-board-utils.js';
import { opportunityStageVisual } from './opportunity-stage.js';
import { CrmFormDialog, CrmSelectField, CrmTextField } from './shared.js';

const EMPTY = {
  title: '',
  amount: '',
  expectedCloseDate: '',
  currency: 'PLN',
  companyId: '',
  contactId: '',
};

const ALL_STAGES = 'all';
const SORT_COLUMNS = ['title', 'amountCents', 'expectedCloseDate'] as const;

type OpportunitiesView = 'kanban' | 'list';
type OwnerFilter = 'everyone' | 'mine';

/**
 * The page's own list state in the URL: the view, the search and the two
 * filters. A reload, a shared link or the return from a record's drawer keeps
 * them, and the browser's back button steps through them. Pagination and
 * sorting live beside them through `useTableUrlState`.
 */
function useOpportunityListState() {
  const [params, setParams] = useSearchParams();
  const view: OpportunitiesView =
    params.get('view') === 'list' ? 'list' : 'kanban';
  const query = params.get('q') ?? '';
  const requestedStage = params.get('stage');
  const stage =
    requestedStage && OPPORTUNITY_STAGES.includes(requestedStage as never)
      ? requestedStage
      : ALL_STAGES;
  const owner: OwnerFilter =
    params.get('owner') === 'mine' ? 'mine' : 'everyone';
  const update = useCallback(
    (next: {
      view?: OpportunitiesView;
      query?: string;
      stage?: string;
      owner?: OwnerFilter;
    }) => {
      setParams(
        (current) => {
          const result = new URLSearchParams(current);
          if (next.view !== undefined) {
            if (next.view === 'kanban') result.delete('view');
            else result.set('view', next.view);
          }
          if (next.query !== undefined) {
            if (next.query.trim()) result.set('q', next.query);
            else result.delete('q');
          }
          if (next.stage !== undefined) {
            if (next.stage === ALL_STAGES) result.delete('stage');
            else result.set('stage', next.stage);
          }
          if (next.owner !== undefined) {
            if (next.owner === 'everyone') result.delete('owner');
            else result.set('owner', next.owner);
          }
          // A changed filter starts the list at its first page.
          result.delete('page');
          return result;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return {
    view,
    query,
    stage,
    owner,
    setView: (value: OpportunitiesView) => update({ view: value }),
    setQuery: (value: string) => update({ query: value }),
    setStage: (value: string) => update({ stage: value }),
    setOwner: (value: OwnerFilter) => update({ owner: value }),
    clearFilters: () =>
      update({ query: '', stage: ALL_STAGES, owner: 'everyone' }),
  };
}

export default function CrmOpportunitiesPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { session } = useAuthentication();
  const location = useLocation();
  const navigate = useNavigate();
  const { api, rows, loading, error, errorStatus, reload } =
    useCrmRows<CrmOpportunity>('crmOpportunities');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [actionError, setActionError] = useState<string | null>(null);
  const {
    view,
    query,
    stage,
    owner,
    setView,
    setQuery,
    setStage,
    setOwner,
    clearFilters,
  } = useOpportunityListState();
  const tableUrl = useTableUrlState({ sortColumns: SORT_COLUMNS });
  const isPhone = useIsMobile();
  const [movingId, setMovingId] = useState<string | null>(null);
  const outlet = useOutlet({
    companies: companies.rows,
    contacts: contacts.rows,
    refreshOpportunities: reload,
    onOpportunityChanged: reload,
  });
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
  );
  const userId = session?.user.id ? String(session.user.id) : '';
  // "My deals" needs someone to mean; a shared link's `owner=mine` falls back to everyone until a user is signed in.
  const canFilterMine = Boolean(userId);
  const ownerFilter: OwnerFilter = canFilterMine ? owner : 'everyone';
  const filtered =
    Boolean(query.trim()) || stage !== ALL_STAGES || ownerFilter === 'mine';
  const errorCopy =
    errorStatus === 403
      ? t('crm.opportunities.loadDenied')
      : errorStatus === 401
        ? t('crm.opportunities.previewExpired')
        : (error ?? t('crm.opportunities.loadFailed'));
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((opportunity) => {
      if (ownerFilter === 'mine' && opportunity.ownerId !== userId)
        return false;
      if (stage !== ALL_STAGES && opportunity.stage !== stage) return false;
      if (!needle) return true;
      return [
        opportunity.title,
        opportunity.companyId
          ? (companyNames.get(opportunity.companyId) ?? '')
          : '',
        opportunity.currency ?? '',
        t(`crm.stage.${opportunity.stage}`),
      ].some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [companyNames, ownerFilter, query, rows, stage, t, userId]);
  const summary = useMemo(
    () => opportunitySummary(filteredRows, i18n.language),
    [filteredRows, i18n.language],
  );
  const overdue = useMemo(
    () =>
      filteredRows.filter(
        (opportunity) => closeDateState(opportunity) === 'overdue',
      ).length,
    [filteredRows],
  );
  const companyOptions = useMemo(
    () =>
      companies.rows.map((company) => ({
        value: company.id,
        label: company.name,
      })),
    [companies.rows],
  );
  const contactOptions = useMemo(
    () =>
      contacts.rows.map((contact) => ({
        value: contact.id,
        label: `${contact.firstName} ${contact.lastName}`,
      })),
    [contacts.rows],
  );
  const openPreview = (opportunity: CrmOpportunity): void => {
    void navigate({
      pathname: `${encodeURIComponent(opportunity.id)}/drawer`,
      search: location.search,
    });
  };

  const fire = async (
    opportunity: CrmOpportunity,
    transition: string,
  ): Promise<void> => {
    try {
      setActionError(null);
      await fireOpportunity(api, opportunity, transition);
      await reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : t('crm.failed'));
      // A refused transition may have moved the record's lifecycle version; read it again before a retry.
      await reload();
    }
  };

  const moveToStage = async (
    opportunity: CrmOpportunity,
    targetStage: string,
  ): Promise<void> => {
    if (transitionsForStageMove(opportunity.stage, targetStage) === null) {
      setActionError(t('crm.opportunities.stageMoveBlocked'));
      return;
    }
    try {
      setActionError(null);
      setMovingId(opportunity.id);
      await moveOpportunityToStage(api, opportunity, targetStage);
      await reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : t('crm.failed'));
      await reload();
    } finally {
      setMovingId(null);
    }
  };

  const columns: ColumnDef<CrmOpportunity>[] = [
    {
      accessorKey: 'title',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.opportunities.dealTitle')}
        />
      ),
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
      accessorKey: 'stage',
      header: t('crm.opportunities.stage'),
      cell: ({ row }) => (
        <StatusBadge tone={opportunityStageVisual(row.original.stage).tone}>
          {t(`crm.stage.${row.original.stage}`)}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'amountCents',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.opportunities.amount')}
          className='justify-end'
        />
      ),
      cell: ({ row }) => (
        <span className='block text-right tabular-nums'>
          {typeof row.original.amountCents === 'number' && row.original.currency
            ? formatMoney(
                row.original.amountCents,
                row.original.currency,
                i18n.language,
              )
            : '—'}
        </span>
      ),
    },
    {
      accessorKey: 'companyId',
      enableSorting: false,
      header: t('crm.opportunities.company'),
      cell: ({ row }) => (
        <span
          className='block max-w-52 truncate'
          title={
            row.original.companyId
              ? (companyNames.get(row.original.companyId) ?? '')
              : ''
          }
        >
          {row.original.companyId
            ? (companyNames.get(row.original.companyId) ?? '—')
            : '—'}
        </span>
      ),
    },
    {
      accessorKey: 'expectedCloseDate',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.opportunities.expectedCloseDate')}
        />
      ),
      cell: ({ row }) => {
        const label = formatDateOnly(
          row.original.expectedCloseDate,
          i18n.language,
        );
        const state = closeDateState(row.original);
        return (
          <span
            className={
              state === 'overdue'
                ? 'text-(--status-warning)'
                : 'text-muted-foreground'
            }
          >
            {label ?? '—'}
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => {
        const opportunity = row.original;
        const isFinal = FINAL_STAGES.has(opportunity.stage);
        const next = NEXT_TRANSITION[opportunity.stage];
        return (
          <RowActions
            label={t('crm.actionsFor', { subject: opportunity.title })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => openPreview(opportunity),
              },
              next
                ? {
                    key: 'advance',
                    label: t('crm.opportunities.advance'),
                    onClick: () => void fire(opportunity, next),
                  }
                : null,
              !isFinal
                ? {
                    key: 'lose',
                    label: t('crm.opportunities.lose'),
                    destructive: true,
                    onClick: () => void fire(opportunity, 'lose'),
                  }
                : null,
            ]}
          />
        );
      },
    },
  ];

  const submit = async (): Promise<void> => {
    const amount = Number.parseFloat(form.amount);
    await createCrmRecord(api, 'crmOpportunities', {
      title: form.title,
      companyId: form.companyId || undefined,
      contactId: form.contactId || undefined,
      currency: form.currency || undefined,
      amountCents: Number.isFinite(amount)
        ? Math.round(amount * 100)
        : undefined,
      expectedCloseDate: form.expectedCloseDate || undefined,
    });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  const stageLabel = (value: string): string =>
    value === ALL_STAGES
      ? t('crm.opportunities.allStages')
      : t(`crm.stage.${value}`);

  // One set of controls for both views: the list hands them to DataTable, which gives them its toolbar
  // (and the phone's filter sheet), while the board has no table to host them and lays them out itself.
  const searchBox = (
    <DataTableSearch
      value={query}
      onSearch={setQuery}
      label={t('crm.opportunities.search')}
    />
  );
  const filterControls = (
    <>
      <DataTableFilter label={t('crm.opportunities.stage')}>
        <Select
          value={stage}
          onValueChange={(value) => setStage(String(value))}
        >
          <SelectTrigger
            id='crm-opportunities-stage-filter'
            aria-label={t('crm.opportunities.stage')}
          >
            <SelectValue>
              {(value: unknown) => stageLabel(String(value))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_STAGES}>
              {t('crm.opportunities.allStages')}
            </SelectItem>
            {OPPORTUNITY_STAGES.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`crm.stage.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </DataTableFilter>
      <DataTableFilter label={t('crm.opportunities.owner')}>
        <Select
          value={ownerFilter}
          onValueChange={(value) =>
            setOwner(value === 'mine' ? 'mine' : 'everyone')
          }
        >
          <SelectTrigger
            id='crm-opportunities-owner-filter'
            aria-label={t('crm.opportunities.owner')}
          >
            <SelectValue>
              {(value: unknown) =>
                value === 'mine'
                  ? t('crm.opportunities.mine')
                  : t('crm.opportunities.everyone')
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='everyone'>
              {t('crm.opportunities.everyone')}
            </SelectItem>
            <SelectItem value='mine' disabled={!canFilterMine}>
              {t('crm.opportunities.mine')}
            </SelectItem>
          </SelectContent>
        </Select>
      </DataTableFilter>
    </>
  );
  const appliedFilterCount =
    (stage === ALL_STAGES ? 0 : 1) + (ownerFilter === 'mine' ? 1 : 0);
  const viewSwitch = (
    <Tabs
      value={view}
      onValueChange={(next: string) => {
        if (next === 'list' || next === 'kanban') setView(next);
      }}
    >
      <TabsList aria-label={t('crm.opportunities.view')}>
        <TabsTrigger value='list'>
          {t('crm.opportunities.viewList')}
        </TabsTrigger>
        <TabsTrigger value='kanban'>
          {t('crm.opportunities.viewKanban')}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
  const countLabel = t('crm.opportunities.filteredCount', {
    count: filteredRows.length,
  });
  const clearFiltersButton = filtered ? (
    <Button type='button' variant='outline' onClick={clearFilters}>
      <X aria-hidden='true' />
      {t('crm.opportunities.clearFilters')}
    </Button>
  ) : null;

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.opportunities.title')}
        description={t('crm.opportunities.description')}
        actions={
          <Button onClick={() => setOpen(true)}>
            {t('crm.opportunities.new')}
          </Button>
        }
      />
      {actionError ? (
        <Alert>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            <span className='min-w-0 flex-1'>{actionError}</span>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              aria-label={t('crm.dismiss')}
              onClick={() => setActionError(null)}
            >
              <X aria-hidden='true' />
              {t('crm.dismiss')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {/* The figures are a desktop aid; a phone keeps its first screen for the deals themselves (M1.1). */}
      <div className='hidden gap-3 sm:grid sm:grid-cols-2 xl:grid-cols-4'>
        <StatCard
          label={t('crm.opportunities.openPipeline')}
          value={summary.openValue.join(' · ') || '—'}
          hint={t('crm.opportunities.activeDeals', {
            count: summary.active,
          })}
          icon={TrendingUp}
          tone='info'
        />
        <StatCard
          label={t('crm.opportunities.totalDeals')}
          value={summary.total}
          hint={t('crm.opportunities.dealBreakdown', {
            active: summary.active,
            won: summary.won,
            lost: summary.lost,
          })}
          icon={Target}
        />
        <StatCard
          label={t('crm.opportunities.wonValue')}
          value={summary.wonValue.join(' · ') || '—'}
          hint={t('crm.opportunities.wonDeals', { count: summary.won })}
          icon={Handshake}
          tone='success'
        />
        <StatCard
          label={t('crm.opportunities.pastCloseDate')}
          value={overdue}
          hint={t('crm.opportunities.pastCloseDateHint')}
          icon={CalendarClock}
          tone={overdue > 0 ? 'warning' : 'neutral'}
        />
      </div>
      {view === 'kanban' ? (
        <div className='flex min-w-0 flex-col gap-4'>
          <div className='flex flex-wrap items-center gap-2'>
            <div className='flex min-w-0 flex-1 basis-40 md:max-w-sm'>
              {searchBox}
            </div>
            {isPhone ? (
              <DataTableFilterSheet count={appliedFilterCount}>
                {filterControls}
              </DataTableFilterSheet>
            ) : (
              filterControls
            )}
            {clearFiltersButton}
            <div className='ms-auto flex items-center gap-2'>
              <span className='hidden text-xs text-muted-foreground tabular-nums sm:inline'>
                {countLabel}
              </span>
              {viewSwitch}
            </div>
          </div>
          {error ? (
            <Alert variant='destructive'>
              <AlertDescription className='flex flex-wrap items-center gap-2'>
                <span className='min-w-0 flex-1'>{errorCopy}</span>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  onClick={() => void reload()}
                >
                  {t('crm.opportunities.retry')}
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <OpportunitiesKanban
              rows={filteredRows}
              loading={loading}
              companyNames={companyNames}
              movingId={movingId}
              onMove={(opportunity, targetStage) =>
                void moveToStage(opportunity, targetStage)
              }
              onView={openPreview}
            />
          )}
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filteredRows}
          loading={loading}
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
          search={searchBox}
          filters={filterControls}
          filterCount={appliedFilterCount}
          summary={countLabel}
          toolbar={() => viewSwitch}
          filtered={filtered}
          onClearFilters={clearFilters}
          paginationState={tableUrl.paginationState}
          onPaginationChange={tableUrl.onPaginationChange}
          sortingState={tableUrl.sortingState}
          onSortingChange={tableUrl.onSortingChange}
          sortableColumns={tableUrl.sortableColumns}
          pageSizeOptions={tableUrl.pageSizeOptions}
          getColumnLabel={(column) =>
            column.id === 'title'
              ? t('crm.opportunities.dealTitle')
              : column.id === 'amountCents'
                ? t('crm.opportunities.amount')
                : column.id === 'expectedCloseDate'
                  ? t('crm.opportunities.expectedCloseDate')
                  : column.id
          }
          emptyMessage={
            filtered
              ? t('crm.opportunities.noResults')
              : t('crm.opportunities.empty')
          }
          renderCard={(row, card) => {
            const dateLabel = formatDateOnly(
              row.original.expectedCloseDate,
              i18n.language,
            );
            const dateState = closeDateState(row.original);
            const companyName = row.original.companyId
              ? companyNames.get(row.original.companyId)
              : undefined;
            return (
              <div className='flex min-w-0 items-start gap-3'>
                <div className='min-w-0 flex-1 space-y-2'>
                  <RecordLink
                    to={{
                      pathname: `${encodeURIComponent(row.original.id)}/drawer`,
                      search: location.search,
                    }}
                    className='block break-words font-medium'
                  >
                    {row.original.title}
                  </RecordLink>
                  <div className='flex flex-wrap items-center gap-2'>
                    <StatusBadge
                      tone={opportunityStageVisual(row.original.stage).tone}
                    >
                      {t(`crm.stage.${row.original.stage}`)}
                    </StatusBadge>
                    {dateLabel ? (
                      <span
                        className={
                          dateState
                            ? 'text-xs font-medium text-(--status-warning)'
                            : 'text-xs text-muted-foreground'
                        }
                      >
                        {dateLabel}
                      </span>
                    ) : null}
                    <span className='ms-auto text-sm font-semibold tabular-nums'>
                      {typeof row.original.amountCents === 'number' &&
                      row.original.currency
                        ? formatMoney(
                            row.original.amountCents,
                            row.original.currency,
                            i18n.language,
                          )
                        : '—'}
                    </span>
                  </div>
                  <p
                    className='truncate text-sm text-muted-foreground'
                    title={companyName ?? undefined}
                  >
                    {companyName ?? '—'}
                  </p>
                </div>
                {card.actions}
              </div>
            );
          }}
        />
      )}
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.opportunities.new')}
        onSubmit={submit}
      >
        <CrmTextField
          label={t('crm.opportunities.dealTitle')}
          name='title'
          required
          value={form.title}
          onChange={set('title')}
        />
        <CrmTextField
          label={t('crm.opportunities.amount')}
          name='amount'
          type='number'
          value={form.amount}
          onChange={set('amount')}
        />
        <CrmTextField
          label={t('crm.opportunities.currency')}
          name='currency'
          value={form.currency}
          onChange={set('currency')}
        />
        <div className='space-y-2'>
          <Label htmlFor='expected-close-date'>
            {t('crm.opportunities.expectedCloseDate')}
          </Label>
          <DatePicker
            id='expected-close-date'
            value={parseDateOnly(form.expectedCloseDate)}
            onChange={(date) => set('expectedCloseDate')(dateToDateOnly(date))}
            placeholder={t('crm.opportunities.chooseExpectedCloseDate')}
            clearLabel={t('crm.opportunities.clearExpectedCloseDate')}
            clearable
          />
        </div>
        <CrmSelectField
          label={t('crm.opportunities.company')}
          name='companyId'
          value={form.companyId}
          onChange={set('companyId')}
          options={companyOptions}
        />
        <CrmSelectField
          label={t('crm.opportunities.contact')}
          name='contactId'
          value={form.contactId}
          onChange={set('contactId')}
          options={contactOptions}
        />
      </CrmFormDialog>
      {outlet}
    </PageContainer>
  );
}
