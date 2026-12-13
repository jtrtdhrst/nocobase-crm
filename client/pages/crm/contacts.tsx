import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { Button } from '#components/ui/button';
import {
  createCrmRecord,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
} from './model.js';
import { CrmFormDialog, CrmSelectField, CrmTextField } from './shared.js';

const EMPTY = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  title: '',
  companyId: '',
};

export default function CrmContactsPage(): ReactElement {
  const { t } = useTranslation();
  const { api, rows, loading, error, reload } = useCrmRows<CrmContact>('crmContacts');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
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

  const columns: ColumnDef<CrmContact>[] = [
    {
      accessorKey: 'lastName',
      header: t('crm.contacts.name'),
      cell: ({ row }) => `${row.original.firstName} ${row.original.lastName}`,
    },
    {
      accessorKey: 'email',
      header: t('crm.contacts.email'),
      cell: ({ row }) => row.original.email || '—',
    },
    {
      accessorKey: 'phone',
      header: t('crm.contacts.phone'),
      cell: ({ row }) => row.original.phone || '—',
    },
    {
      accessorKey: 'title',
      header: t('crm.contacts.jobTitle'),
      cell: ({ row }) => row.original.title || '—',
    },
    {
      accessorKey: 'companyId',
      header: t('crm.contacts.company'),
      cell: ({ row }) => companyNames.get(row.original.companyId) ?? '—',
    },
  ];

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmContacts', { ...form });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.contacts.title')}
        actions={<Button onClick={() => setOpen(true)}>{t('crm.contacts.new')}</Button>}
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.contacts.new')}
        onSubmit={submit}
      >
        <CrmTextField label={t('crm.contacts.firstName')} name='firstName' required value={form.firstName} onChange={set('firstName')} />
        <CrmTextField label={t('crm.contacts.lastName')} name='lastName' required value={form.lastName} onChange={set('lastName')} />
        <CrmTextField label={t('crm.contacts.email')} name='email' type='email' value={form.email} onChange={set('email')} />
        <CrmTextField label={t('crm.contacts.phone')} name='phone' value={form.phone} onChange={set('phone')} />
        <CrmTextField label={t('crm.contacts.jobTitle')} name='title' value={form.title} onChange={set('title')} />
        <CrmSelectField
          label={t('crm.contacts.company')}
          name='companyId'
          required
          value={form.companyId}
          onChange={set('companyId')}
          options={companyOptions}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
