import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useLocation, useNavigate, useOutlet } from 'react-router';
import { DataTable } from '#components/data-table';
import { DatePicker } from '#components/date-picker';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#components/ui/alert-dialog';
import { Button } from '#components/ui/button';
import { Label } from '#components/ui/label';
import { Input } from '#components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import {
  createCrmRecord,
  deleteCrmOpportunity,
  fireOpportunity,
  FINAL_STAGES,
  moveOpportunityToStage,
  NEXT_TRANSITION,
  transitionsForStageMove,
  dateToDateOnly,
  parseDateOnly,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
  type CrmOpportunity,
  type CrmTask,
} from './model.js';
import { getOpportunityActivitySummary } from './opportunity-board-utils.js';
import { OpportunitiesKanban } from './opportunities-kanban.js';
import { CrmFormDialog, CrmSelectField, CrmTextField } from './shared.js';

const EMPTY = {
  title: '',
  amount: '',
  expectedCloseDate: '',
  currency: 'PLN',
  companyId: '',
  contactId: '',
};

const STAGE_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  new: 'info',
  qualified: 'info',
  proposal: 'warning',
  negotiation: 'warning',
  won: 'success',
  lost: 'neutral',
};

export default function CrmOpportunitiesPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { session } = useAuthentication();
  const advancePermission = useCan({
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'advance',
  });
  const deletePermission = useCan({
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'delete',
  });
  const taskReadPermission = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'view',
  });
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
  const [mineOnly, setMineOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'open' | 'won' | 'lost' | 'all'>('open');
  const [movingId, setMovingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CrmOpportunity | null>(null);
  const [taskResult, setTaskResult] = useState<{
    readonly key: string;
    readonly tasks: readonly CrmTask[];
    readonly error?: unknown;
  } | null>(null);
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
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((opportunity) => {
      if (mineOnly && (!userId || opportunity.ownerId !== userId)) return false;
      if (!needle) return true;
      return [
        opportunity.title,
        opportunity.companyId
          ? (companyNames.get(opportunity.companyId) ?? '')
          : '',
        opportunity.currency ?? '',
      ].some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [companyNames, mineOnly, query, rows, userId]);
  const activeCount = filteredRows.filter(
    (opportunity) =>
      opportunity.stage !== 'won' && opportunity.stage !== 'lost',
  ).length;
  const wonCount = filteredRows.filter((opportunity) => opportunity.stage === 'won').length;
  const lostCount = filteredRows.filter((opportunity) => opportunity.stage === 'lost').length;
  const visibleRows = useMemo(
    () =>
      filteredRows.filter((opportunity) => {
        if (statusFilter === 'all') return true;
        if (statusFilter === 'open') return !FINAL_STAGES.has(opportunity.stage);
        return opportunity.stage === statusFilter;
      }),
    [filteredRows, statusFilter],
  );
  const opportunityIdsKey = useMemo(
    () => filteredRows.map((opportunity) => opportunity.id).sort().join('\u0000'),
    [filteredRows],
  );

  // Load linked tasks only when the viewer has the CRM task-read grant.
  useEffect(() => {
    if (!taskReadPermission.can || !opportunityIdsKey) return;
    const controller = new AbortController();
    const ids = opportunityIdsKey.split('\u0000');
    void api.request<unknown>({
      path: '/crmTasks/findMany',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filter: { opportunityId: { $in: ids } }, limit: 100 }),
      signal: controller.signal,
    }).then((body) => {
      if (controller.signal.aborted) return;
      const outer = body as { data?: unknown } | null;
      const data = outer?.data;
      const nested = data as { data?: unknown } | null;
      const taskRows = Array.isArray(body)
        ? body
        : Array.isArray(data)
          ? data
          : Array.isArray(nested?.data)
            ? nested.data
            : [];
      setTaskResult({
        key: opportunityIdsKey,
        tasks: taskRows as CrmTask[],
      });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setTaskResult({ key: opportunityIdsKey, tasks: [], error: cause });
      }
    });
    return () => controller.abort();
  }, [api, opportunityIdsKey, taskReadPermission.can]);

  const showTaskSummary =
    taskReadPermission.can &&
    taskResult?.key === opportunityIdsKey &&
    !taskResult.error;
  const tasksByOpportunity = useMemo(() => {
    const grouped = new Map<string, CrmTask[]>();
    if (!showTaskSummary || !taskResult) return grouped;
    for (const task of taskResult.tasks) {
      if (!task.opportunityId) continue;
      const current = grouped.get(task.opportunityId) ?? [];
      current.push(task);
      grouped.set(task.opportunityId, current);
    }
    return grouped;
  }, [showTaskSummary, taskResult]);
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
    }
  };

  const confirmDelete = async (): Promise<void> => {
    if (!deleting) return;
    try {
      setActionError(null);
      await deleteCrmOpportunity(api, deleting.id);
      setDeleting(null);
      await reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : t('crm.failed'));
    }
  };

  const activityText = (opportunity: CrmOpportunity): string => {
    if (!showTaskSummary) return '—';
    const summary = getOpportunityActivitySummary(
      tasksByOpportunity.get(opportunity.id) ?? [],
    );
    if (summary.kind === 'none') return t('crm.opportunities.activityNone');
    if (summary.kind === 'unscheduled') {
      return t('crm.opportunities.activityNotScheduled', {
        subject: summary.task?.subject ?? '',
      });
    }
    const date = summary.task?.dueAt
      ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
          new Date(summary.task.dueAt),
        )
      : '';
    return t(
      summary.overdue
        ? 'crm.opportunities.activityOverdue'
        : summary.today
          ? 'crm.opportunities.activityToday'
          : 'crm.opportunities.activityUpcoming',
    ) + (date ? `: ${date} · ${summary.task?.subject ?? ''}` : '');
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
      header: t('crm.opportunities.dealTitle'),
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
        <StatusBadge tone={STAGE_TONES[row.original.stage] ?? 'neutral'}>
          {t(`crm.stage.${row.original.stage}`)}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'amountCents',
      header: t('crm.opportunities.amount'),
      cell: ({ row }) =>
        `${((row.original.amountCents ?? 0) / 100).toFixed(2)} ${row.original.currency ?? ''}`,
    },
    {
      accessorKey: 'companyId',
      header: t('crm.opportunities.company'),
      cell: ({ row }) =>
        row.original.companyId
          ? (companyNames.get(row.original.companyId) ?? '—')
          : '—',
    },
    {
      id: 'activity',
      header: t('crm.opportunities.nextActivity'),
      cell: ({ row }) => activityText(row.original),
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
              advancePermission.can && next && opportunity.stage !== 'negotiation'
                ? {
                    key: 'advance',
                    label: t('crm.opportunities.advance'),
                    onClick: () => void fire(opportunity, next),
                  }
                : null,
              advancePermission.can && !isFinal && opportunity.stage === 'negotiation'
                ? {
                    key: 'win',
                    label: t('crm.opportunities.markWon'),
                    onClick: () => void fire(opportunity, 'win'),
                  }
                : null,
              advancePermission.can && !isFinal
                ? {
                    key: 'lose',
                    label: t('crm.opportunities.markLost'),
                    onClick: () => void fire(opportunity, 'lose'),
                  }
                : null,
              deletePermission.can
                ? {
                    key: 'delete',
                    label: t('crm.opportunities.delete'),
                    destructive: true,
                    onClick: () => setDeleting(opportunity),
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
      {error || actionError ? (
        <p className='text-sm text-destructive'>{error ?? actionError}</p>
      ) : null}
      <div className='flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-3 shadow-xs'>
        <div className='flex min-w-0 items-center gap-3'>
          <span
            className='size-2.5 shrink-0 rounded-full bg-primary'
            aria-hidden='true'
          />
          <p className='text-sm font-semibold tabular-nums'>
            {t('crm.opportunities.filteredCount', {
              count: filteredRows.length,
            })}
          </p>
          <span className='text-xs text-muted-foreground'>
            {t('crm.opportunities.activeCount', { count: activeCount })}
          </span>
        </div>
        <div className='flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2'>
          <div className='relative w-full max-w-72 min-w-36 sm:w-64'>
            <Search
              aria-hidden='true'
              className='pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground'
            />
            <Input
              type='search'
              aria-label={t('crm.opportunities.search')}
              placeholder={t('crm.opportunities.search')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className='pl-9'
            />
          </div>
          <Button
            type='button'
            variant={mineOnly ? 'secondary' : 'outline'}
            aria-pressed={mineOnly}
            disabled={!userId}
            onClick={() => setMineOnly((value) => !value)}
            className='shrink-0'
          >
            {t('crm.opportunities.mine')}
          </Button>
        </div>
      </div>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex flex-wrap items-center gap-1' aria-label={t('crm.opportunities.statusFilter')}>
          {([
            ['open', t('crm.opportunities.open'), activeCount],
            ['won', t('crm.opportunities.won'), wonCount],
            ['lost', t('crm.opportunities.lost'), lostCount],
            ['all', t('crm.opportunities.allDeals'), filteredRows.length],
          ] as const).map(([filter, label, count]) => (
            <Button
              key={filter}
              type='button'
              size='sm'
              variant={statusFilter === filter ? 'secondary' : 'ghost'}
              aria-pressed={statusFilter === filter}
              onClick={() => setStatusFilter(filter)}
            >
              {label}
              <span className='ml-1 tabular-nums text-muted-foreground'>{count}</span>
            </Button>
          ))}
        </div>
        <span className='text-xs text-muted-foreground'>
          {t('crm.opportunities.outcomesNotStages')}
        </span>
      </div>
      <Tabs
        value={statusFilter === 'open' ? view : 'list'}
        onValueChange={(next: string) => {
          if (next === 'list' || next === 'kanban') setView(next);
        }}
      >
        <TabsList>
          <TabsTrigger value='list'>
            {t('crm.opportunities.viewList')}
          </TabsTrigger>
          <TabsTrigger value='kanban' disabled={statusFilter !== 'open'}>
            {t('crm.opportunities.viewKanban')}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {view === 'kanban' && statusFilter === 'open' ? (
        <OpportunitiesKanban
          rows={visibleRows}
          loading={loading}
          companyNames={companyNames}
          movingId={movingId}
          tasksByOpportunity={tasksByOpportunity}
          showTaskSummary={showTaskSummary}
          canMarkWon={advancePermission.can}
          canMarkLost={advancePermission.can}
          canDelete={deletePermission.can}
          onMove={(opportunity, targetStage) =>
            void moveToStage(opportunity, targetStage)
          }
          onWin={(opportunity) => void fire(opportunity, 'win')}
          onLose={(opportunity) => void fire(opportunity, 'lose')}
          onDelete={setDeleting}
          onView={openPreview}
        />
      ) : (
        <DataTable
          columns={columns}
          data={visibleRows}
          loading={loading}
          renderCard={(row, card) => (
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
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <StatusBadge
                    tone={STAGE_TONES[row.original.stage] ?? 'neutral'}
                  >
                    {t(`crm.stage.${row.original.stage}`)}
                  </StatusBadge>
                  <span className='text-sm tabular-nums'>
                    {((row.original.amountCents ?? 0) / 100).toFixed(2)}{' '}
                    {row.original.currency ?? ''}
                  </span>
                </div>
                <p className='break-words text-sm text-muted-foreground'>
                  {row.original.companyId
                    ? (companyNames.get(row.original.companyId) ?? '—')
                    : '—'}
                </p>
                {showTaskSummary ? (
                  <p className='break-words text-xs text-muted-foreground'>
                    {activityText(row.original)}
                  </p>
                ) : null}
              </div>
              {card.actions}
            </div>
          )}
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
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('crm.opportunities.deleteTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('crm.opportunities.deleteDescription', {
                subject: deleting?.title ?? '',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('crm.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              onClick={() => void confirmDelete()}
            >
              {t('crm.opportunities.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {outlet}
    </PageContainer>
  );
}
