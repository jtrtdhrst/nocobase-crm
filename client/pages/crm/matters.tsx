import { useSubmission } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import {
  createMatter,
  MATTER_STATUSES,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
  type CrmLead,
  type CrmMatter,
  type CrmOpportunity,
} from './model.js';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextField,
} from './shared.js';

const EMPTY = {
  matterNumber: '',
  title: '',
  description: '',
  status: 'open',
  clientCompanyId: '',
  clientContactId: '',
  leadId: '',
  opportunityId: '',
};

const STATUS_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  open: 'info',
  pending: 'warning',
  closed: 'success',
};

export default function CrmMattersPage(): ReactElement {
  const { t } = useTranslation();
  const { api, rows, loading, error, reload } =
    useCrmRows<CrmMatter>('crmMatters');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const leads = useCrmRows<CrmLead>('crmLeads');
  const opportunities = useCrmRows<CrmOpportunity>('crmOpportunities');
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.matters' },
    action: 'create',
  });
  const { can: canEdit } = useCan({
    resource: { type: 'composite', id: 'crm.matters' },
    action: 'edit',
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<CrmMatter | null>(null);
  const [editForm, setEditForm] = useState(EMPTY);
  const [viewing, setViewing] = useState<CrmMatter | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const creation = useSubmission({ scope: 'crm.matters:create' });
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const setEdit =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
  );
  const contactNames = useMemo(
    () =>
      new Map(
        contacts.rows.map((contact) => [
          contact.id,
          `${contact.firstName} ${contact.lastName}`.trim(),
        ]),
      ),
    [contacts.rows],
  );
  const leadTitles = useMemo(
    () => new Map(leads.rows.map((lead) => [lead.id, lead.title])),
    [leads.rows],
  );
  const opportunityTitles = useMemo(
    () => new Map(opportunities.rows.map((item) => [item.id, item.title])),
    [opportunities.rows],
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
        label: `${contact.firstName} ${contact.lastName}`.trim(),
      })),
    [contacts.rows],
  );
  const leadOptions = useMemo(
    () => leads.rows.map((lead) => ({ value: lead.id, label: lead.title })),
    [leads.rows],
  );
  const opportunityOptions = useMemo(
    () =>
      opportunities.rows.map((item) => ({
        value: item.id,
        label: item.title,
      })),
    [opportunities.rows],
  );

  const clientName = (matter: CrmMatter): string => {
    const parts = [
      matter.clientCompanyId
        ? companyNames.get(matter.clientCompanyId)
        : undefined,
      matter.clientContactId
        ? contactNames.get(matter.clientContactId)
        : undefined,
    ].filter(Boolean);
    return parts.join(' · ') || '—';
  };
  const startEdit = (matter: CrmMatter): void => {
    setActionError(null);
    setEditForm({
      matterNumber: matter.matterNumber ?? '',
      title: matter.title ?? '',
      description: matter.description ?? '',
      status: matter.status ?? 'open',
      clientCompanyId: matter.clientCompanyId ?? '',
      clientContactId: matter.clientContactId ?? '',
      leadId: matter.leadId ?? '',
      opportunityId: matter.opportunityId ?? '',
    });
    setEditing(matter);
  };

  const columns: ColumnDef<CrmMatter>[] = [
    {
      accessorKey: 'matterNumber',
      header: t('crm.matters.number'),
      cell: ({ row }) => (
        <span className='font-medium tabular-nums'>
          {row.original.matterNumber}
        </span>
      ),
    },
    { accessorKey: 'title', header: t('crm.matters.matterTitle') },
    {
      accessorKey: 'status',
      header: t('crm.matters.status'),
      cell: ({ row }) => (
        <StatusBadge tone={STATUS_TONES[row.original.status] ?? 'neutral'}>
          {t(`crm.matters.statuses.${row.original.status}`)}
        </StatusBadge>
      ),
    },
    {
      id: 'client',
      header: t('crm.matters.client'),
      cell: ({ row }) => clientName(row.original),
    },
    {
      id: 'lead',
      header: t('crm.matters.lead'),
      cell: ({ row }) =>
        row.original.leadId
          ? (leadTitles.get(row.original.leadId) ?? '—')
          : '—',
    },
    {
      id: 'opportunity',
      header: t('crm.matters.opportunity'),
      cell: ({ row }) =>
        row.original.opportunityId
          ? (opportunityTitles.get(row.original.opportunityId) ?? '—')
          : '—',
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => {
        const matter = row.original;
        return (
          <RowActions
            label={t('crm.actionsFor', { subject: matter.title })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => setViewing(matter),
              },
              canEdit
                ? {
                    key: 'edit',
                    label: t('crm.edit'),
                    onClick: () => startEdit(matter),
                  }
                : null,
            ]}
          />
        );
      },
    },
  ];

  const submit = async (): Promise<void> => {
    setActionError(null);
    try {
      await creation.run({ values: form }, async (key, signal, input) => {
        await createMatter(
          api,
          {
            title: input.values.title,
            matterNumber: input.values.matterNumber || undefined,
            description: input.values.description || undefined,
            status: input.values.status as (typeof MATTER_STATUSES)[number],
            clientCompanyId: input.values.clientCompanyId || undefined,
            clientContactId: input.values.clientContactId || undefined,
            leadId: input.values.leadId || undefined,
            opportunityId: input.values.opportunityId || undefined,
          },
          key,
          signal,
        );
        return { saved: true };
      });
      setOpen(false);
      setForm(EMPTY);
      await reload();
    } catch {
      setActionError(t('crm.matters.saveFailed'));
    }
  };

  const saveEdit = async (): Promise<void> => {
    if (!editing || savingEdit) return;
    setActionError(null);
    setSavingEdit(true);
    try {
      await updateCrmRecord(api, 'crmMatters', editing.id, {
        matterNumber: editForm.matterNumber,
        title: editForm.title,
        description: editForm.description || null,
        status: editForm.status,
        clientCompanyId: editForm.clientCompanyId || null,
        clientContactId: editForm.clientContactId || null,
        leadId: editForm.leadId || null,
        opportunityId: editForm.opportunityId || null,
        closedAt:
          editForm.status === 'closed' ? new Date().toISOString() : null,
      });
      setEditing(null);
      await reload();
    } catch {
      setActionError(t('crm.matters.saveFailed'));
    } finally {
      setSavingEdit(false);
    }
  };

  const matterForm = (
    values: typeof EMPTY,
    setValue: (key: keyof typeof EMPTY) => (value: string) => void,
  ): ReactElement => (
    <>
      <CrmTextField
        label={t('crm.matters.matterTitle')}
        name='matter-title'
        required
        value={values.title}
        onChange={setValue('title')}
      />
      <CrmTextField
        label={t('crm.matters.number')}
        name='matter-number'
        value={values.matterNumber}
        onChange={setValue('matterNumber')}
      />
      <CrmSelectField
        label={t('crm.matters.status')}
        name='matter-status'
        value={values.status}
        onChange={setValue('status')}
        options={MATTER_STATUSES.map((status) => ({
          value: status,
          label: t(`crm.matters.statuses.${status}`),
        }))}
      />
      <CrmTextField
        label={t('crm.matters.description')}
        name='matter-description'
        value={values.description}
        onChange={setValue('description')}
      />
      <CrmSelectField
        label={t('crm.matters.clientCompany')}
        name='matter-client-company'
        value={values.clientCompanyId}
        onChange={setValue('clientCompanyId')}
        options={companyOptions}
      />
      <CrmSelectField
        label={t('crm.matters.clientContact')}
        name='matter-client-contact'
        value={values.clientContactId}
        onChange={setValue('clientContactId')}
        options={contactOptions}
      />
      <CrmSelectField
        label={t('crm.matters.lead')}
        name='matter-lead'
        value={values.leadId}
        onChange={setValue('leadId')}
        options={leadOptions}
      />
      <CrmSelectField
        label={t('crm.matters.opportunity')}
        name='matter-opportunity'
        value={values.opportunityId}
        onChange={setValue('opportunityId')}
        options={opportunityOptions}
      />
    </>
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.matters.title')}
        description={t('crm.matters.pageDescription')}
        actions={
          canCreate ? (
            <Button
              onClick={() => {
                setActionError(null);
                setOpen(true);
              }}
            >
              {t('crm.matters.new')}
            </Button>
          ) : null
        }
      />
      {error || actionError ? (
        <p className='text-sm text-destructive' role='alert'>
          {error ?? actionError}
        </p>
      ) : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.matters.new')}
        onSubmit={submit}
        submitting={creation.submitting}
        error={actionError}
      >
        {matterForm(form, set)}
      </CrmFormDialog>
      <CrmFormDialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (!next) setEditing(null);
        }}
        title={t('crm.matters.editTitle')}
        submitLabel={t('crm.save')}
        onSubmit={saveEdit}
        submitting={savingEdit}
        error={actionError}
      >
        {matterForm(editForm, setEdit)}
      </CrmFormDialog>
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) setViewing(null);
        }}
        title={viewing?.title ?? ''}
        fields={
          viewing
            ? [
                {
                  label: t('crm.matters.number'),
                  value: viewing.matterNumber,
                },
                {
                  label: t('crm.matters.status'),
                  value: t(`crm.matters.statuses.${viewing.status}`),
                },
                { label: t('crm.matters.client'), value: clientName(viewing) },
                {
                  label: t('crm.matters.lead'),
                  value: viewing.leadId
                    ? (leadTitles.get(viewing.leadId) ?? '')
                    : '',
                },
                {
                  label: t('crm.matters.opportunity'),
                  value: viewing.opportunityId
                    ? (opportunityTitles.get(viewing.opportunityId) ?? '')
                    : '',
                },
                {
                  label: t('crm.matters.description'),
                  value: viewing.description ?? '',
                },
              ]
            : []
        }
      />
    </PageContainer>
  );
}
