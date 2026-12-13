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
  useCrmRows,
  type CrmCompany,
  type CrmOpportunity,
  type CrmTask,
} from './model.js';
import { CrmFormDialog, CrmSelectField, CrmTextField } from './shared.js';

const EMPTY = {
  subject: '',
  description: '',
  dueAt: '',
  companyId: '',
  opportunityId: '',
};

const STATUS_TONES: Readonly<Record<string, 'neutral' | 'info' | 'warning' | 'success'>> = {
  open: 'info',
  in_progress: 'warning',
  done: 'success',
  completed: 'success',
  cancelled: 'neutral',
};

export default function CrmTasksPage(): ReactElement {
  const { t } = useTranslation();
  const { api, rows, loading, error, reload } = useCrmRows<CrmTask>('crmTasks');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const opportunities = useCrmRows<CrmOpportunity>('crmOpportunities');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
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
  const opportunityOptions = useMemo(
    () => opportunities.rows.map((opportunity) => ({ value: opportunity.id, label: opportunity.title })),
    [opportunities.rows],
  );

  const columns: ColumnDef<CrmTask>[] = [
    { accessorKey: 'subject', header: t('crm.tasks.subject') },
    {
      accessorKey: 'status',
      header: t('crm.tasks.status'),
      cell: ({ row }) => (
        <StatusBadge tone={STATUS_TONES[row.original.status] ?? 'neutral'}>
          {t(`crm.status.${row.original.status}`)}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'dueAt',
      header: t('crm.tasks.dueAt'),
      cell: ({ row }) => (row.original.dueAt ? row.original.dueAt.slice(0, 10) : '—'),
    },
    {
      accessorKey: 'companyId',
      header: t('crm.tasks.company'),
      cell: ({ row }) =>
        row.original.companyId ? (companyNames.get(row.original.companyId) ?? '—') : '—',
    },
  ];

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmTasks', {
      subject: form.subject,
      description: form.description || undefined,
      dueAt: form.dueAt || undefined,
      companyId: form.companyId || undefined,
      opportunityId: form.opportunityId || undefined,
    });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.tasks.title')}
        actions={<Button onClick={() => setOpen(true)}>{t('crm.tasks.new')}</Button>}
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.tasks.new')}
        onSubmit={submit}
      >
        <CrmTextField label={t('crm.tasks.subject')} name='subject' required value={form.subject} onChange={set('subject')} />
        <CrmTextField label={t('crm.tasks.description')} name='description' value={form.description} onChange={set('description')} />
        <CrmTextField label={t('crm.tasks.dueAt')} name='dueAt' type='date' value={form.dueAt} onChange={set('dueAt')} />
        <CrmSelectField
          label={t('crm.tasks.company')}
          name='companyId'
          value={form.companyId}
          onChange={set('companyId')}
          options={companyOptions}
        />
        <CrmSelectField
          label={t('crm.tasks.opportunity')}
          name='opportunityId'
          value={form.opportunityId}
          onChange={set('opportunityId')}
          options={opportunityOptions}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
