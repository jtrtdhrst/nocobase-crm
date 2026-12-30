import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiClientError, createUuid, useApiClient } from '@nocobase/app-client';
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
import { isValidPolishNip, normalizeNip } from '#lib/nip';
import { registryListText } from './company-registry.js';
import {
  EMPTY_COMPANY_FORM,
  companyCreatePayload,
  companyUpdatePayload,
  type CompanyForm,
} from './company-form.js';
import {
  createCrmCompany,
  updateCrmCompany,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
} from './model.js';
import { useNipLookup, type NipLookupStatus } from './nip-lookup.js';
import {
  AddContactDialog,
  ClientRelationshipsSection,
  CompanyRelationshipActions,
  ContactPersonsSection,
} from './company-relationships.js';
import { CompanyEmailReviewPanel } from './company-email-review.js';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmTextAreaField,
  CrmTextField,
} from './shared.js';

function LookupStatus({
  status,
}: {
  readonly status: NipLookupStatus;
}): ReactElement | null {
  const { t } = useTranslation();
  switch (status) {
    case 'fetching':
      return (
        <p className='text-sm text-muted-foreground'>
          {t('crm.companies.vatFetching')}
        </p>
      );
    case 'enriched':
      return (
        <p className='text-sm text-muted-foreground'>
          {t('crm.companies.vatEnriched')}
        </p>
      );
    case 'notFound':
      return (
        <p className='text-sm text-muted-foreground'>
          {t('crm.companies.vatNotFound')}
        </p>
      );
    case 'failed':
      return (
        <p className='text-sm text-muted-foreground'>
          {t('crm.companies.vatFailed')}
        </p>
      );
    default:
      return null;
  }
}

const ALL = 'all';
const REGISTRY_FILTERS = ['all', 'withNip', 'withoutNip'] as const;
type RegistryFilter = (typeof REGISTRY_FILTERS)[number];
const SORT_COLUMNS = ['name', 'industry', 'phone', 'nip'] as const;

/**
 * The company list keeps its search and filters in the address, so a refresh,
 * a shared link or the back button shows the same list (as the other CRM
 * lists do). The page, page size and sorting stay with `useTableUrlState`.
 */
