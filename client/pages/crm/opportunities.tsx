import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState, type ReactElement } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { DataTable } from '#components/data-table';
import { DatePicker } from '#components/date-picker';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import { Label } from '#components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import {
  createCrmRecord,
  fireOpportunity,
  FINAL_STAGES,
  moveOpportunityToStage,
  NEXT_TRANSITION,
  transitionsForStageMove,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
  type CrmOpportunity,
} from './model.js';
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
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { api, rows, loading, error, reload } =
    useCrmRows<CrmOpportunity>('crmOpportunities');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [actionError, setActionError] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [movingId, setMovingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<CrmOpportunity | null>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    amount: '',
    expectedCloseDate: '',
    currency: 'PLN',
  });
  const setEdit =
    (key: 'title' | 'amount' | 'expectedCloseDate' | 'currency') =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));
  const startEdit = (opportunity: CrmOpportunity): void => {
    setEditForm({
      title: opportunity.title ?? '',
      amount: String((opportunity.amountCents ?? 0) / 100),
      expectedCloseDate: opportunity.expectedCloseDate ?? '',
      currency: opportunity.currency ?? 'PLN',
    });
    setEditing(opportunity);
  };
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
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
      cell: ({ row }) => companyNames.get(row.original.companyId) ?? '—',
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
            label={t('crm.actionsFor', { name: opportunity.title })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                render: (
                  <Link
                    to={{
                      pathname: `${encodeURIComponent(opportunity.id)}/drawer`,
                      search: location.search,
                    }}
                  />
                ),
              },
              {
                key: 'edit',
                label: t('crm.edit'),
                onClick: () => startEdit(opportunity),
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
      companyId: form.companyId,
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

  const submitEdit = async (): Promise<void> => {
    if (!editing) {
      return;
    }
    const amount = Number.parseFloat(editForm.amount);
    await updateCrmRecord(api, 'crmOpportunities', editing.id, {
      title: editForm.title,
      currency: editForm.currency || undefined,
      amountCents: Number.isFinite(amount)
        ? Math.round(amount * 100)
        : undefined,
      expectedCloseDate: editForm.expectedCloseDate || null,
    });
    setEditing(null);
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
      <Tabs
        value={view}
        onValueChange={(next: string) => {
          if (next === 'list' || next === 'kanban') {
            setView(next);
          }
        }}
      >
        <TabsList>
          <TabsTrigger value='list'>
            {t('crm.opportunities.viewList')}
          </TabsTrigger>
          <TabsTrigger value='kanban'>
            {t('crm.opportunities.viewKanban')}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {view === 'kanban' ? (
        <OpportunitiesKanban
          rows={rows}
          loading={loading}
          companyNames={companyNames}
          movingId={movingId}
          onMove={(opportunity, targetStage) =>
            void moveToStage(opportunity, targetStage)
          }
          onView={openPreview}
          onEdit={startEdit}
        />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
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
                  {companyNames.get(row.original.companyId) ?? '—'}
                </p>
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
            value={form.expectedCloseDate}
            onChange={set('expectedCloseDate')}
            placeholder={t('crm.opportunities.chooseExpectedCloseDate')}
            clearLabel={t('crm.opportunities.clearExpectedCloseDate')}
          />
        </div>
        <CrmSelectField
          label={t('crm.opportunities.company')}
          name='companyId'
          required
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
      <CrmFormDialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (!next) {
            setEditing(null);
          }
        }}
        title={t('crm.edit')}
        submitLabel={t('crm.save')}
        onSubmit={submitEdit}
      >
        <CrmTextField
          label={t('crm.opportunities.dealTitle')}
          name='edit-title'
          required
          value={editForm.title}
          onChange={setEdit('title')}
        />
        <CrmTextField
          label={t('crm.opportunities.amount')}
          name='edit-amount'
          type='number'
          value={editForm.amount}
          onChange={setEdit('amount')}
        />
        <CrmTextField
          label={t('crm.opportunities.currency')}
          name='edit-currency'
          value={editForm.currency}
          onChange={setEdit('currency')}
        />
        <div className='space-y-2'>
          <Label htmlFor='edit-expected-close-date'>
            {t('crm.opportunities.expectedCloseDate')}
          </Label>
          <DatePicker
            id='edit-expected-close-date'
            value={editForm.expectedCloseDate}
            onChange={setEdit('expectedCloseDate')}
            placeholder={t('crm.opportunities.chooseExpectedCloseDate')}
            clearLabel={t('crm.opportunities.clearExpectedCloseDate')}
          />
        </div>
      </CrmFormDialog>
      <Outlet
        context={{
          onOpportunityChanged: reload,
        }}
      />
    </PageContainer>
  );
}
