import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { ExternalLink } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  DataTable,
  DataTableColumnHeader,
  DataTableFilter,
  DataTableSearch,
} from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { Button } from '#components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { useTableUrlState } from '#hooks/use-table-url-state';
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

/** Select values: an empty string is not a valid item, so "no company" is its own value. */
const NO_COMPANY = '__none__';
const ALL_COMPANIES = '__all__';

/** The columns the URL may sort by; every other column offers no sort. */
const SORT_COLUMNS = ['name', 'email', 'phone', 'title', 'company'] as const;

interface ContactForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  title: string;
  companyId: string;
}

const EMPTY: ContactForm = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  title: '',
  companyId: NO_COMPANY,
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

function contactName(contact: CrmContact): string {
  return [contact.firstName, contact.lastName].filter(Boolean).join(' ');
}

function contactProfilePath(id: string): string {
  return `/crm/customers/contact/${encodeURIComponent(id)}`;
}

/**
 * The page's own list state in the URL: the search and the company filter.
 * Pagination and sorting live beside them through `useTableUrlState`, so a
 * reload, a shared link or the return from a profile keeps the list.
 */
function useContactListState(): {
  query: string;
  company: string;
  setQuery: (value: string) => void;
  setCompany: (value: string) => void;
  clearFilters: () => void;
} {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const company = params.get('company') ?? ALL_COMPANIES;
  const update = useCallback(
    (next: { query?: string; company?: string }) => {
      setParams(
        (current) => {
          const result = new URLSearchParams(current);
          if (next.query !== undefined) {
            if (next.query.trim()) result.set('q', next.query);
            else result.delete('q');
          }
          if (next.company !== undefined) {
            if (next.company === ALL_COMPANIES) result.delete('company');
            else result.set('company', next.company);
          }
          // A changed filter starts the list at its first page.
          result.delete('page');
          return result;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return {
    query,
    company,
    setQuery: (value) => update({ query: value }),
    setCompany: (value) => update({ company: value }),
    clearFilters: () => update({ query: '', company: ALL_COMPANIES }),
  };
}

export default function CrmContactsPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const { rows, loading, error, errorStatus, reload } =
    useCrmRows<CrmContact>('crmContacts');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const { query, company, setQuery, setCompany, clearFilters } =
    useContactListState();

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ContactForm>(EMPTY);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createEmailError, setCreateEmailError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const set =
    (key: keyof ContactForm) =>
    (value: string): void => {
      if (key === 'email') setCreateEmailError(null);
      setForm((current) => ({ ...current, [key]: value }));
    };

  const [viewing, setViewing] = useState<CrmContact | null>(null);
  const [editing, setEditing] = useState<CrmContact | null>(null);
  const [editForm, setEditForm] = useState<ContactForm>(EMPTY);
  const [editError, setEditError] = useState<string | null>(null);
  const [editEmailError, setEditEmailError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const setEdit =
    (key: keyof ContactForm) =>
    (value: string): void => {
      if (key === 'email') setEditEmailError(null);
      setEditForm((current) => ({ ...current, [key]: value }));
    };

  const companyNames = useMemo(
    () => new Map(companies.rows.map((entry) => [entry.id, entry.name])),
    [companies.rows],
  );
  const companyOptions = useMemo(
    () => [
      { value: NO_COMPANY, label: t('crm.contacts.noCompany') },
      ...companies.rows.map((entry) => ({
        value: entry.id,
        label: entry.name,
      })),
    ],
    [companies.rows, t],
  );
  const filterOptions = useMemo(
    () => [
      { value: ALL_COMPANIES, label: t('crm.contacts.allCompanies') },
      { value: NO_COMPANY, label: t('crm.contacts.individualClient') },
      ...companies.rows.map((entry) => ({
        value: entry.id,
        label: entry.name,
      })),
    ],
    [companies.rows, t],
  );

  /** A person without a company is an individual client, never an empty company. */
  const companyLabel = (contact: CrmContact): string =>
    contact.companyId
      ? (companyNames.get(contact.companyId) ?? '—')
      : t('crm.contacts.individualClient');

  const companyFilter = filterOptions.some((option) => option.value === company)
    ? company
    : ALL_COMPANIES;
  const filtered = Boolean(query.trim()) || companyFilter !== ALL_COMPANIES;
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((contact) => {
      if (companyFilter === NO_COMPANY && contact.companyId) return false;
      if (
        companyFilter !== ALL_COMPANIES &&
        companyFilter !== NO_COMPANY &&
        contact.companyId !== companyFilter
      ) {
        return false;
      }
      if (!needle) return true;
      return [
        contactName(contact),
        contact.email ?? '',
        contact.phone ?? '',
        contact.title ?? '',
        contact.companyId
          ? (companyNames.get(contact.companyId) ?? '')
          : t('crm.contacts.individualClient'),
      ].some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [companyFilter, companyNames, query, rows, t]);

  // The table paginates the filtered rows, so a page beyond their last one is corrected too.
  const tableUrl = useTableUrlState({
    sortColumns: SORT_COLUMNS,
    rowCount: filteredRows.length,
  });

  const emailError = (value: string): string | null => {
    const email = value.trim();
    return email && !EMAIL_PATTERN.test(email)
      ? t('crm.contacts.invalidEmail')
      : null;
  };

  const requestError = (cause: unknown, fallback: string): string =>
    cause instanceof ApiClientError && cause.status === 403
      ? t('crm.forbidden')
      : fallback;

  const startEdit = (contact: CrmContact): void => {
    setEditForm({
      firstName: contact.firstName ?? '',
      lastName: contact.lastName ?? '',
      email: contact.email ?? '',
      phone: contact.phone ?? '',
      title: contact.title ?? '',
      companyId: contact.companyId ?? NO_COMPANY,
    });
    setEditError(null);
    setEditEmailError(null);
    setEditing(contact);
  };

  const columns: ColumnDef<CrmContact>[] = [
    {
      id: 'name',
      accessorFn: contactName,
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t('crm.contacts.name')} />
      ),
      cell: ({ row }) => (
        <RecordLink to={contactProfilePath(row.original.id)}>
          {contactName(row.original)}
        </RecordLink>
      ),
    },
    {
      accessorKey: 'email',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.contacts.email')}
        />
      ),
      cell: ({ row }) => row.original.email || '—',
    },
    {
      accessorKey: 'phone',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.contacts.phone')}
        />
      ),
      cell: ({ row }) => row.original.phone || '—',
    },
    {
      accessorKey: 'title',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.contacts.jobTitle')}
        />
      ),
      cell: ({ row }) => row.original.title || '—',
    },
    {
      id: 'company',
      accessorFn: (contact) =>
        contact.companyId
          ? (companyNames.get(contact.companyId) ?? '')
          : t('crm.contacts.individualClient'),
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.contacts.company')}
        />
      ),
      cell: ({ row }) =>
        row.original.companyId ? (
          (companyNames.get(row.original.companyId) ?? '—')
        ) : (
          <span className='text-muted-foreground'>
            {t('crm.contacts.individualClient')}
          </span>
        ),
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => {
        const contact = row.original;
        return (
          <RowActions
            label={t('crm.actionsFor', { subject: contactName(contact) })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => setViewing(contact),
              },
              {
                key: 'profile',
                label: t('crm.customers.open'),
                render: <Link to={contactProfilePath(contact.id)} />,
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
    if (creating) return;
    const invalidEmail = emailError(form.email);
    if (invalidEmail) {
      setCreateEmailError(invalidEmail);
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      await createCrmRecord(api, 'crmContacts', {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        title: form.title.trim() || undefined,
        companyId: form.companyId === NO_COMPANY ? undefined : form.companyId,
      });
      setOpen(false);
      setForm(EMPTY);
      await reload();
    } catch (cause) {
      setCreateError(requestError(cause, t('crm.contacts.createFailed')));
    } finally {
      setCreating(false);
    }
  };

  const submitEdit = async (): Promise<void> => {
    if (!editing || saving) {
      return;
    }
    const invalidEmail = emailError(editForm.email);
    if (invalidEmail) {
      setEditEmailError(invalidEmail);
      return;
    }
    setEditError(null);
    setSaving(true);
    try {
      // The email is taken from its own field only: changing the company never
      // rewrites it. `null` clears an optional value, which the update helper
      // would drop as an empty string.
      await updateCrmRecord(api, 'crmContacts', editing.id, {
        firstName: editForm.firstName.trim(),
        lastName: editForm.lastName.trim(),
        email: editForm.email.trim() || null,
        phone: editForm.phone.trim() || null,
        title: editForm.title.trim() || null,
        companyId:
          editForm.companyId === NO_COMPANY ? null : editForm.companyId,
      });
      setEditing(null);
      await reload();
    } catch (cause) {
      setEditError(requestError(cause, t('crm.contacts.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const countLabel = t('crm.contacts.count', {
    count: filteredRows.length,
  });

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.contacts.title')}
        description={t('crm.contacts.description')}
        actions={
          <Button
            onClick={() => {
              setForm(EMPTY);
              setCreateError(null);
              setCreateEmailError(null);
              setOpen(true);
            }}
          >
            {t('crm.contacts.new')}
          </Button>
        }
      />
      <DataTable
        columns={columns}
        data={filteredRows}
        loading={loading}
        listState={
          error
            ? errorStatus === 403
              ? 'forbidden'
              : errorStatus === 401
                ? 'unauthenticated'
                : 'failed'
            : undefined
        }
        onRetry={error ? () => void reload() : undefined}
        search={
          <DataTableSearch
            value={query}
            onSearch={setQuery}
            label={t('crm.contacts.search')}
          />
        }
        filters={
          <DataTableFilter label={t('crm.contacts.company')}>
            <Select
              value={companyFilter}
              onValueChange={(value) => setCompany(String(value))}
            >
              <SelectTrigger
                id='crm-contacts-company-filter'
                aria-label={t('crm.contacts.company')}
              >
                <SelectValue>
                  {(value: unknown) =>
                    filterOptions.find((option) => option.value === value)
                      ?.label ?? t('crm.contacts.allCompanies')
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {filterOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DataTableFilter>
        }
        filterCount={companyFilter === ALL_COMPANIES ? 0 : 1}
        summary={!loading && !error ? countLabel : undefined}
        filtered={filtered}
        onClearFilters={clearFilters}
        paginationState={tableUrl.paginationState}
        onPaginationChange={tableUrl.onPaginationChange}
        sortingState={tableUrl.sortingState}
        onSortingChange={tableUrl.onSortingChange}
        sortableColumns={tableUrl.sortableColumns}
        pageSizeOptions={tableUrl.pageSizeOptions}
        getColumnLabel={(column) =>
          column.id === 'name'
            ? t('crm.contacts.name')
            : column.id === 'email'
              ? t('crm.contacts.email')
              : column.id === 'phone'
                ? t('crm.contacts.phone')
                : column.id === 'title'
                  ? t('crm.contacts.jobTitle')
                  : column.id === 'company'
                    ? t('crm.contacts.company')
                    : column.id
        }
        emptyMessage={
          filtered ? t('crm.contacts.noResults') : t('crm.contacts.empty')
        }
        renderCard={(row, card) => {
          const contact = row.original;
          return (
            <div className='flex min-w-0 items-start gap-3'>
              <div className='min-w-0 flex-1 space-y-1'>
                <RecordLink
                  to={contactProfilePath(contact.id)}
                  className='break-words'
                >
                  {contactName(contact)}
                </RecordLink>
                <p className='truncate text-sm text-muted-foreground'>
                  {companyLabel(contact)}
                </p>
                {contact.email ? (
                  <p className='truncate text-sm'>{contact.email}</p>
                ) : null}
                {contact.phone ? (
                  <p className='text-sm'>{contact.phone}</p>
                ) : null}
                {contact.title ? (
                  <p className='truncate text-xs text-muted-foreground'>
                    {contact.title}
                  </p>
                ) : null}
              </div>
              {card.actions}
            </div>
          );
        }}
      />
      <CrmFormDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setForm(EMPTY);
            setCreateError(null);
            setCreateEmailError(null);
          }
        }}
        title={t('crm.contacts.new')}
        submitting={creating}
        noValidate
        onSubmit={submit}
      >
        {createError ? (
          <p className='text-sm text-destructive' role='alert'>
            {createError}
          </p>
        ) : null}
        <CrmTextField
          label={t('crm.contacts.firstName')}
          name='contact-firstName'
          required
          value={form.firstName}
          onChange={set('firstName')}
        />
        <CrmTextField
          label={t('crm.contacts.lastName')}
          name='contact-lastName'
          required
          value={form.lastName}
          onChange={set('lastName')}
        />
        <CrmTextField
          label={t('crm.contacts.email')}
          name='contact-email'
          type='email'
          value={form.email}
          error={createEmailError}
          onChange={set('email')}
        />
        <CrmTextField
          label={t('crm.contacts.phone')}
          name='contact-phone'
          value={form.phone}
          onChange={set('phone')}
        />
        <CrmTextField
          label={t('crm.contacts.jobTitle')}
          name='contact-title'
          value={form.title}
          onChange={set('title')}
        />
        <CrmSelectField
          label={t('crm.contacts.company')}
          name='contact-companyId'
          value={form.companyId}
          onChange={set('companyId')}
          options={companyOptions}
        />
      </CrmFormDialog>
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) setViewing(null);
        }}
        title={viewing ? contactName(viewing) : ''}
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
                    : t('crm.contacts.individualClient'),
                },
              ]
            : []
        }
      >
        {viewing ? (
          <div className='flex flex-wrap gap-2 border-t pt-4'>
            <Button
              variant='outline'
              nativeButton={false}
              render={<Link to={contactProfilePath(viewing.id)} />}
            >
              <ExternalLink aria-hidden='true' />
              {t('crm.customers.open')}
            </Button>
            <Button
              variant='outline'
              onClick={() => {
                startEdit(viewing);
                setViewing(null);
              }}
            >
              {t('crm.edit')}
            </Button>
          </div>
        ) : null}
      </CrmDetailDialog>
      <CrmFormDialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (!next) {
            setEditing(null);
            setEditError(null);
            setEditEmailError(null);
          }
        }}
        title={t('crm.contacts.edit')}
        submitLabel={t('crm.save')}
        submitting={saving}
        noValidate
        onSubmit={submitEdit}
      >
        {editError ? (
          <p className='text-sm text-destructive' role='alert'>
            {editError}
          </p>
        ) : null}
        <CrmTextField
          label={t('crm.contacts.firstName')}
          name='edit-contact-firstName'
          required
          value={editForm.firstName}
          onChange={setEdit('firstName')}
        />
        <CrmTextField
          label={t('crm.contacts.lastName')}
          name='edit-contact-lastName'
          required
          value={editForm.lastName}
          onChange={setEdit('lastName')}
        />
        <CrmTextField
          label={t('crm.contacts.email')}
          name='edit-contact-email'
          type='email'
          value={editForm.email}
          error={editEmailError}
          onChange={setEdit('email')}
        />
        <CrmTextField
          label={t('crm.contacts.phone')}
          name='edit-contact-phone'
          value={editForm.phone}
          onChange={setEdit('phone')}
        />
        <CrmTextField
          label={t('crm.contacts.jobTitle')}
          name='edit-contact-title'
          value={editForm.title}
          onChange={setEdit('title')}
        />
        <CrmSelectField
          label={t('crm.contacts.company')}
          name='edit-contact-companyId'
          value={editForm.companyId}
          onChange={setEdit('companyId')}
          options={companyOptions}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
