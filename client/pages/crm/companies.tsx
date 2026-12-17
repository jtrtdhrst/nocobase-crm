import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useRef, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { createUuid, useApiClient } from '@nocobase/app-client';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { Button } from '#components/ui/button';
import {
  companyRegistryPayload,
  registryListText,
} from './company-registry.js';
import {
  createCrmRecord,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
} from './model.js';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmTextAreaField,
  CrmTextField,
} from './shared.js';

function companyPayload(values: typeof EMPTY): Record<string, unknown> {
  return { ...values, ...companyRegistryPayload(values) };
}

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
  legalForm: '',
  legalName: '',
  tradingName: '',
  businessStatus: '',
  businessStartDate: '',
  businessEndDate: '',
  primaryPkdCode: '',
  pkdCodes: '',
  activityAddresses: '',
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
  const lookupSeq = useRef(0);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const editedFields = useRef<Set<string>>(new Set());
  const [vatPreview, setVatPreview] = useState<
    Array<{ field: string; old: string; new: string }>
  >([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void => {
      editedFields.current.add(key);
      setForm((current) => ({ ...current, [key]: value }));
    };
  const [viewing, setViewing] = useState<CrmCompany | null>(null);
  const [editing, setEditing] = useState<CrmCompany | null>(null);
  const [editForm, setEditForm] = useState(EMPTY);
  const setEdit =
    (key: keyof typeof EMPTY) =>
    (value: string): void => {
      editedFields.current.add(key);
      setEditForm((current) => ({ ...current, [key]: value }));
    };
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
      legalForm: company.legalForm ?? '',
      legalName: company.legalName ?? '',
      tradingName: company.tradingName ?? '',
      businessStatus: company.businessStatus ?? '',
      businessStartDate: company.businessStartDate ?? '',
      businessEndDate: company.businessEndDate ?? '',
      primaryPkdCode: company.primaryPkdCode ?? '',
      pkdCodes: registryListText(company.pkdCodes),
      activityAddresses: registryListText(company.activityAddresses),
      vatStatus: company.vatStatus ?? '',
      workingAddress: company.workingAddress ?? '',
      residenceAddress: company.residenceAddress ?? '',
    });
    setEditing(company);
  };

  const columns: ColumnDef<CrmCompany>[] = [
    {
      accessorKey: 'name',
      header: t('crm.companies.name'),
      cell: ({ row }) => (
        <RecordLink
          to={`/crm/customers/company/${encodeURIComponent(row.original.id)}`}
        >
          {row.original.name}
        </RecordLink>
      ),
    },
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
      accessorKey: 'nip',
      header: t('crm.companies.nip'),
      cell: ({ row }) => row.original.nip || '—',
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
                key: 'profile',
                label: t('crm.customers.open'),
                render: (
                  <Link
                    to={`/crm/customers/company/${encodeURIComponent(company.id)}`}
                  />
                ),
              },
              {
                key: 'edit',
                label: t('crm.edit'),
                onClick: () => startEdit(company),
              },
              {
                key: 'refreshVat',
                label: t('crm.companies.refreshVat'),
                onClick: () => void refreshVat(company),
              },
            ]}
          />
        );
      },
    },
  ];

  const lookupVat = async (
    nip: string,
    currentValues: typeof EMPTY,
    setter: (patch: Partial<typeof EMPTY>) => void,
  ): Promise<void> => {
    const normalized = nip.replace(/[\s-]/g, '');
    if (!/^[0-9]{10}$/.test(normalized)) {
      setLookupStatus(t('crm.companies.vatInvalidNip'));
      return;
    }
    const seq = ++lookupSeq.current;
    editedFields.current.clear();
    const prev = { ...currentValues };
    setFetching(true);
    setLookupStatus(t('crm.companies.vatFetching'));
    try {
      const body = await api.request<{ data?: Record<string, unknown> }>({
        path: '/crmCompanies/lookupVat',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nip: normalized }),
      });
      const data = body?.data ?? {};
      if (seq !== lookupSeq.current) return;
      const patch: Partial<typeof EMPTY> = {
        name: (data.name as string) ?? '',
        regon: (data.regon as string) ?? '',
        krs: (data.krs as string) ?? '',
        vatStatus: (data.vatStatus as string) ?? '',
        workingAddress: (data.workingAddress as string) ?? '',
        residenceAddress: (data.residenceAddress as string) ?? '',
        address: (data.workingAddress as string) ?? '',
      };
      // Never overwrite fields the user edited after the lookup started.
      const filtered: Partial<typeof EMPTY> = {};
      const preview: Array<{ field: string; old: string; new: string }> = [];
      for (const [key, value] of Object.entries(patch)) {
        if (editedFields.current.has(key)) continue;
        (filtered as Record<string, string>)[key] = value;
        const oldValue = (prev as Record<string, string>)[key] ?? '';
        if (oldValue !== value) {
          preview.push({ field: key, old: oldValue, new: value });
        }
      }
      setter(filtered);
      setVatPreview(preview);
      setLookupStatus(t('crm.companies.vatEnriched'));
    } catch {
      if (seq !== lookupSeq.current) return;
      setLookupStatus(t('crm.companies.vatFailed'));
    } finally {
      if (seq === lookupSeq.current) setFetching(false);
    }
  };

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmCompanies', companyPayload(form));
    setOpen(false);
    setForm(EMPTY);
    setLookupStatus(null);
    await reload();
  };

  const refreshVat = async (company: CrmCompany): Promise<void> => {
    const key = `${Date.now()}.${createUuid()}`;
    try {
      await api.request({
        path: `/crmCompanies/${company.id}/refreshVat`,
        method: 'POST',
        headers: { 'Idempotency-Key': key },
      });
      await reload();
    } catch {
      // ignore
    }
  };

  const submitEdit = async (): Promise<void> => {
    if (!editing) {
      return;
    }
    await updateCrmRecord(
      api,
      'crmCompanies',
      editing.id,
      companyPayload(editForm),
    );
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
              void lookupVat(form.nip, form, (patch) =>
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
        {vatPreview.length > 0 ? (
          <div className='text-xs text-muted-foreground'>
            {vatPreview.map((item) => (
              <div key={item.field}>
                {item.field}: {item.old || '—'} → {item.new || '—'}
              </div>
            ))}
          </div>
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
        <CrmTextField
          label={t('crm.companies.nip')}
          name='nip'
          value={form.nip}
          onChange={set('nip')}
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
          label={t('crm.companies.legalForm')}
          name='legalForm'
          value={form.legalForm}
          onChange={set('legalForm')}
        />
        <CrmTextField
          label={t('crm.companies.legalName')}
          name='legalName'
          value={form.legalName}
          onChange={set('legalName')}
        />
        <CrmTextField
          label={t('crm.companies.tradingName')}
          name='tradingName'
          value={form.tradingName}
          onChange={set('tradingName')}
        />
        <CrmTextField
          label={t('crm.companies.businessStatus')}
          name='businessStatus'
          value={form.businessStatus}
          onChange={set('businessStatus')}
        />
        <CrmTextField
          label={t('crm.companies.businessStartDate')}
          name='businessStartDate'
          value={form.businessStartDate}
          onChange={set('businessStartDate')}
        />
        <CrmTextField
          label={t('crm.companies.businessEndDate')}
          name='businessEndDate'
          value={form.businessEndDate}
          onChange={set('businessEndDate')}
        />
        <CrmTextField
          label={t('crm.companies.primaryPkdCode')}
          name='primaryPkdCode'
          value={form.primaryPkdCode}
          onChange={set('primaryPkdCode')}
        />
        <CrmTextAreaField
          label={t('crm.companies.pkdCodes')}
          name='pkdCodes'
          hint={t('crm.companies.listHint')}
          value={form.pkdCodes}
          onChange={set('pkdCodes')}
        />
        <CrmTextAreaField
          label={t('crm.companies.activityAddresses')}
          name='activityAddresses'
          hint={t('crm.companies.listHint')}
          value={form.activityAddresses}
          onChange={set('activityAddresses')}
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
                { label: t('crm.companies.nip'), value: viewing.nip ?? '' },
                { label: t('crm.companies.regon'), value: viewing.regon ?? '' },
                { label: t('crm.companies.krs'), value: viewing.krs ?? '' },
                {
                  label: t('crm.companies.legalForm'),
                  value: viewing.legalForm ?? '',
                },
                {
                  label: t('crm.companies.legalName'),
                  value: viewing.legalName ?? '',
                },
                {
                  label: t('crm.companies.tradingName'),
                  value: viewing.tradingName ?? '',
                },
                {
                  label: t('crm.companies.businessStatus'),
                  value: viewing.businessStatus ?? '',
                },
                {
                  label: t('crm.companies.businessStartDate'),
                  value: viewing.businessStartDate ?? '',
                },
                {
                  label: t('crm.companies.businessEndDate'),
                  value: viewing.businessEndDate ?? '',
                },
                {
                  label: t('crm.companies.primaryPkdCode'),
                  value: viewing.primaryPkdCode ?? '',
                },
                {
                  label: t('crm.companies.pkdCodes'),
                  value: (viewing.pkdCodes ?? []).join(', '),
                },
                {
                  label: t('crm.companies.activityAddresses'),
                  value: (viewing.activityAddresses ?? []).join('\n'),
                },
                {
                  label: t('crm.companies.vatStatus'),
                  value: viewing.vatStatus ?? '',
                },
                {
                  label: t('crm.companies.workingAddress'),
                  value: viewing.workingAddress ?? '',
                },
                {
                  label: t('crm.companies.residenceAddress'),
                  value: viewing.residenceAddress ?? '',
                },
                {
                  label: t('crm.companies.vatLookupStatus'),
                  value: viewing.vatLookupStatus ?? '',
                },
                {
                  label: t('crm.companies.vatLookupDate'),
                  value: viewing.vatLookupDate ?? '',
                },
                {
                  label: t('crm.companies.vatLookupCompletedAt'),
                  value: viewing.vatLookupCompletedAt ?? '',
                },
                {
                  label: t('crm.companies.vatRequestId'),
                  value: viewing.vatRequestId ?? '',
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
              void lookupVat(editForm.nip, editForm, (patch) =>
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
        {vatPreview.length > 0 ? (
          <div className='text-xs text-muted-foreground'>
            {vatPreview.map((item) => (
              <div key={item.field}>
                {item.field}: {item.old || '—'} → {item.new || '—'}
              </div>
            ))}
          </div>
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
        <CrmTextField
          label={t('crm.companies.nip')}
          name='edit-nip'
          value={editForm.nip}
          onChange={setEdit('nip')}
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
          label={t('crm.companies.legalForm')}
          name='edit-legalForm'
          value={editForm.legalForm}
          onChange={setEdit('legalForm')}
        />
        <CrmTextField
          label={t('crm.companies.legalName')}
          name='edit-legalName'
          value={editForm.legalName}
          onChange={setEdit('legalName')}
        />
        <CrmTextField
          label={t('crm.companies.tradingName')}
          name='edit-tradingName'
          value={editForm.tradingName}
          onChange={setEdit('tradingName')}
        />
        <CrmTextField
          label={t('crm.companies.businessStatus')}
          name='edit-businessStatus'
          value={editForm.businessStatus}
          onChange={setEdit('businessStatus')}
        />
        <CrmTextField
          label={t('crm.companies.businessStartDate')}
          name='edit-businessStartDate'
          value={editForm.businessStartDate}
          onChange={setEdit('businessStartDate')}
        />
        <CrmTextField
          label={t('crm.companies.businessEndDate')}
          name='edit-businessEndDate'
          value={editForm.businessEndDate}
          onChange={setEdit('businessEndDate')}
        />
        <CrmTextField
          label={t('crm.companies.primaryPkdCode')}
          name='edit-primaryPkdCode'
          value={editForm.primaryPkdCode}
          onChange={setEdit('primaryPkdCode')}
        />
        <CrmTextAreaField
          label={t('crm.companies.pkdCodes')}
          name='edit-pkdCodes'
          hint={t('crm.companies.listHint')}
          value={editForm.pkdCodes}
          onChange={setEdit('pkdCodes')}
        />
        <CrmTextAreaField
          label={t('crm.companies.activityAddresses')}
          name='edit-activityAddresses'
          hint={t('crm.companies.listHint')}
          value={editForm.activityAddresses}
          onChange={setEdit('activityAddresses')}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
