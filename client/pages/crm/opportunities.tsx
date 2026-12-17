import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { CalendarClock, Handshake, Target, TrendingUp, X } from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import { useLocation, useNavigate, useOutlet } from 'react-router';
import {
  DataTable,
  DataTableColumnHeader,
  DataTableFilter,
  DataTableSearch,
} from '#components/data-table';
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

export default function CrmOpportunitiesPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { session } = useAuthentication();
  const location = useLocation();
  const navigate = useNavigate();
  const { api, rows, loading, error, reload } =
    useCrmRows<CrmOpportunity>('crmOpportunities');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [actionError, setActionError] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'kanban'>('kanban');
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState(ALL_STAGES);
  const [owner, setOwner] = useState<'everyone' | 'mine'>('everyone');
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
  const filtered =
    Boolean(query.trim()) || stage !== ALL_STAGES || owner === 'mine';
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((opportunity) => {
      if (owner === 'mine' && (!userId || opportunity.ownerId !== userId))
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
  }, [companyNames, owner, query, rows, stage, t, userId]);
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
  const clearFilters = (): void => {
    setQuery('');
    setStage(ALL_STAGES);
    setOwner('everyone');
  };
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
      {error ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            <span className='min-w-0 flex-1'>{error}</span>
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
      ) : null}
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
      <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'>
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
      <Tabs
        value={view}
        onValueChange={(next: string) => {
          if (next === 'list' || next === 'kanban') setView(next);
        }}
      >
        <div className='flex flex-col gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <div className='w-full min-w-48 sm:max-w-80'>
              <DataTableSearch
                value={query}
                onSearch={setQuery}
                label={t('crm.opportunities.search')}
              />
            </div>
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
                value={owner}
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
                  <SelectItem value='mine'>
                    {t('crm.opportunities.mine')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </DataTableFilter>
            {filtered ? (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                onClick={clearFilters}
              >
                <X aria-hidden='true' />
                {t('crm.opportunities.clearFilters')}
              </Button>
            ) : null}
            <div className='ms-auto flex items-center gap-2'>
              <span className='hidden text-xs text-muted-foreground tabular-nums sm:inline'>
                {t('crm.opportunities.filteredCount', {
                  count: filteredRows.length,
                })}
              </span>
              <TabsList aria-label={t('crm.opportunities.view')}>
                <TabsTrigger value='list'>
                  {t('crm.opportunities.viewList')}
                </TabsTrigger>
                <TabsTrigger value='kanban'>
                  {t('crm.opportunities.viewKanban')}
                </TabsTrigger>
              </TabsList>
            </div>
          </div>
        </div>
        {view === 'kanban' ? (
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
        ) : (
          <DataTable
            columns={columns}
            data={filteredRows}
            loading={loading}
            filtered={filtered}
            onClearFilters={clearFilters}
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
                        <span className='text-xs text-muted-foreground'>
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
                    <p className='truncate text-sm text-muted-foreground'>
                      {row.original.companyId
                        ? (companyNames.get(row.original.companyId) ?? '—')
                        : '—'}
                    </p>
                  </div>
                  {card.actions}
                </div>
              );
            }}
          />
        )}
      </Tabs>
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
