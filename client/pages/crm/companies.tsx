import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useState, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RowActions } from '#components/row-actions';
import { Button } from '#components/ui/button';
import {
  createCrmRecord,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
} from './model.js';
import { CrmDetailDialog, CrmFormDialog, CrmTextField } from './shared.js';

const EMPTY = {
  name: '',
  industry: '',
  email: '',
  phone: '',
  website: '',
  address: '',
};

export default function CrmCompaniesPage(): ReactElement {
  const { t } = useTranslation();
  const { api, rows, loading, error, reload } =
    useCrmRows<CrmCompany>('crmCompanies');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const [viewing, setViewing] = useState<CrmCompany | null>(null);
  const [editing, setEditing] = useState<CrmCompany | null>(null);
  const [editForm, setEditForm] = useState(EMPTY);
  const setEdit =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));
  const startEdit = (company: CrmCompany): void => {
    setEditForm({
      name: company.name ?? '',
      industry: company.industry ?? '',
      email: company.email ?? '',
      phone: company.phone ?? '',
      website: company.website ?? '',
      address: company.address ?? '',
    });
    setEditing(company);
  };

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
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => {
        const company = row.original;
        return (
          <RowActions
            label={t('crm.actionsFor', { subject: company.name })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => setViewing(company),
              },
              {
                key: 'edit',
                label: t('crm.edit'),
                onClick: () => startEdit(company),
              },
            ]}
          />
        );
      },
    },
  ];

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmCompanies', { ...form });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  const submitEdit = async (): Promise<void> => {
    if (!editing) {
      return;
    }
    await updateCrmRecord(api, 'crmCompanies', editing.id, { ...editForm });
    setEditing(null);
    await reload();
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.companies.title')}
        actions={
          <Button onClick={() => setOpen(true)}>
            {t('crm.companies.new')}
          </Button>
        }
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.companies.new')}
        onSubmit={submit}
      >
        <CrmTextField
          label={t('crm.companies.name')}
          name='name'
          required
          value={form.name}
          onChange={set('name')}
        />
        <CrmTextField
          label={t('crm.companies.industry')}
          name='industry'
          value={form.industry}
          onChange={set('industry')}
        />
        <CrmTextField
          label={t('crm.companies.email')}
          name='email'
          type='email'
          value={form.email}
          onChange={set('email')}
        />
        <CrmTextField
          label={t('crm.companies.phone')}
          name='phone'
          value={form.phone}
          onChange={set('phone')}
        />
        <CrmTextField
          label={t('crm.companies.website')}
          name='website'
          value={form.website}
          onChange={set('website')}
        />
        <CrmTextField
          label={t('crm.companies.address')}
          name='address'
          value={form.address}
          onChange={set('address')}
        />
      </CrmFormDialog>
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) {
            setViewing(null);
          }
        }}
        title={viewing?.name ?? ''}
        fields={
          viewing
            ? [
                {
                  label: t('crm.companies.industry'),
                  value: viewing.industry ?? '',
                },
                { label: t('crm.companies.email'), value: viewing.email ?? '' },
                { label: t('crm.companies.phone'), value: viewing.phone ?? '' },
                {
                  label: t('crm.companies.website'),
                  value: viewing.website ?? '',
                },
                {
                  label: t('crm.companies.address'),
                  value: viewing.address ?? '',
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
          label={t('crm.companies.name')}
          name='edit-name'
          required
          value={editForm.name}
          onChange={setEdit('name')}
        />
        <CrmTextField
          label={t('crm.companies.industry')}
          name='edit-industry'
          value={editForm.industry}
          onChange={setEdit('industry')}
        />
        <CrmTextField
          label={t('crm.companies.email')}
          name='edit-email'
          type='email'
          value={editForm.email}
          onChange={setEdit('email')}
        />
        <CrmTextField
          label={t('crm.companies.phone')}
          name='edit-phone'
          value={editForm.phone}
          onChange={setEdit('phone')}
        />
        <CrmTextField
          label={t('crm.companies.website')}
          name='edit-website'
          value={editForm.website}
          onChange={setEdit('website')}
        />
        <CrmTextField
          label={t('crm.companies.address')}
          name='edit-address'
          value={editForm.address}
          onChange={setEdit('address')}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
