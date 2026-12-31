import {
  ApiClientError,
  resolveListState,
  useSubmission,
} from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { UsersClient } from '@nocobase/app-plugin-users/client/user-client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  DataTable,
  DataTableColumnHeader,
  DataTableFilter,
  DataTableSearch,
} from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { Input } from '#components/ui/input';
import { Label } from '#components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import {
  createMatter,
  MATTER_STATUSES,
  updateCrmRecord,
  useCrmRows,
  type CrmApiClient,
  type CrmCompany,
  type CrmContact,
  type CrmLead,
  type CrmMatter,
  type CrmOpportunity,
} from './model.js';
import {
  formatMatterDate,
  matterClientLabel,
  matterStatusTone,
  resolveMatterClient,
  resolveMatterClosedAt,
} from './matter-utils.js';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextAreaField,
  CrmTextField,
} from './shared.js';

interface MatterFormValues {
  readonly matterNumber: string;
  readonly title: string;
  readonly description: string;
  readonly status: string;
  readonly clientCompanyId: string;
  readonly clientContactId: string;
  readonly leadId: string;
  readonly opportunityId: string;
}

const EMPTY: MatterFormValues = {
  matterNumber: '',
  title: '',
  description: '',
  status: 'open',
  clientCompanyId: '',
  clientContactId: '',
  leadId: '',
  opportunityId: '',
};

type ClientType = 'all' | 'company' | 'person' | 'none';

const MAX_TITLE = 255;
const MAX_NUMBER = 64;
const MAX_DESCRIPTION = 5000;

