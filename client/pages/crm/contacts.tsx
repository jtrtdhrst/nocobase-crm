import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { Button } from '#components/ui/button';
import {
  createCrmRecord,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
} from './model.js';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextField,
} from './shared.js';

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
  const { api, rows, loading, error, reload } =
    useCrmRows<CrmContact>('crmContacts');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const [viewing, setViewing] = useState<CrmContact | null>(null);
  const [editing, setEditing] = useState<CrmContact | null>(null);
  const [editForm, setEditForm] = useState(EMPTY);
  const setEdit =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));
  const startEdit = (contact: CrmContact): void => {
    setEditForm({
      firstName: contact.firstName ?? '',
      lastName: contact.lastName ?? '',
      email: contact.email ?? '',
      phone: contact.phone ?? '',
      title: contact.title ?? '',
      companyId: contact.companyId ?? '',
    });
    setEditing(contact);
  };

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

  const columns: ColumnDef<CrmContact>[] = [
    {
      accessorKey: 'lastName',
      header: t('crm.contacts.name'),
      cell: ({ row }) => (
        <RecordLink
          to={`/crm/customers/contact/${encodeURIComponent(row.original.id)}`}
        >
          {row.original.firstName} {row.original.lastName}
        </RecordLink>
      ),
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
      cell: ({ row }) =>
        row.original.companyId
          ? (companyNames.get(row.original.companyId) ?? '—')
          : '—',
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => {
        const contact = row.original;
        return (
          <RowActions
            label={t('crm.actionsFor', {
              subject: `${contact.firstName} ${contact.lastName}`,
            })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => setViewing(contact),
              },
              {
                key: 'profile',
                label: t('crm.customers.open'),
                render: (
                  <Link
                    to={`/crm/customers/contact/${encodeURIComponent(contact.id)}`}
                  />
                ),
              },
              {
                key: 'edit',
                label: t('crm.edit'),
                onClick: () => startEdit(contact),
              },
            ]}
          />
        );
      },
    },
  ];

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmContacts', { ...form });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  const submitEdit = async (): Promise<void> => {
    if (!editing) {
      return;
    }
    await updateCrmRecord(api, 'crmContacts', editing.id, {
      firstName: editForm.firstName,
      lastName: editForm.lastName,
      email: editForm.email,
      phone: editForm.phone,
      title: editForm.title,
    });
    setEditing(null);
    await reload();
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.contacts.title')}
        actions={
          <Button onClick={() => setOpen(true)}>{t('crm.contacts.new')}</Button>
        }
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.contacts.new')}
        onSubmit={submit}
      >
        <CrmTextField
          label={t('crm.contacts.firstName')}
          name='firstName'
          required
          value={form.firstName}
          onChange={set('firstName')}
        />
        <CrmTextField
          label={t('crm.contacts.lastName')}
          name='lastName'
          required
          value={form.lastName}
          onChange={set('lastName')}
        />
        <CrmTextField
          label={t('crm.contacts.email')}
          name='email'
          type='email'
          value={form.email}
          onChange={set('email')}
        />
        <CrmTextField
          label={t('crm.contacts.phone')}
          name='phone'
          value={form.phone}
          onChange={set('phone')}
        />
        <CrmTextField
          label={t('crm.contacts.jobTitle')}
          name='title'
          value={form.title}
          onChange={set('title')}
        />
        <CrmSelectField
          label={t('crm.contacts.company')}
          name='companyId'
          value={form.companyId}
          onChange={set('companyId')}
          options={companyOptions}
        />
      </CrmFormDialog>
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) {
            setViewing(null);
          }
        }}
        title={viewing ? `${viewing.firstName} ${viewing.lastName}` : ''}
        fields={
          viewing
            ? [
                { label: t('crm.contacts.email'), value: viewing.email ?? '' },
                { label: t('crm.contacts.phone'), value: viewing.phone ?? '' },
                {
                  label: t('crm.contacts.jobTitle'),
                  value: viewing.title ?? '',
                },
                {
                  label: t('crm.contacts.company'),
                  value: viewing.companyId
                    ? (companyNames.get(viewing.companyId) ?? '')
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
          label={t('crm.contacts.firstName')}
          name='edit-firstName'
          required
          value={editForm.firstName}
          onChange={setEdit('firstName')}
        />
        <CrmTextField
          label={t('crm.contacts.lastName')}
          name='edit-lastName'
          required
          value={editForm.lastName}
          onChange={setEdit('lastName')}
        />
        <CrmTextField
          label={t('crm.contacts.email')}
          name='edit-email'
          type='email'
          value={editForm.email}
          onChange={setEdit('email')}
        />
        <CrmTextField
          label={t('crm.contacts.phone')}
          name='edit-phone'
          value={editForm.phone}
          onChange={setEdit('phone')}
        />
        <CrmTextField
          label={t('crm.contacts.jobTitle')}
          name='edit-title'
          value={editForm.title}
          onChange={setEdit('title')}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
