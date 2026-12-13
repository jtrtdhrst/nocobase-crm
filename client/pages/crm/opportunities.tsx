import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import {
  createCrmRecord,
  fireOpportunity,
  FINAL_STAGES,
  NEXT_TRANSITION,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
  type CrmOpportunity,
} from './model.js';
import { CrmFormDialog, CrmSelectField, CrmTextField } from './shared.js';

const EMPTY = { title: '', amount: '', currency: 'PLN', companyId: '', contactId: '' };

const STAGE_TONES: Readonly<Record<string, 'neutral' | 'info' | 'warning' | 'success'>> = {
  new: 'info',
  qualified: 'info',
  proposal: 'warning',
  negotiation: 'warning',
  won: 'success',
  lost: 'neutral',
};

export default function CrmOpportunitiesPage(): ReactElement {
  const { t } = useTranslation();
  const { api, rows, loading, error, reload } = useCrmRows<CrmOpportunity>('crmOpportunities');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [actionError, setActionError] = useState<string | null>(null);
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
  );
  const companyOptions = useMemo(
    () => companies.rows.map((company) => ({ value: company.id, label: company.name })),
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

  const fire = async (opportunity: CrmOpportunity, transition: string): Promise<void> => {
    try {
      setActionError(null);
      await fireOpportunity(api, opportunity, transition);
      await reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : t('crm.failed'));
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
        `${(((row.original.amountCents ?? 0) as number) / 100).toFixed(2)} ${row.original.currency ?? ''}`,
    },
    {
      accessorKey: 'companyId',
      header: t('crm.opportunities.company'),
      cell: ({ row }) => companyNames.get(row.original.companyId) ?? '—',
    },
    {
      id: 'actions',
      header: t('crm.actions'),
      cell: ({ row }) => {
        const opportunity = row.original;
        if (FINAL_STAGES.has(opportunity.stage)) {
          return '—';
        }
        const next = NEXT_TRANSITION[opportunity.stage];
        return (
          <span className='flex gap-2'>
            {next ? (
              <Button
                type='button'
                size='sm'
                variant='outline'
                onClick={() => void fire(opportunity, next)}
              >
                {t('crm.opportunities.advance')}
              </Button>
            ) : null}
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={() => void fire(opportunity, 'lose')}
            >
              {t('crm.opportunities.lose')}
            </Button>
          </span>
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
      amountCents: Number.isFinite(amount) ? Math.round(amount * 100) : undefined,
    });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.opportunities.title')}
        actions={<Button onClick={() => setOpen(true)}>{t('crm.opportunities.new')}</Button>}
      />
      {error || actionError ? (
        <p className='text-sm text-destructive'>{error ?? actionError}</p>
      ) : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.opportunities.new')}
        onSubmit={submit}
      >
        <CrmTextField label={t('crm.opportunities.dealTitle')} name='title' required value={form.title} onChange={set('title')} />
        <CrmTextField label={t('crm.opportunities.amount')} name='amount' type='number' value={form.amount} onChange={set('amount')} />
        <CrmTextField label={t('crm.opportunities.currency')} name='currency' value={form.currency} onChange={set('currency')} />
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
    </PageContainer>
  );
}