export default function CrmMattersPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { session } = useAuthentication();
  const matters = useCrmRows<CrmMatter>('crmMatters');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const leads = useCrmRows<CrmLead>('crmLeads');
  const opportunities = useCrmRows<CrmOpportunity>('crmOpportunities');
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.matters' },
    action: 'create',
  });
  const { can: canEdit } = useCan({
    resource: { type: 'composite', id: 'crm.matters' },
    action: 'edit',
  });
  const { can: canReadUsers } = useCan({
    resource: { type: 'user', id: '*' },
    action: 'read',
  });

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState<ClientType>('all');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createNumberError, setCreateNumberError] = useState<string | null>(
    null,
  );
  const [editing, setEditing] = useState<CrmMatter | null>(null);
  const [editForm, setEditForm] = useState(EMPTY);
  const [editError, setEditError] = useState<string | null>(null);
  const [editNumberError, setEditNumberError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [viewing, setViewing] = useState<CrmMatter | null>(null);
  const creation = useSubmission({ scope: 'crm.matters:create' });

  const userId = session?.user.id ? String(session.user.id) : '';
  const ownerIds = useMemo(
    () => matters.rows.map((matter) => matter.ownerId).filter(Boolean),
    [matters.rows],
  );
  const ownerNames = useOwnerNames(matters.api, ownerIds, canReadUsers);
  const ownerName = useCallback(
    (id: string | undefined): string => {
      if (!id) return '';
      if (id === userId) {
        return (
          session?.user.name || session?.user.email || t('crm.matters.you')
        );
      }
      return ownerNames[id] || t('crm.matters.otherOwner');
    },
    [ownerNames, session?.user.email, session?.user.name, t, userId],
  );

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
  );
  const contactNames = useMemo(
    () =>
      new Map(
        contacts.rows.map((contact) => [
          contact.id,
          `${contact.firstName} ${contact.lastName}`.trim(),
        ]),
      ),
    [contacts.rows],
  );
  const leadById = useMemo(
    () => new Map(leads.rows.map((lead) => [lead.id, lead])),
    [leads.rows],
  );
  const opportunityById = useMemo(
    () => new Map(opportunities.rows.map((item) => [item.id, item])),
    [opportunities.rows],
  );

  const companyOptions = useMemo(
    () =>
      companies.rows.map((company) => ({
        value: company.id,
        label: company.name,
      })),
    [companies.rows],
  );
  const contactOptions = useMemo(
    () =>
      contacts.rows.map((contact) => ({
        value: contact.id,
        label: `${contact.firstName} ${contact.lastName}`.trim(),
      })),
    [contacts.rows],
  );
  const leadOptions = useMemo(
    () => leads.rows.map((lead) => ({ value: lead.id, label: lead.title })),
    [leads.rows],
  );
  const opportunityOptions = useMemo(
    () =>
      opportunities.rows.map((item) => ({
        value: item.id,
        label: item.title,
      })),
    [opportunities.rows],
  );

  const clientOf = useCallback(
    (matter: CrmMatter) =>
      matterClientLabel(
        matter,
        { companyNames, contactNames },
        leadById,
        opportunityById,
      ),
    [companyNames, contactNames, leadById, opportunityById],
  );

  const activeFilters =
    Boolean(query.trim()) || statusFilter !== 'all' || clientFilter !== 'all';
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return matters.rows.filter((matter) => {
      if (statusFilter !== 'all' && matter.status !== statusFilter)
        return false;
      const client = resolveMatterClient(
        matter,
        matter.leadId ? leadById.get(matter.leadId) : undefined,
        matter.opportunityId
          ? opportunityById.get(matter.opportunityId)
          : undefined,
      );
      if (clientFilter === 'company' && !client.clientCompanyId) return false;
      if (clientFilter === 'person' && !client.clientContactId) return false;
      if (
        clientFilter === 'none' &&
        (client.clientCompanyId || client.clientContactId)
      )
        return false;
      if (!needle) return true;
      const display = clientOf(matter);
      return [
        matter.matterNumber,
        matter.title,
        matter.description ?? '',
        display.label,
        matter.leadId ? (leadById.get(matter.leadId)?.title ?? '') : '',
        matter.opportunityId
          ? (opportunityById.get(matter.opportunityId)?.title ?? '')
          : '',
        t(`crm.matters.statuses.${matter.status}`),
      ].some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [
    clientFilter,
    clientOf,
    leadById,
    matters.rows,
    opportunityById,
    query,
    statusFilter,
    t,
  ]);

  const listState = matters.error
    ? matters.rows.length > 0
      ? 'refresh-failed'
      : matters.errorStatus === 403
        ? 'forbidden'
        : matters.errorStatus === 401
          ? 'unauthenticated'
          : 'failed'
    : resolveListState(
        { data: matters.rows, isPending: matters.loading },
        filteredRows.length,
        activeFilters,
      );

  const relatedLoading =
    companies.loading ||
    contacts.loading ||
    leads.loading ||
    opportunities.loading;
  const relatedError = Boolean(
    companies.error || contacts.error || leads.error || opportunities.error,
  );
  const relatedRetry = (): void => {
    void companies.reload();
    void contacts.reload();
    void leads.reload();
    void opportunities.reload();
  };

  const formatDate = (value: string | null | undefined): string =>
    formatMatterDate(value, i18n.language);

  const set =
    (key: keyof MatterFormValues) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const setEdit =
    (key: keyof MatterFormValues) =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));

  /** A chosen lead or opportunity completes an empty client, never replaces one. */
  const chooseLink = (
    key: 'leadId' | 'opportunityId',
    value: string,
    values: MatterFormValues,
    setValue: (key: keyof MatterFormValues) => (value: string) => void,
  ): void => {
    setValue(key)(value);
    if (!value) return;
    const source =
      key === 'leadId' ? leadById.get(value) : opportunityById.get(value);
    if (!source) return;
    if (!values.clientCompanyId && source.companyId)
      setValue('clientCompanyId')(source.companyId);
    if (!values.clientContactId && source.contactId)
      setValue('clientContactId')(source.contactId);
  };

  const openCreate = (): void => {
    setForm(EMPTY);
    setCreateError(null);
    setCreateNumberError(null);
    setOpen(true);
  };
  const startEdit = useCallback((matter: CrmMatter): void => {
    setEditForm({
      matterNumber: matter.matterNumber ?? '',
      title: matter.title ?? '',
      description: matter.description ?? '',
      status: matter.status ?? 'open',
      clientCompanyId: matter.clientCompanyId ?? '',
      clientContactId: matter.clientContactId ?? '',
      leadId: matter.leadId ?? '',
      opportunityId: matter.opportunityId ?? '',
    });
    setEditError(null);
    setEditNumberError(null);
    setEditing(matter);
  }, []);

  const submit = async (): Promise<void> => {
    setCreateError(null);
    setCreateNumberError(null);
    const title = form.title.trim();
    if (!title || title.length > MAX_TITLE) return;
    if (form.matterNumber.trim().length > MAX_NUMBER) {
      setCreateNumberError(t('crm.matters.numberTooLong'));
      return;
    }
    if (form.description.length > MAX_DESCRIPTION) {
      setCreateError(t('crm.matters.descriptionTooLong'));
      return;
    }
    try {
      await creation.run({ values: form }, async (key, signal, input) => {
        const client = resolveMatterClient(
          input.values,
          input.values.leadId ? leadById.get(input.values.leadId) : undefined,
          input.values.opportunityId
            ? opportunityById.get(input.values.opportunityId)
            : undefined,
        );
        await createMatter(
          matters.api,
          {
            title: input.values.title.trim(),
            matterNumber: input.values.matterNumber.trim() || undefined,
            description: input.values.description.trim() || undefined,
            status: input.values.status as (typeof MATTER_STATUSES)[number],
            clientCompanyId: client.clientCompanyId || undefined,
            clientContactId: client.clientContactId || undefined,
            leadId: input.values.leadId || undefined,
            opportunityId: input.values.opportunityId || undefined,
          },
          key,
          signal,
        );
        return { saved: true };
      });
      setOpen(false);
      setForm(EMPTY);
      await matters.reload();
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.status === 409) {
        setCreateNumberError(t('crm.matters.duplicateNumber'));
        return;
      }
      setCreateError(t('crm.matters.saveFailed'));
    }
  };

  const saveEdit = async (): Promise<void> => {
    if (!editing || savingEdit) return;
    setEditError(null);
    setEditNumberError(null);
    const title = editForm.title.trim();
    if (!title || title.length > MAX_TITLE) return;
    if (!editForm.matterNumber.trim()) {
      setEditNumberError(t('crm.matters.numberRequired'));
      return;
    }
    if (editForm.matterNumber.trim().length > MAX_NUMBER) {
      setEditNumberError(t('crm.matters.numberTooLong'));
      return;
    }
    if (editForm.description.length > MAX_DESCRIPTION) {
      setEditError(t('crm.matters.descriptionTooLong'));
      return;
    }
    const matterNumber = editForm.matterNumber.trim();
    if (
      matters.rows.some(
        (matter) =>
          matter.id !== editing.id && matter.matterNumber === matterNumber,
      )
    ) {
      setEditNumberError(t('crm.matters.duplicateNumber'));
      return;
    }
    const client = resolveMatterClient(
      editForm,
      editForm.leadId ? leadById.get(editForm.leadId) : undefined,
      editForm.opportunityId
        ? opportunityById.get(editForm.opportunityId)
        : undefined,
    );
    setSavingEdit(true);
    try {
      await updateCrmRecord(matters.api, 'crmMatters', editing.id, {
        matterNumber,
        title,
        description: editForm.description.trim() || null,
        status: editForm.status,
        clientCompanyId: client.clientCompanyId || null,
        clientContactId: client.clientContactId || null,
        leadId: editForm.leadId || null,
        opportunityId: editForm.opportunityId || null,
        closedAt: resolveMatterClosedAt(editing, editForm.status),
      });
      setEditing(null);
      await matters.reload();
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.status === 409) {
        setEditNumberError(t('crm.matters.duplicateNumber'));
        return;
      }
      setEditError(t('crm.matters.saveFailed'));
    } finally {
      setSavingEdit(false);
    }
  };

  const columns = useMemo<ColumnDef<CrmMatter>[]>(
    () => [
      {
        accessorKey: 'matterNumber',
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t('crm.matters.number')}
          />
        ),
        cell: ({ row }) => (
          <span className='font-medium tabular-nums'>
            {row.original.matterNumber}
          </span>
        ),
      },
      {
        accessorKey: 'title',
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t('crm.matters.matterTitle')}
          />
        ),
      },
      {
        accessorKey: 'status',
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t('crm.matters.status')}
          />
        ),
        cell: ({ row }) => (
          <StatusBadge tone={matterStatusTone(row.original.status)}>
            {t(`crm.matters.statuses.${row.original.status}`)}
          </StatusBadge>
        ),
      },
      {
        id: 'client',
        accessorFn: (matter) => clientOf(matter).label,
        header: t('crm.matters.client'),
        enableSorting: false,
        cell: ({ row }) => (
          <ClientValue matter={row.original} clientOf={clientOf} />
        ),
      },
      {
        id: 'lead',
        accessorFn: (matter) =>
          matter.leadId ? (leadById.get(matter.leadId)?.title ?? '') : '',
        header: t('crm.matters.lead'),
        enableSorting: false,
        cell: ({ row }) =>
          row.original.leadId
            ? (leadById.get(row.original.leadId)?.title ?? '—')
            : '—',
      },
      {
        id: 'opportunity',
        accessorFn: (matter) =>
          matter.opportunityId
            ? (opportunityById.get(matter.opportunityId)?.title ?? '')
            : '',
        header: t('crm.matters.opportunity'),
        enableSorting: false,
        cell: ({ row }) =>
          row.original.opportunityId
            ? (opportunityById.get(row.original.opportunityId)?.title ?? '—')
            : '—',
      },
      {
        id: 'owner',
        accessorFn: (matter) => ownerName(matter.ownerId),
        header: t('crm.matters.owner'),
        enableSorting: false,
        cell: ({ row }) => (
          <span className='block max-w-40 truncate'>
            {ownerName(row.original.ownerId)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className='sr-only'>{t('crm.actions')}</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const matter = row.original;
          return (
            <RowActions
              label={t('crm.actionsFor', { subject: matter.title })}
              actions={[
                {
                  key: 'view',
                  label: t('crm.view'),
                  onClick: () => setViewing(matter),
                },
                canEdit
                  ? {
                      key: 'edit',
                      label: t('crm.edit'),
                      onClick: () => startEdit(matter),
                    }
                  : null,
              ]}
            />
          );
        },
      },
    ],
    [canEdit, clientOf, leadById, opportunityById, ownerName, startEdit, t],
  );

  const matterForm = (
    values: MatterFormValues,
    setValue: (key: keyof MatterFormValues) => (value: string) => void,
    options: {
      readonly numberError: string | null;
      readonly numberRequired: boolean;
      readonly owner: string;
      readonly openedAt: string;
      readonly closedAt: string;
    },
  ): ReactElement => (
    <>
      {relatedError ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-wrap items-center justify-between gap-2'>
            <span>{t('crm.matters.optionsFailed')}</span>
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={relatedRetry}
            >
              {t('crm.matters.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : relatedLoading ? (
        <p className='text-sm text-muted-foreground' role='status'>
          {t('crm.matters.loadingOptions')}
        </p>
      ) : null}
      <CrmTextField
        label={t('crm.matters.number')}
        name='matter-number'
        value={values.matterNumber}
        onChange={setValue('matterNumber')}
        required={options.numberRequired}
        error={options.numberError}
      />
      <p className='-mt-2 text-xs text-muted-foreground'>
        {t('crm.matters.numberHint')}
      </p>
      <CrmTextField
        label={t('crm.matters.matterTitle')}
        name='matter-title'
        required
        value={values.title}
        onChange={setValue('title')}
        error={
          values.title.trim().length > MAX_TITLE
            ? t('crm.matters.titleTooLong')
            : undefined
        }
      />
      <CrmTextAreaField
        label={t('crm.matters.description')}
        name='matter-description'
        value={values.description}
        onChange={setValue('description')}
      />
      <CrmSelectField
        label={t('crm.matters.status')}
        name='matter-status'
        value={values.status}
        onChange={setValue('status')}
        options={MATTER_STATUSES.map((status) => ({
          value: status,
          label: t(`crm.matters.statuses.${status}`),
        }))}
      />
      <CrmSelectField
        label={t('crm.matters.clientCompany')}
        name='matter-client-company'
        value={values.clientCompanyId}
        onChange={setValue('clientCompanyId')}
        disabled={relatedLoading}
        options={companyOptions}
        allowClear
        clearLabel={t('crm.matters.clearSelection')}
        hint={
          companyOptions.length === 0
            ? t('crm.matters.noCompanies')
            : t('crm.matters.clientInheritHint')
        }
      />
      <CrmSelectField
        label={t('crm.matters.clientContact')}
        name='matter-client-contact'
        value={values.clientContactId}
        onChange={setValue('clientContactId')}
        disabled={relatedLoading}
        options={contactOptions}
        allowClear
        clearLabel={t('crm.matters.clearSelection')}
        hint={
          contactOptions.length === 0
            ? t('crm.matters.noContacts')
            : t('crm.matters.clientInheritHint')
        }
      />
      <CrmSelectField
        label={t('crm.matters.lead')}
        name='matter-lead'
        value={values.leadId}
        onChange={(value) => chooseLink('leadId', value, values, setValue)}
        disabled={relatedLoading}
        options={leadOptions}
        allowClear
        clearLabel={t('crm.matters.clearSelection')}
        hint={leadOptions.length === 0 ? t('crm.matters.noLeads') : undefined}
      />
      <CrmSelectField
        label={t('crm.matters.opportunity')}
        name='matter-opportunity'
        value={values.opportunityId}
        onChange={(value) =>
          chooseLink('opportunityId', value, values, setValue)
        }
        disabled={relatedLoading}
        options={opportunityOptions}
        allowClear
        clearLabel={t('crm.matters.clearSelection')}
        hint={
          opportunityOptions.length === 0
            ? t('crm.matters.noOpportunities')
            : undefined
        }
      />
      <ReadOnlyField
        label={t('crm.matters.owner')}
        name='matter-owner'
        value={options.owner}
        hint={t('crm.matters.ownerHint')}
      />
      <ReadOnlyField
        label={t('crm.matters.openedAt')}
        name='matter-opened-at'
        value={options.openedAt}
        hint={options.openedAt ? undefined : t('crm.matters.openedHint')}
      />
      <ReadOnlyField
        label={t('crm.matters.closedAt')}
        name='matter-closed-at'
        value={options.closedAt}
        hint={t('crm.matters.closedHint')}
      />
    </>
  );

  const inheritedNote = (
    inheritedFrom: 'lead' | 'opportunity' | undefined,
  ): ReactNode =>
    inheritedFrom ? (
      <span className='text-muted-foreground'>
        {' · '}
        {inheritedFrom === 'lead'
          ? t('crm.matters.inheritedFromLead')
          : t('crm.matters.inheritedFromOpportunity')}
      </span>
    ) : null;

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.matters.title')}
        description={t('crm.matters.pageDescription')}
        actions={
          canCreate ? (
            <Button onClick={openCreate}>{t('crm.matters.new')}</Button>
          ) : null
        }
      />
      <DataTable
        columns={columns}
        data={filteredRows}
        getRowId={(matter) => matter.id}
        loading={matters.loading}
        listState={listState}
        onRetry={() => void matters.reload()}
        search={
          <DataTableSearch
            value={query}
            onSearch={setQuery}
            label={t('crm.matters.search')}
          />
        }
        filters={
          <>
            <DataTableFilter label={t('crm.matters.status')}>
              <Select
                value={statusFilter}
                onValueChange={(value) => setStatusFilter(String(value))}
              >
                <SelectTrigger
                  id='crm-matters-status-filter'
                  aria-label={t('crm.matters.status')}
                >
                  <SelectValue>
                    {(value: unknown) =>
                      value === 'all'
                        ? t('crm.matters.allStatuses')
                        : t(`crm.matters.statuses.${String(value)}`)
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>
                    {t('crm.matters.allStatuses')}
                  </SelectItem>
                  {MATTER_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {t(`crm.matters.statuses.${status}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </DataTableFilter>
            <DataTableFilter label={t('crm.matters.clientType')}>
              <Select
                value={clientFilter}
                onValueChange={(value) =>
                  setClientFilter(String(value) as ClientType)
                }
              >
                <SelectTrigger
                  id='crm-matters-client-filter'
                  aria-label={t('crm.matters.clientType')}
                >
                  <SelectValue>
                    {(value: unknown) =>
                      value === 'company'
                        ? t('crm.matters.clientCompany')
                        : value === 'person'
                          ? t('crm.matters.clientContact')
                          : value === 'none'
                            ? t('crm.matters.noClient')
                            : t('crm.matters.allClients')
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>
                    {t('crm.matters.allClients')}
                  </SelectItem>
                  <SelectItem value='company'>
                    {t('crm.matters.clientCompany')}
                  </SelectItem>
                  <SelectItem value='person'>
                    {t('crm.matters.clientContact')}
                  </SelectItem>
                  <SelectItem value='none'>
                    {t('crm.matters.noClient')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </DataTableFilter>
          </>
        }
        filterCount={
          Number(statusFilter !== 'all') + Number(clientFilter !== 'all')
        }
        filtered={activeFilters}
        onClearFilters={() => {
          setQuery('');
          setStatusFilter('all');
          setClientFilter('all');
        }}
        emptyMessage={
          activeFilters
            ? t('crm.matters.noResults')
            : t('crm.matters.noMatters')
        }
        getColumnLabel={(column) =>
          column.id === 'matterNumber'
            ? t('crm.matters.number')
            : column.id === 'title'
              ? t('crm.matters.matterTitle')
              : column.id === 'status'
                ? t('crm.matters.status')
                : column.id === 'client'
                  ? t('crm.matters.client')
                  : column.id === 'lead'
                    ? t('crm.matters.lead')
                    : column.id === 'opportunity'
                      ? t('crm.matters.opportunity')
                      : column.id === 'owner'
                        ? t('crm.matters.owner')
                        : column.id
        }
        renderCard={(row, card) => {
          const matter = row.original;
          const client = clientOf(matter);
          return (
            <div className='grid gap-3 rounded-lg border bg-card p-4'>
              <div className='flex min-w-0 items-start justify-between gap-3'>
                <div className='min-w-0'>
                  <div className='text-xs text-muted-foreground tabular-nums'>
                    {matter.matterNumber}
                  </div>
                  <div className='truncate font-medium' title={matter.title}>
                    {matter.title}
                  </div>
                </div>
                {card.actions}
              </div>
              <StatusBadge tone={matterStatusTone(matter.status)}>
                {t(`crm.matters.statuses.${matter.status}`)}
              </StatusBadge>
              <dl className='grid min-w-0 gap-2 text-sm'>
                <CardValue
                  label={t('crm.matters.client')}
                  value={
                    <>
                      {client.label || '—'}
                      {inheritedNote(client.inheritedFrom)}
                    </>
                  }
                />
                <CardValue
                  label={t('crm.matters.lead')}
                  value={
                    matter.leadId
                      ? (leadById.get(matter.leadId)?.title ?? '')
                      : ''
                  }
                />
                <CardValue
                  label={t('crm.matters.opportunity')}
                  value={
                    matter.opportunityId
                      ? (opportunityById.get(matter.opportunityId)?.title ?? '')
                      : ''
                  }
                />
                <CardValue
                  label={t('crm.matters.owner')}
                  value={ownerName(matter.ownerId)}
                />
                <CardValue
                  label={t('crm.matters.openedAt')}
                  value={formatDate(matter.openedAt)}
                />
              </dl>
            </div>
          );
        }}
      />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.matters.new')}
        onSubmit={submit}
        submitting={creation.submitting}
      >
        {createError ? (
          <Alert variant='destructive'>
            <AlertDescription>{createError}</AlertDescription>
          </Alert>
        ) : null}
        {matterForm(form, set, {
          numberError: createNumberError,
          numberRequired: false,
          owner: session?.user.name ?? ownerName(userId),
          openedAt: '',
          closedAt: '',
        })}
      </CrmFormDialog>
      <CrmFormDialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (!next) setEditing(null);
        }}
        title={t('crm.matters.editTitle')}
        submitLabel={t('crm.save')}
        onSubmit={saveEdit}
        submitting={savingEdit}
      >
        {editError ? (
          <Alert variant='destructive'>
            <AlertDescription>{editError}</AlertDescription>
          </Alert>
        ) : null}
        {matterForm(editForm, setEdit, {
          numberError: editNumberError,
          numberRequired: true,
          owner: ownerName(editing?.ownerId),
          openedAt: formatDate(editing?.openedAt),
          closedAt: formatDate(editing?.closedAt),
        })}
      </CrmFormDialog>
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) setViewing(null);
        }}
        title={viewing?.title ?? ''}
        fields={
          viewing
            ? [
                {
                  label: t('crm.matters.number'),
                  value: viewing.matterNumber,
                },
                {
                  label: t('crm.matters.status'),
                  value: (
                    <StatusBadge tone={matterStatusTone(viewing.status)}>
                      {t(`crm.matters.statuses.${viewing.status}`)}
                    </StatusBadge>
                  ),
                },
                {
                  label: t('crm.matters.client'),
                  value: (
                    <>
                      {clientOf(viewing).label || '—'}
                      {inheritedNote(clientOf(viewing).inheritedFrom)}
                    </>
                  ),
                },
                {
                  label: t('crm.matters.lead'),
                  value: viewing.leadId
                    ? (leadById.get(viewing.leadId)?.title ?? '')
                    : '',
                },
                {
                  label: t('crm.matters.opportunity'),
                  value: viewing.opportunityId
                    ? (opportunityById.get(viewing.opportunityId)?.title ?? '')
                    : '',
                },
                {
                  label: t('crm.matters.owner'),
                  value: ownerName(viewing.ownerId),
                },
                {
                  label: t('crm.matters.openedAt'),
                  value: formatDate(viewing.openedAt),
                },
                {
                  label: t('crm.matters.closedAt'),
                  value: formatDate(viewing.closedAt),
                },
                {
                  label: t('crm.matters.description'),
                  value: viewing.description ?? '',
                },
              ]
            : []
        }
      >
        {viewing && relatedLoading ? (
          <p className='text-sm text-muted-foreground' role='status'>
            {t('crm.matters.loadingOptions')}
          </p>
        ) : null}
        {viewing && relatedError ? (
          <Alert variant='destructive'>
            <AlertDescription className='flex flex-wrap items-center justify-between gap-2'>
              <span>{t('crm.matters.optionsFailed')}</span>
              <Button
                type='button'
                size='sm'
                variant='outline'
                onClick={relatedRetry}
              >
                {t('crm.matters.retry')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
      </CrmDetailDialog>
    </PageContainer>
  );
}

function ClientValue({
  matter,
  clientOf,
}: {
  readonly matter: CrmMatter;
  readonly clientOf: (matter: CrmMatter) => {
    readonly label: string;
    readonly inheritedFrom?: 'lead' | 'opportunity';
  };
}): ReactElement {
  const { t } = useTranslation();
  const client = clientOf(matter);
  return (
    <span className='block max-w-48 truncate' title={client.label}>
      {client.label || '—'}
      {client.inheritedFrom ? (
        <span className='text-muted-foreground'>
          {' · '}
          {client.inheritedFrom === 'lead'
            ? t('crm.matters.inheritedFromLead')
            : t('crm.matters.inheritedFromOpportunity')}
        </span>
      ) : null}
    </span>
  );
}

function CardValue({
  label,
  value,
}: {
  readonly label: string;
  readonly value: ReactNode;
}): ReactElement {
  return (
    <div className='grid min-w-0 grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-2'>
      <dt className='text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 break-words'>{value || '—'}</dd>
    </div>
  );
}

function ReadOnlyField({
  label,
  name,
  value,
  hint,
}: {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly hint?: string;
}): ReactElement {
  return (
    <div className='space-y-2'>
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        value={value}
        readOnly
        className='text-muted-foreground'
        aria-describedby={hint ? `${name}-hint` : undefined}
      />
      {hint ? (
        <p id={`${name}-hint`} className='text-xs text-muted-foreground'>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Names for owner ids, when the viewer may read users; unknown ids fall back to a generic label. */
function useOwnerNames(
  api: CrmApiClient,
  ownerIds: readonly string[],
  allowed: boolean,
): Readonly<Record<string, string>> {
  const uniqueIds = useMemo(() => [...new Set(ownerIds)].sort(), [ownerIds]);
  const idKey = uniqueIds.join('\u0000');
  const [result, setResult] = useState<{
    readonly idKey: string;
    readonly names: Readonly<Record<string, string>>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (!allowed || uniqueIds.length === 0) return;
    const users = new UsersClient(api);
    const chunks: string[][] = [];
    for (let index = 0; index < uniqueIds.length; index += 100) {
      chunks.push(uniqueIds.slice(index, index + 100));
    }
    void Promise.all(
      chunks.map((chunk) => users.listScopeCandidates({ ids: chunk })),
    )
      .then((pages) => {
        if (!active) return;
        setResult({
          idKey,
          names: Object.fromEntries(
            pages.flatMap((page) =>
              page.items.map((person) => [person.id, person.name]),
            ),
          ),
        });
      })
      .catch(() => {
        if (active) setResult({ idKey, names: {} });
      });
    return () => {
      active = false;
    };
  }, [allowed, api, idKey, uniqueIds]);

  return allowed && result?.idKey === idKey ? result.names : {};
}
