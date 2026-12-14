import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import {
  useLocation,
  useNavigate,
  useOutlet,
  useResolvedPath,
} from 'react-router';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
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
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextField,
} from './shared.js';

const EMPTY = {
  title: '',
  amount: '',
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
  const { api, rows, loading, error, reload } =
    useCrmRows<CrmOpportunity>('crmOpportunities');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const { can: canCreateLead } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'create',
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [actionError, setActionError] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [movingId, setMovingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<CrmOpportunity | null>(null);
  const [editing, setEditing] = useState<CrmOpportunity | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const opportunitiesPath = useResolvedPath('.');
  const outlet = useOutlet({
    companies: companies.rows,
    contacts: contacts.rows,
    refreshOpportunities: reload,
  });
  const showingLeads = outlet !== null;
  const [editForm, setEditForm] = useState({
    title: '',
    amount: '',
    currency: 'PLN',
  });
  const setEdit =
    (key: 'title' | 'amount' | 'currency') =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));
  const startEdit = (opportunity: CrmOpportunity): void => {
    setEditForm({
      title: opportunity.title ?? '',
      amount: String((opportunity.amountCents ?? 0) / 100),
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
  const contactNames = useMemo(
    () =>
      new Map(
        contacts.rows.map((contact) => [
          contact.id,
          `${contact.firstName} ${contact.lastName}`,
        ]),
      ),
    [contacts.rows],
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
    { accessorKey: 'title', header: t('crm.opportunities.dealTitle') },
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
            label={t('crm.actionsFor', { subject: opportunity.title })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => setViewing(opportunity),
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
                : false,
              !isFinal && {
                key: 'lose',
                label: t('crm.opportunities.lose'),
                onClick: () => void fire(opportunity, 'lose'),
              },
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
          showingLeads ? (
            canCreateLead ? (
              <Button
                onClick={() =>
                  void navigate({
                    pathname: 'leads/new',
                    search: location.search,
                  })
                }
              >
                <Plus data-icon='inline-start' aria-hidden='true' />
                {t('crm.leads.new')}
              </Button>
            ) : null
          ) : (
            <Button onClick={() => setOpen(true)}>
              {t('crm.opportunities.new')}
            </Button>
          )
        }
      />
      {error || actionError ? (
        <p className='text-sm text-destructive'>{error ?? actionError}</p>
      ) : null}
      <Tabs
        value={showingLeads ? 'leads' : view}
        onValueChange={(next: string) => {
          if (next === 'leads') {
            if (!showingLeads) {
              void navigate({
                pathname: 'leads',
                search: location.search,
              });
            }
          } else if (next === 'list' || next === 'kanban') {
            setView(next);
            if (showingLeads) {
              void navigate({
                pathname: opportunitiesPath.pathname,
                search: location.search,
              });
            }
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
          <TabsTrigger value='leads'>{t('crm.leads.title')}</TabsTrigger>
        </TabsList>
      </Tabs>
      {showingLeads ? (
        outlet
      ) : view === 'kanban' ? (
        <OpportunitiesKanban
          rows={rows}
          loading={loading}
          companyNames={companyNames}
          movingId={movingId}
          onMove={(opportunity, targetStage) =>
            void moveToStage(opportunity, targetStage)
          }
          onView={setViewing}
          onEdit={startEdit}
        />
      ) : (
        <DataTable columns={columns} data={rows} loading={loading} />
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
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) {
            setViewing(null);
          }
        }}
        title={viewing?.title ?? ''}
        fields={
          viewing
            ? [
                {
                  label: t('crm.opportunities.stage'),
                  value: t(`crm.stage.${viewing.stage}`),
                },
                {
                  label: t('crm.opportunities.amount'),
                  value: `${((viewing.amountCents ?? 0) / 100).toFixed(2)} ${viewing.currency ?? ''}`,
                },
                {
                  label: t('crm.opportunities.company'),
                  value: companyNames.get(viewing.companyId) ?? '',
                },
                {
                  label: t('crm.opportunities.contact'),
                  value: viewing.contactId
                    ? (contactNames.get(viewing.contactId) ?? '')
                    : '',
                },
              ]
            : []
        }
      />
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
      </CrmFormDialog>
    </PageContainer>
  );
}
