import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useState, type ReactElement } from 'react';
import { useApiClient } from '@nocobase/app-client';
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
  nip: '',
  regon: '',
  krs: '',
  vatStatus: '',
  workingAddress: '',
  residenceAddress: '',
};

export default function CrmCompaniesPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const { rows, loading, error, reload } =
    useCrmRows<CrmCompany>('crmCompanies');
  const [fetching, setFetching] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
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
      nip: company.nip ?? '',
      regon: company.regon ?? '',
      krs: company.krs ?? '',
      vatStatus: company.vatStatus ?? '',
      workingAddress: company.workingAddress ?? '',
      residenceAddress: company.residenceAddress ?? '',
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

  const lookupVat = async (nip: string, setter: (patch: Partial<typeof EMPTY>) => void): Promise<void> => {
    const normalized = nip.replace(/[\s-]/g, '');
    if (!/^[0-9]{10}$/.test(normalized)) {
      setLookupStatus(t('crm.companies.vatInvalidNip'));
      return;
    }
    setFetching(true);
    setLookupStatus(t('crm.companies.vatFetching'));
    try {
      const body = await api.request<{ data?: Record<string, unknown> }>({
        path: '/crmCompanies/lookupVat',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nip: normalized }),
      });
      const data = (body)?.data ?? {};
      setter({
        name: (data.name as string) ?? '',
        regon: (data.regon as string) ?? '',
        krs: (data.krs as string) ?? '',
        vatStatus: (data.vatStatus as string) ?? '',
        workingAddress: (data.workingAddress as string) ?? '',
        residenceAddress: (data.residenceAddress as string) ?? '',
        address: (data.workingAddress as string) ?? '',
      });
      setLookupStatus(t('crm.companies.vatEnriched'));
    } catch {
      setLookupStatus(t('crm.companies.vatFailed'));
    } finally {
      setFetching(false);
    }
  };

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmCompanies', { ...form });
    setOpen(false);
    setForm(EMPTY);
    setLookupStatus(null);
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
          label={t('crm.companies.nip')}
          name='nip'
          value={form.nip}
          onChange={set('nip')}
          onBlur={() => {
            if (form.nip) {
              void lookupVat(form.nip, (patch) =>
                setForm((current) => ({ ...current, ...patch })),
              );
            }
          }}
        />
        {fetching ? (
          <p className='text-sm text-muted-foreground'>
            {t('crm.companies.vatFetching')}
          </p>
        ) : null}
        {lookupStatus ? (
          <p className='text-sm text-muted-foreground'>{lookupStatus}</p>
        ) : null}
        <CrmTextField
          label={t('crm.companies.name')}
          name='name'
          value={form.name}
          onChange={set('name')}
        />
        <CrmTextField
          label={t('crm.companies.regon')}
          name='regon'
          value={form.regon}
          onChange={set('regon')}
        />
        <CrmTextField
          label={t('crm.companies.krs')}
          name='krs'
          value={form.krs}
          onChange={set('krs')}
        />
        <CrmTextField
          label={t('crm.companies.vatStatus')}
          name='vatStatus'
          value={form.vatStatus}
          onChange={set('vatStatus')}
        />
        <CrmTextField
          label={t('crm.companies.workingAddress')}
          name='workingAddress'
          value={form.workingAddress}
          onChange={set('workingAddress')}
        />
        <CrmTextField
          label={t('crm.companies.residenceAddress')}
          name='residenceAddress'
          value={form.residenceAddress}
          onChange={set('residenceAddress')}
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
          label={t('crm.companies.nip')}
          name='edit-nip'
          value={editForm.nip}
          onChange={setEdit('nip')}
          onBlur={() => {
            if (editForm.nip) {
              void lookupVat(editForm.nip, (patch) =>
                setEditForm((current) => ({ ...current, ...patch })),
              );
            }
          }}
        />
        {fetching ? (
          <p className='text-sm text-muted-foreground'>
            {t('crm.companies.vatFetching')}
          </p>
        ) : null}
        {lookupStatus ? (
          <p className='text-sm text-muted-foreground'>{lookupStatus}</p>
        ) : null}
        <CrmTextField
          label={t('crm.companies.name')}
          name='edit-name'
          value={editForm.name}
          onChange={setEdit('name')}
        />
        <CrmTextField
          label={t('crm.companies.regon')}
          name='edit-regon'
          value={editForm.regon}
          onChange={setEdit('regon')}
        />
        <CrmTextField
          label={t('crm.companies.krs')}
          name='edit-krs'
          value={editForm.krs}
          onChange={setEdit('krs')}
        />
        <CrmTextField
          label={t('crm.companies.vatStatus')}
          name='edit-vatStatus'
          value={editForm.vatStatus}
          onChange={setEdit('vatStatus')}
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
