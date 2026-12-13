import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useState, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { Button } from '#components/ui/button';
import { createCrmRecord, useCrmRows, type CrmCompany } from './model.js';
import { CrmFormDialog, CrmTextField } from './shared.js';

const EMPTY = { name: '', industry: '', email: '', phone: '', website: '', address: '' };

export default function CrmCompaniesPage(): ReactElement {
  const { t } = useTranslation();
  const { api, rows, loading, error, reload } = useCrmRows<CrmCompany>('crmCompanies');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));

  const columns: ColumnDef<CrmCompany>[] = [
    { accessorKey: 'name', header: t('crm.companies.name') },
    {
      accessorKey: 'industry',
      header: t('crm.companies.industry'),
      cell: ({ row }) => row.original.industry || '—',
    },
    {
      accessorKey: 'email',
      header: t('crm.companies.email'),
      cell: ({ row }) => row.original.email || '—',
    },
    {
      accessorKey: 'phone',
      header: t('crm.companies.phone'),
      cell: ({ row }) => row.original.phone || '—',
    },
  ];

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmCompanies', { ...form });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.companies.title')}
        actions={<Button onClick={() => setOpen(true)}>{t('crm.companies.new')}</Button>}
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.companies.new')}
        onSubmit={submit}
      >
        <CrmTextField label={t('crm.companies.name')} name='name' required value={form.name} onChange={set('name')} />
        <CrmTextField label={t('crm.companies.industry')} name='industry' value={form.industry} onChange={set('industry')} />
        <CrmTextField label={t('crm.companies.email')} name='email' type='email' value={form.email} onChange={set('email')} />
        <CrmTextField label={t('crm.companies.phone')} name='phone' value={form.phone} onChange={set('phone')} />
        <CrmTextField label={t('crm.companies.website')} name='website' value={form.website} onChange={set('website')} />
        <CrmTextField label={t('crm.companies.address')} name='address' value={form.address} onChange={set('address')} />
      </CrmFormDialog>
    </PageContainer>
  );
}