function useCompanyListState() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const industry = params.get('industry') ?? ALL;
  const requestedRegistry = params.get('registry');
  const registry: RegistryFilter = REGISTRY_FILTERS.includes(
    requestedRegistry as RegistryFilter,
  )
    ? (requestedRegistry as RegistryFilter)
    : ALL;
  const update = useCallback(
    (next: {
      query?: string;
      industry?: string;
      registry?: RegistryFilter;
    }) => {
      setParams(
        (current) => {
          const result = new URLSearchParams(current);
          if (next.query !== undefined) {
            if (next.query.trim()) result.set('q', next.query);
            else result.delete('q');
          }
          if (next.industry !== undefined) {
            if (next.industry === ALL) result.delete('industry');
            else result.set('industry', next.industry);
          }
          if (next.registry !== undefined) {
            if (next.registry === ALL) result.delete('registry');
            else result.set('registry', next.registry);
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
    industry,
    registry,
    setQuery: (value: string) => update({ query: value }),
    setIndustry: (value: string) => update({ industry: value }),
    setRegistry: (value: RegistryFilter) => update({ registry: value }),
    clearFilters: () => update({ query: '', industry: ALL, registry: ALL }),
  };
}

export default function CrmCompaniesPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const { rows, loading, error, errorStatus, reload } = useCrmRows<CrmCompany>(
    'crmCompanies',
    { all: true },
  );
  const contacts = useCrmRows<CrmContact>('crmContacts', { all: true });
  const [contactCompanyId, setContactCompanyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const {
    query,
    industry,
    registry,
    setQuery,
    setIndustry,
    setRegistry,
    clearFilters,
  } = useCompanyListState();
  const tableUrl = useTableUrlState({ sortColumns: SORT_COLUMNS });
  const industries = useMemo(
    () =>
      [
        ...new Set(
          rows
            .map((company) => company.industry?.trim())
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort((left, right) => left.localeCompare(right)),
    [rows],
  );
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((company) => {
      if (industry !== ALL && company.industry !== industry) return false;
      if (registry === 'withNip' && !company.nip) return false;
      if (registry === 'withoutNip' && company.nip) return false;
      if (!needle) return true;
      return [
        company.name,
        company.industry,
        company.phone,
        company.website,
        company.address,
        company.nip,
        company.regon,
        company.krs,
        company.legalName,
        company.tradingName,
      ].some((value) => (value ?? '').toLocaleLowerCase().includes(needle));
    });
  }, [industry, query, registry, rows]);
  const filtered = query.trim() !== '' || industry !== ALL || registry !== ALL;

  // Create dialog: one form, one edited-field set and one lookup.
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CompanyForm>(EMPTY_COMPANY_FORM);
  const formValues = useRef(form);
  useEffect(() => {
    formValues.current = form;
  }, [form]);
  const createEdited = useRef<Set<string>>(new Set());
  const [createNipError, setCreateNipError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const createLookup = useNipLookup({
    readValues: () => formValues.current,
    editedFields: () => createEdited.current,
    onPatch: (patch) => setForm((current) => ({ ...current, ...patch })),
  });
  const set =
    (key: keyof CompanyForm) =>
    (value: string): void => {
      createEdited.current.add(key);
      if (key === 'nip') setCreateNipError(null);
      setForm((current) => ({ ...current, [key]: value }));
    };

  const resetCreate = (): void => {
    createLookup.reset();
    createEdited.current = new Set();
    setForm(EMPTY_COMPANY_FORM);
    setCreateNipError(null);
    setCreateError(null);
  };

  // Edit dialog: the same shape, with the company id for the preview lookup.
  const [viewing, setViewing] = useState<CrmCompany | null>(null);
  const [editing, setEditing] = useState<CrmCompany | null>(null);
  const [editForm, setEditForm] = useState<CompanyForm>(EMPTY_COMPANY_FORM);
  const editValues = useRef(editForm);
  useEffect(() => {
    editValues.current = editForm;
  }, [editForm]);
  const editEdited = useRef<Set<string>>(new Set());
  const [editNipError, setEditNipError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const editLookup = useNipLookup({
    companyId: editing?.id,
    readValues: () => editValues.current,
    editedFields: () => editEdited.current,
    onPatch: (patch) => setEditForm((current) => ({ ...current, ...patch })),
  });
  const setEdit =
    (key: keyof CompanyForm) =>
    (value: string): void => {
      editEdited.current.add(key);
      if (key === 'nip') setEditNipError(null);
      setEditForm((current) => ({ ...current, [key]: value }));
    };
  const startEdit = (company: CrmCompany): void => {
    editEdited.current = new Set();
    editLookup.reset();
    setEditNipError(null);
    setEditError(null);
    setEditForm({
      name: company.name ?? '',
      industry: company.industry ?? '',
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
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.companies.name')}
        />
      ),
      cell: ({ row }) => (
        <RecordLink
          to={`/crm/customers/company/${encodeURIComponent(row.original.id)}`}
          className='block max-w-64 truncate'
          title={row.original.name}
        >
          {row.original.name}
        </RecordLink>
      ),
    },
    {
      accessorKey: 'industry',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.companies.industry')}
        />
      ),
      cell: ({ row }) => row.original.industry || '—',
    },
    {
      accessorKey: 'phone',
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t('crm.companies.phone')}
        />
      ),
      cell: ({ row }) => row.original.phone || '—',
    },
    {
      accessorKey: 'nip',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t('crm.companies.nip')} />
      ),
      cell: ({ row }) => row.original.nip || '—',
    },
    {
      id: 'actions',
      enableSorting: false,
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

  const submit = async (): Promise<void> => {
    const nip = normalizeNip(form.nip);
    if (nip && !isValidPolishNip(nip)) {
      setCreateNipError(t('crm.companies.vatInvalidNip'));
      return;
    }
    setCreateNipError(null);
    setCreateError(null);
    try {
      await createCrmCompany(
        api,
        companyCreatePayload(form, createEdited.current),
      );
      setOpen(false);
      resetCreate();
      await reload();
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.status === 409) {
        setCreateNipError(t('crm.companies.vatDuplicateNip'));
        return;
      }
      setCreateError(t('crm.failed'));
    }
  };

  const refreshVat = async (company: CrmCompany): Promise<void> => {
    const key = `${Date.now()}.${createUuid()}`;
    setActionError(null);
    try {
      await api.request({
        path: `/crmCompanies/${company.id}/refreshVat`,
        method: 'POST',
        headers: { 'Idempotency-Key': key },
      });
      await reload();
    } catch (cause) {
      setActionError(
        cause instanceof ApiClientError && cause.status === 403
          ? t('crm.forbidden')
          : t('crm.companies.vatRefreshFailed'),
      );
    }
  };

  const submitEdit = async (): Promise<void> => {
    if (!editing) {
      return;
    }
    const nip = normalizeNip(editForm.nip);
    if (nip && !isValidPolishNip(nip)) {
      setEditNipError(t('crm.companies.vatInvalidNip'));
      return;
    }
    setEditNipError(null);
    setEditError(null);
    const values = companyUpdatePayload(editForm, editEdited.current);
    if (!values) {
      setEditing(null);
      return;
    }
    try {
      await updateCrmCompany(api, editing.id, values);
      setEditing(null);
      editLookup.reset();
      await reload();
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.status === 409) {
        setEditNipError(t('crm.companies.vatDuplicateNip'));
        return;
      }
      setEditError(t('crm.failed'));
    }
  };

  const registryLabel = (value: RegistryFilter): string =>
    value === 'withNip'
      ? t('crm.companies.registryWithNip')
      : value === 'withoutNip'
        ? t('crm.companies.registryWithoutNip')
        : t('crm.companies.registryAll');
  const searchBox = (
    <DataTableSearch
      value={query}
      onSearch={setQuery}
      label={t('crm.companies.search')}
    />
  );
  const filterControls = (
    <>
      <DataTableFilter label={t('crm.companies.industryFilter')}>
        <Select
          value={industry}
          onValueChange={(value) => setIndustry(value ?? ALL)}
        >
          <SelectTrigger
            id='crm-companies-industry-filter'
            aria-label={t('crm.companies.industryFilter')}
          >
            <SelectValue>
              {(value: unknown) =>
                value === ALL ? t('crm.companies.allIndustries') : String(value)
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>
              {t('crm.companies.allIndustries')}
            </SelectItem>
            {industries.map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </DataTableFilter>
      <DataTableFilter label={t('crm.companies.registryFilter')}>
        <Select
          value={registry}
          onValueChange={(value) =>
            setRegistry(
              REGISTRY_FILTERS.includes(value as RegistryFilter)
                ? (value as RegistryFilter)
                : ALL,
            )
          }
        >
          <SelectTrigger
            id='crm-companies-registry-filter'
            aria-label={t('crm.companies.registryFilter')}
          >
            <SelectValue>
              {(value: unknown) => registryLabel(value as RegistryFilter)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {REGISTRY_FILTERS.map((value) => (
              <SelectItem key={value} value={value}>
                {registryLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </DataTableFilter>
    </>
  );
  const appliedFilterCount =
    (industry === ALL ? 0 : 1) + (registry === ALL ? 0 : 1);

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.companies.title')}
        actions={
          <Button
            onClick={() => {
              resetCreate();
              setOpen(true);
            }}
          >
            {t('crm.companies.new')}
          </Button>
        }
      />
      {actionError ? (
        <div className='flex flex-wrap items-center gap-2'>
          <p className='text-sm text-destructive' role='alert'>
            {actionError}
          </p>
          <Button
            type='button'
            size='sm'
            variant='ghost'
            onClick={() => setActionError(null)}
          >
            <X aria-hidden='true' />
            {t('crm.dismiss')}
          </Button>
        </div>
      ) : null}
      <CompanyEmailReviewPanel contacts={contacts.rows} />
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
        search={searchBox}
        filters={filterControls}
        filterCount={appliedFilterCount}
        summary={t('crm.companies.count', { count: filteredRows.length })}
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
            ? t('crm.companies.name')
            : column.id === 'industry'
              ? t('crm.companies.industry')
              : column.id === 'phone'
                ? t('crm.companies.phone')
                : column.id === 'nip'
                  ? t('crm.companies.nip')
                  : column.id
        }
        emptyMessage={
          filtered ? t('crm.companies.noResults') : t('crm.companies.empty')
        }
        renderCard={(row, card) => (
          <div className='flex min-w-0 items-start gap-3'>
            <div className='min-w-0 flex-1 space-y-1'>
              <RecordLink
                to={`/crm/customers/company/${encodeURIComponent(row.original.id)}`}
                className='block break-words font-medium'
              >
                {row.original.name}
              </RecordLink>
              <p className='text-sm text-muted-foreground'>
                {[row.original.industry, row.original.phone]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </p>
              <p className='text-xs text-muted-foreground'>
                {t('crm.companies.nip')}: {row.original.nip || '—'}
              </p>
            </div>
            {card.actions}
          </div>
        )}
      />
      <CrmFormDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) resetCreate();
        }}
        title={t('crm.companies.new')}
        onSubmit={submit}
      >
        <CrmTextField
          label={t('crm.companies.nip')}
          name='nip'
          value={form.nip}
          onChange={set('nip')}
          error={createNipError}
          onBlur={() => {
            const nip = normalizeNip(form.nip);
            if (nip !== form.nip) {
              setForm((current) => ({ ...current, nip }));
            }
            void createLookup.lookup(nip);
          }}
        />
        <LookupStatus status={createLookup.status} />
        {createError ? (
          <p className='text-sm text-destructive' role='alert'>
            {createError}
          </p>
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
      >
        {viewing ? (
          <>
            <ContactPersonsSection
              companyId={viewing.id}
              contacts={contacts.rows.filter(
                (contact) => contact.companyId === viewing.id,
              )}
              loading={contacts.loading}
              error={contacts.error}
              onAddContact={() => setContactCompanyId(viewing.id)}
            />
            <ClientRelationshipsSection
              companyId={viewing.id}
              contacts={contacts.rows}
            />
            <CompanyRelationshipActions
              companyId={viewing.id}
              companyName={viewing.name}
            />
          </>
        ) : null}
      </CrmDetailDialog>
      <AddContactDialog
        companyId={contactCompanyId ?? ''}
        open={contactCompanyId !== null}
        onOpenChange={(next) => {
          if (!next) setContactCompanyId(null);
        }}
        onCreated={contacts.reload}
      />
      <CrmFormDialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (!next) {
            editLookup.reset();
            setEditing(null);
            setEditNipError(null);
            setEditError(null);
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
          error={editNipError}
          onBlur={() => {
            const nip = normalizeNip(editForm.nip);
            if (nip !== editForm.nip) {
              setEditForm((current) => ({ ...current, nip }));
            }
            void editLookup.lookup(nip);
          }}
        />
        <LookupStatus status={editLookup.status} />
        {editError ? (
          <p className='text-sm text-destructive' role='alert'>
            {editError}
          </p>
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
          label={t('crm.companies.workingAddress')}
          name='edit-workingAddress'
          value={editForm.workingAddress}
          onChange={setEdit('workingAddress')}
        />
        <CrmTextField
          label={t('crm.companies.residenceAddress')}
          name='edit-residenceAddress'
          value={editForm.residenceAddress}
          onChange={setEdit('residenceAddress')}
        />
        <CrmTextField
          label={t('crm.companies.industry')}
          name='edit-industry'
          value={editForm.industry}
          onChange={setEdit('industry')}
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
