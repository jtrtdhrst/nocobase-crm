import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { UsersClient } from '@nocobase/app-plugin-users/client/user-client';
import { useLocale, useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { CircleAlertIcon, PlusIcon, TriangleAlertIcon } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import {
  DataTable,
  DataTableFilter,
  DataTableSearch,
} from '#components/data-table';
import { DatePicker } from '#components/date-picker';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#components/ui/alert-dialog';
import { Button } from '#components/ui/button';
import { Checkbox } from '#components/ui/checkbox';
import { Label } from '#components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '#components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import { Textarea } from '#components/ui/textarea';
import {
  confirmCrmLegalDeadline,
  createCrmLegalCase,
  createCrmRecord,
  deleteCrmLegalDeadline,
  getCrmLegalDeadlineHistory,
  getCrmLegalRegister,
  updateCrmLegalDeadline,
  type CrmLegalCase,
  type CrmLegalConfirmationInput,
  type CrmLegalDeadline,
  type CrmLegalDeadlineEvent,
  type CrmLegalRegister,
} from './model.js';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextField,
} from './shared.js';
import { DeadlineCalendar } from './legal-deadlines-calendar.js';
import {
  DeadlineRiskView,
  RiskFlags,
  RiskLevelBadge,
} from './legal-deadline-risk.js';
import {
  formatDueAt,
  dueAtToLocalParts,
  FULFILLMENT_TONES,
  hasSecondPersonConfirmation,
  LEGAL_CONFIRMATION_OUTCOMES,
  LEGAL_DEADLINE_TYPES,
  LEGAL_FULFILLMENT_STATUSES,
  LEGAL_VERIFICATION_STATUSES,
  localDueAt,
  myAtRiskDeadlines,
  riskCounts,
  VERIFICATION_TONES,
} from './legal-deadline-utils.js';

interface DeadlineForm {
  readonly title: string;
  readonly type: string;
  readonly dueDate: Date | undefined;
  readonly dueTime: string;
  readonly caseId: string;
  readonly source: string;
  readonly calculationBasis: string;
  readonly responsibleId: string;
  readonly verificationStatus: string;
  readonly fulfillmentStatus: string;
  readonly isCritical: boolean;
  readonly notes: string;
}

const EMPTY_FORM: DeadlineForm = {
  title: '',
  type: 'court_procedural',
  dueDate: undefined,
  dueTime: '09:00',
  caseId: '',
  source: '',
  calculationBasis: '',
  responsibleId: '',
  verificationStatus: 'unverified',
  fulfillmentStatus: 'open',
  isCritical: false,
  notes: '',
};

const ALL = '__all__';

const TYPE_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  court_procedural: 'info',
  statute_of_limitations: 'warning',
  contractual: 'neutral',
  document_filing: 'neutral',
  response_to_demand: 'warning',
  execution_obligation: 'warning',
  other: 'neutral',
};

function formFromRecord(record: CrmLegalDeadline): DeadlineForm {
  const { date, time } = dueAtToLocalParts(record.dueAt);
  return {
    title: record.title,
    type: record.type,
    dueDate: date,
    dueTime: time || '09:00',
    caseId: record.caseId,
    source: record.source ?? '',
    calculationBasis: record.calculationBasis ?? '',
    responsibleId: record.responsibleId,
    verificationStatus: record.verificationStatus,
    fulfillmentStatus: record.fulfillmentStatus,
    isCritical: Boolean(record.isCritical),
    notes: record.notes ?? '',
  };
}

/** The enabled people the viewer may read, for the responsible-person picker. */
function usePeople(allowed: boolean) {
  const api = useApiClient();
  const [people, setPeople] = useState<
    readonly { readonly id: string; readonly name: string }[]
  >([]);
  useEffect(() => {
    let active = true;
    if (!allowed) return;
    void new UsersClient(api).listScopeCandidates({ pageSize: 100 }).then(
      (page) => {
        if (active) setPeople(page.items.map(({ id, name }) => ({ id, name })));
      },
      () => {
        if (active) setPeople([]);
      },
    );
    return () => {
      active = false;
    };
  }, [api, allowed]);
  return people;
}

/** The deadline register and the cases it may be filed under. */
function useLegalRegister() {
  const api = useApiClient();
  const [register, setRegister] = useState<CrmLegalRegister>({
    deadlines: [],
    cases: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setRegister(await getCrmLegalRegister(api));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; reload toggles the loading flag.
    void reload();
  }, [reload]);
  return { ...register, loading, error, reload };
}

interface FilterSelectProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
  }[];
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  options,
}: FilterSelectProps): ReactElement {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as string)}>
      <SelectTrigger id={id} aria-label={label} className='w-full'>
        <SelectValue>
          {(selected: unknown) =>
            options.find((option) => option.value === selected)?.label ?? label
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface DeadlineFieldsProps {
  readonly prefix: string;
  readonly value: DeadlineForm;
  readonly onChange: (value: DeadlineForm) => void;
  readonly cases: readonly CrmLegalCase[];
  readonly people: readonly { readonly id: string; readonly name: string }[];
  readonly canChoosePeople: boolean;
  readonly onNewCase: () => void;
  readonly dueError?: string;
  readonly verificationError?: string;
}

function DeadlineFields({
  prefix,
  value,
  onChange,
  cases,
  people,
  canChoosePeople,
  onNewCase,
  dueError,
  verificationError,
}: DeadlineFieldsProps): ReactElement {
  const { t } = useTranslation();
  const set =
    <K extends keyof DeadlineForm>(key: K) =>
    (next: DeadlineForm[K]): void =>
      onChange({ ...value, [key]: next });
  const name = (field: string): string => `${prefix}-${field}`;
  return (
    <>
      <CrmTextField
        label={t('crm.legalDeadlines.titleField')}
        name={name('title')}
        required
        value={value.title}
        onChange={set('title')}
      />
      <CrmSelectField
        label={t('crm.legalDeadlines.type')}
        name={name('type')}
        required
        value={value.type}
        onChange={set('type')}
        options={LEGAL_DEADLINE_TYPES.map((type) => ({
          value: type,
          label: t(`crm.legalType.${type}`),
        }))}
      />
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='space-y-2'>
          <Label htmlFor={name('dueDate')}>
            {t('crm.legalDeadlines.dueDate')}
            <span aria-hidden='true' className='text-destructive'>
              *
            </span>
          </Label>
          <DatePicker
            id={name('dueDate')}
            value={value.dueDate}
            onChange={set('dueDate')}
            invalid={Boolean(dueError)}
          />
        </div>
        <CrmTextField
          label={t('crm.legalDeadlines.dueTime')}
          name={name('dueTime')}
          type='time'
          required
          value={value.dueTime}
          onChange={set('dueTime')}
        />
      </div>
      {dueError ? (
        <p role='alert' className='text-sm text-destructive'>
          {dueError}
        </p>
      ) : null}
      <div className='space-y-2'>
        <CrmSelectField
          label={t('crm.legalDeadlines.case')}
          name={name('case')}
          required
          value={value.caseId}
          onChange={set('caseId')}
          options={cases.map((legalCase) => ({
            value: legalCase.id,
            label: `${legalCase.caseNumber} · ${legalCase.title}`,
          }))}
        />
        <Button type='button' variant='outline' size='sm' onClick={onNewCase}>
          {t('crm.legalDeadlines.newCase')}
        </Button>
      </div>
      <CrmTextField
        label={t('crm.legalDeadlines.source')}
        name={name('source')}
        value={value.source}
        onChange={set('source')}
      />
      <div className='space-y-2'>
        <Label htmlFor={name('calculationBasis')}>
          {t('crm.legalDeadlines.calculationBasis')}
        </Label>
        <Textarea
          id={name('calculationBasis')}
          value={value.calculationBasis}
          onChange={(event) => set('calculationBasis')(event.target.value)}
        />
      </div>
      <CrmSelectField
        label={t('crm.legalDeadlines.responsible')}
        name={name('responsible')}
        required
        value={value.responsibleId}
        onChange={set('responsibleId')}
        options={people.map((person) => ({
          value: person.id,
          label: person.name,
        }))}
      />
      {canChoosePeople ? null : (
        <p className='text-sm text-muted-foreground'>
          {t('crm.legalDeadlines.peopleUnavailable')}
        </p>
      )}
      <div className='grid gap-4 sm:grid-cols-2'>
        <CrmSelectField
          label={t('crm.legalDeadlines.verificationStatus')}
          name={name('verification')}
          value={value.verificationStatus}
          onChange={set('verificationStatus')}
          options={LEGAL_VERIFICATION_STATUSES.map((status) => ({
            value: status,
            label: t(`crm.verificationStatus.${status}`),
          }))}
        />
        <CrmSelectField
          label={t('crm.legalDeadlines.fulfillmentStatus')}
          name={name('fulfillment')}
          value={value.fulfillmentStatus}
          onChange={set('fulfillmentStatus')}
          options={LEGAL_FULFILLMENT_STATUSES.map((status) => ({
            value: status,
            label: t(`crm.fulfillmentStatus.${status}`),
          }))}
        />
      </div>
      <div className='space-y-2'>
        <div className='flex items-center gap-2'>
          <Checkbox
            id={name('critical')}
            checked={value.isCritical}
            onCheckedChange={(checked) => set('isCritical')(checked === true)}
          />
          <Label htmlFor={name('critical')}>
            {t('crm.legalDeadlines.critical')}
          </Label>
        </div>
        <p className='text-sm text-muted-foreground'>
          {t('crm.legalDeadlines.criticalHint')}
        </p>
      </div>
      {value.isCritical && value.verificationStatus === 'verified' ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.legalDeadlines.verificationNeedsConfirmation')}
        </p>
      ) : null}
      {verificationError ? (
        <p role='alert' className='text-sm text-destructive'>
          {verificationError}
        </p>
      ) : null}
      <div className='space-y-2'>
        <Label htmlFor={name('notes')}>{t('crm.legalDeadlines.notes')}</Label>
        <Textarea
          id={name('notes')}
          value={value.notes}
          onChange={(event) => set('notes')(event.target.value)}
        />
      </div>
    </>
  );
}

export default function CrmLegalDeadlinesPage(): ReactElement {
  const { t } = useTranslation();
  const { locale } = useLocale();
  const api = useApiClient();
  const { session } = useAuthentication();
  const currentUserId = session?.user.id ? String(session.user.id) : '';
  const {
    deadlines,
    cases,
    loading: registerLoading,
    error: registerError,
    reload: reloadRegister,
  } = useLegalRegister();
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.legalDeadlines' },
    action: 'create',
  });
  const { can: canEdit } = useCan({
    resource: { type: 'composite', id: 'crm.legalDeadlines' },
    action: 'edit',
  });
  const { can: canDelete } = useCan({
    resource: { type: 'composite', id: 'crm.legalDeadlines' },
    action: 'delete',
  });
  const { can: canReadPeople } = useCan({
    resource: { type: 'user', id: '*' },
    action: 'read',
  });
  const people = usePeople(canReadPeople);
  const personNames = useMemo(
    () => new Map(people.map((person) => [person.id, person.name])),
    [people],
  );
  const caseNames = useMemo(
    () =>
      new Map(
        cases.map((legalCase) => [
          legalCase.id,
          `${legalCase.caseNumber} · ${legalCase.title}`,
        ]),
      ),
    [cases],
  );
  const personLabel = useCallback(
    (id: string): string =>
      personNames.get(id) ?? t('crm.legalDeadlines.unknownPerson'),
    [personNames, t],
  );
  const caseLabel = useCallback(
    (id: string): string => caseNames.get(id) ?? '—',
    [caseNames],
  );

  const [view, setView] = useState<'list' | 'calendar' | 'risk'>('list');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({
    caseId: ALL,
    responsibleId: ALL,
    type: ALL,
    status: ALL,
  });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CrmLegalDeadline | null>(null);
  const [form, setForm] = useState<DeadlineForm>(EMPTY_FORM);
  const [dueError, setDueError] = useState<string | undefined>();
  const [verificationError, setVerificationError] = useState<
    string | undefined
  >();
  const [actionError, setActionError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<CrmLegalDeadline | null>(null);
  const [deleting, setDeleting] = useState<CrmLegalDeadline | null>(null);
  const [confirming, setConfirming] = useState<CrmLegalDeadline | null>(null);
  const [confirmation, setConfirmation] = useState<CrmLegalConfirmationInput>({
    outcome: 'confirmed',
  });
  const [confirmationError, setConfirmationError] = useState<string | null>(
    null,
  );
  const [caseOpen, setCaseOpen] = useState(false);
  const [caseForm, setCaseForm] = useState({ caseNumber: '', title: '' });
  const [caseError, setCaseError] = useState<string | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [history, setHistory] = useState<
    readonly CrmLegalDeadlineEvent[] | null
  >(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const myAtRisk = useMemo(
    () => myAtRiskDeadlines(deadlines, currentUserId),
    [deadlines, currentUserId],
  );
  const myCounts = useMemo(() => riskCounts(myAtRisk), [myAtRisk]);

  const loadHistory = useCallback(
    async (id: string): Promise<void> => {
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        setHistory(await getCrmLegalDeadlineHistory(api, id));
      } catch (cause) {
        setHistory(null);
        setHistoryError(
          cause instanceof Error ? cause.message : 'Request failed',
        );
      } finally {
        setHistoryLoading(false);
      }
    },
    [api],
  );

  const openDetails = useCallback(
    (deadline: CrmLegalDeadline): void => {
      setViewing(deadline);
      setDetailError(null);
      setHistory(null);
      void loadHistory(deadline.id);
    },
    [loadHistory],
  );

  /**
   * Sets one deadline's fulfillment status through the register's update
   * route, then reads the register again so the risk indicators are recomputed
   * from the saved values - a completed deadline drops out of the at-risk view
   * and the reminders right away.
   */
  const viewingId = viewing?.id;
  const setStatus = useCallback(
    async (deadline: CrmLegalDeadline, status: string): Promise<void> => {
      setActionError(null);
      setStatusBusyId(deadline.id);
      try {
        await updateCrmLegalDeadline(api, deadline.id, {
          fulfillmentStatus: status,
        });
        setViewing((current) =>
          current?.id === deadline.id
            ? { ...current, fulfillmentStatus: status }
            : current,
        );
        await reloadRegister();
        if (viewingId === deadline.id) await loadHistory(deadline.id);
      } catch {
        const message = t('crm.legalDeadlines.statusFailed');
        setActionError(message);
        if (viewingId === deadline.id) setDetailError(message);
      } finally {
        setStatusBusyId(null);
      }
    },
    [api, reloadRegister, loadHistory, viewingId, t],
  );

  /**
   * Sets one deadline's verification status through the same update route.
   * A critical deadline the server has not seen a second-person confirmation
   * for is refused there; the dialog says so instead of silently failing.
   */
  const setVerification = useCallback(
    async (deadline: CrmLegalDeadline, status: string): Promise<void> => {
      setActionError(null);
      setDetailError(null);
      setStatusBusyId(deadline.id);
      try {
        await updateCrmLegalDeadline(api, deadline.id, {
          verificationStatus: status,
        });
        setViewing((current) =>
          current?.id === deadline.id
            ? { ...current, verificationStatus: status }
            : current,
        );
        await reloadRegister();
        if (viewingId === deadline.id) await loadHistory(deadline.id);
      } catch (error) {
        const message =
          error instanceof ApiClientError &&
          error.reason === 'LEGAL_SECOND_CONFIRMATION_REQUIRED'
            ? t('crm.legalDeadlines.secondConfirmationRequired')
            : t('crm.legalDeadlines.statusFailed');
        setActionError(message);
        if (viewingId === deadline.id) setDetailError(message);
      } finally {
        setStatusBusyId(null);
      }
    },
    [api, reloadRegister, loadHistory, viewingId, t],
  );

  const openCreate = (): void => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDueError(undefined);
    setVerificationError(undefined);
    setFormOpen(true);
  };
  const openEdit = (deadline: CrmLegalDeadline): void => {
    setEditing(deadline);
    setForm(formFromRecord(deadline));
    setDueError(undefined);
    setVerificationError(undefined);
    setFormOpen(true);
  };
  const openConfirmation = (deadline: CrmLegalDeadline): void => {
    setConfirming(deadline);
    setConfirmation({ outcome: 'confirmed' });
    setConfirmationError(null);
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return deadlines.filter((row) => {
      if (filters.caseId !== ALL && row.caseId !== filters.caseId) return false;
      if (
        filters.responsibleId !== ALL &&
        row.responsibleId !== filters.responsibleId
      )
        return false;
      if (filters.type !== ALL && row.type !== filters.type) return false;
      if (filters.status !== ALL && row.fulfillmentStatus !== filters.status)
        return false;
      if (!query) return true;
      return [
        row.title,
        row.source ?? '',
        row.calculationBasis ?? '',
        row.notes ?? '',
        caseLabel(row.caseId),
        personLabel(row.responsibleId),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [deadlines, filters, search, caseLabel, personLabel]);

  const activeFilterCount = Object.values(filters).filter(
    (value) => value !== ALL,
  ).length;
  const hasFilters = activeFilterCount > 0 || search.trim().length > 0;
  const clearFilters = (): void => {
    setFilters({ caseId: ALL, responsibleId: ALL, type: ALL, status: ALL });
    setSearch('');
  };

  const submit = async (): Promise<void> => {
    const dueAt = localDueAt(form.dueDate, form.dueTime);
    if (!dueAt) {
      setDueError(t('crm.legalDeadlines.invalidDate'));
      return;
    }
    setDueError(undefined);
    setActionError(null);
    setVerificationError(undefined);
    const confirmationStillValid =
      editing !== null &&
      hasSecondPersonConfirmation(editing) &&
      editing.isCritical === form.isCritical &&
      editing.responsibleId === form.responsibleId;
    if (
      form.isCritical &&
      form.verificationStatus === 'verified' &&
      !confirmationStillValid
    ) {
      setVerificationError(t('crm.legalDeadlines.secondConfirmationRequired'));
      return;
    }
    const values = {
      title: form.title,
      type: form.type,
      dueAt,
      caseId: form.caseId,
      source: form.source,
      calculationBasis: form.calculationBasis,
      responsibleId: form.responsibleId,
      verificationStatus: form.verificationStatus,
      fulfillmentStatus: form.fulfillmentStatus,
      isCritical: form.isCritical,
      notes: form.notes,
    };
    try {
      if (editing) {
        await updateCrmLegalDeadline(api, editing.id, {
          ...values,
          source: form.source || null,
          calculationBasis: form.calculationBasis || null,
          notes: form.notes || null,
        });
      } else {
        await createCrmRecord(api, 'crmLegalDeadlines', values);
      }
      setFormOpen(false);
      await reloadRegister();
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        error.reason === 'LEGAL_SECOND_CONFIRMATION_REQUIRED'
      ) {
        setVerificationError(
          t('crm.legalDeadlines.secondConfirmationRequired'),
        );
        return;
      }
      setActionError(t('crm.legalDeadlines.saveFailed'));
    }
  };

  const submitConfirmation = async (): Promise<void> => {
    if (!confirming) return;
    setConfirmationError(null);
    try {
      await confirmCrmLegalDeadline(api, confirming.id, {
        outcome: confirmation.outcome,
        ...(confirmation.note?.trim()
          ? { note: confirmation.note.trim() }
          : {}),
      });
      setConfirming(null);
      await reloadRegister();
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        error.reason === 'LEGAL_SECOND_CONFIRMATION_SELF_DENIED'
      ) {
        setConfirmationError(t('crm.legalDeadlines.confirmSelfDenied'));
        return;
      }
      if (
        error instanceof ApiClientError &&
        error.reason === 'LEGAL_DEADLINE_ALREADY_VERIFIED'
      ) {
        setConfirmationError(t('crm.legalDeadlines.confirmVerified'));
        return;
      }
      if (
        error instanceof ApiClientError &&
        error.reason === 'LEGAL_DEADLINE_NOT_CRITICAL'
      ) {
        setConfirmationError(t('crm.legalDeadlines.confirmNotCritical'));
        return;
      }
      setConfirmationError(t('crm.legalDeadlines.confirmFailed'));
    }
  };

  const confirmDelete = async (): Promise<void> => {
    if (!deleting) return;
    setActionError(null);
    try {
      await deleteCrmLegalDeadline(api, deleting.id);
      setDeleting(null);
      await reloadRegister();
    } catch {
      setActionError(t('crm.legalDeadlines.deleteFailed'));
    }
  };

  const submitCase = async (): Promise<void> => {
    setCaseError(null);
    try {
      const id = await createCrmLegalCase(api, caseForm);
      setCaseOpen(false);
      setCaseForm({ caseNumber: '', title: '' });
      await reloadRegister();
      setForm((current) => ({ ...current, caseId: id }));
    } catch {
      setCaseError(t('crm.legalDeadlines.caseCreateFailed'));
    }
  };

  const columns: ColumnDef<CrmLegalDeadline>[] = [
    {
      accessorKey: 'title',
      header: t('crm.legalDeadlines.titleField'),
      cell: ({ row }) => (
        <span className='flex items-center gap-2'>
          <span className='block max-w-64 truncate' title={row.original.title}>
            {row.original.title}
          </span>
          {row.original.isCritical ? (
            <StatusBadge tone='warning'>
              {t('crm.legalDeadlines.critical')}
            </StatusBadge>
          ) : null}
        </span>
      ),
    },
    {
      accessorKey: 'type',
      header: t('crm.legalDeadlines.type'),
      cell: ({ row }) => (
        <StatusBadge tone={TYPE_TONES[row.original.type] ?? 'neutral'}>
          {t(`crm.legalType.${row.original.type}`, {
            defaultValue: row.original.type,
          })}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'dueAt',
      header: t('crm.legalDeadlines.dueAt'),
      cell: ({ row }) => formatDueAt(row.original.dueAt, locale),
    },
    {
      accessorKey: 'caseId',
      header: t('crm.legalDeadlines.case'),
      cell: ({ row }) => (
        <span
          className='block max-w-48 truncate'
          title={caseLabel(row.original.caseId)}
        >
          {caseLabel(row.original.caseId)}
        </span>
      ),
    },
    {
      accessorKey: 'responsibleId',
      header: t('crm.legalDeadlines.responsible'),
      cell: ({ row }) => personLabel(row.original.responsibleId),
    },
    {
      id: 'risk',
      header: t('crm.legalDeadlines.risk'),
      cell: ({ row }) => (
        <span className='flex flex-wrap gap-1'>
          <RiskLevelBadge level={row.original.risk?.level ?? 'none'} />
          <RiskFlags risk={row.original.risk} />
        </span>
      ),
    },
    {
      accessorKey: 'verificationStatus',
      header: t('crm.legalDeadlines.verificationStatus'),
      cell: ({ row }) => (
        <StatusBadge
          tone={
            VERIFICATION_TONES[row.original.verificationStatus] ?? 'neutral'
          }
        >
          {t(`crm.verificationStatus.${row.original.verificationStatus}`, {
            defaultValue: row.original.verificationStatus,
          })}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'fulfillmentStatus',
      header: t('crm.legalDeadlines.fulfillmentStatus'),
      cell: ({ row }) => (
        <StatusBadge
          tone={FULFILLMENT_TONES[row.original.fulfillmentStatus] ?? 'neutral'}
        >
          {t(`crm.fulfillmentStatus.${row.original.fulfillmentStatus}`, {
            defaultValue: row.original.fulfillmentStatus,
          })}
        </StatusBadge>
      ),
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => {
        const deadline = row.original;
        return (
          <RowActions
            label={t('crm.actionsFor', { subject: deadline.title })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => openDetails(deadline),
              },
              canEdit && {
                key: 'edit',
                label: t('crm.edit'),
                onClick: () => openEdit(deadline),
              },
              canEdit &&
                deadline.isCritical &&
                deadline.verificationStatus !== 'verified' &&
                currentUserId !== '' &&
                deadline.responsibleId !== currentUserId && {
                  key: 'confirm',
                  label: t('crm.legalDeadlines.confirm'),
                  onClick: () => openConfirmation(deadline),
                },
              canEdit &&
                deadline.fulfillmentStatus !== 'in_progress' && {
                  key: 'in-progress',
                  label: t('crm.legalDeadlines.markInProgress'),
                  disabled: statusBusyId === deadline.id,
                  onClick: () => void setStatus(deadline, 'in_progress'),
                },
              canEdit &&
                deadline.fulfillmentStatus !== 'fulfilled' && {
                  key: 'fulfilled',
                  label: t('crm.legalDeadlines.markFulfilled'),
                  disabled: statusBusyId === deadline.id,
                  onClick: () => void setStatus(deadline, 'fulfilled'),
                },
              canEdit &&
                (deadline.fulfillmentStatus === 'fulfilled' ||
                  deadline.fulfillmentStatus === 'cancelled') && {
                  key: 'reopen',
                  label: t('crm.legalDeadlines.reopen'),
                  disabled: statusBusyId === deadline.id,
                  onClick: () => void setStatus(deadline, 'open'),
                },
              canDelete && {
                key: 'delete',
                label: t('crm.legalDeadlines.delete'),
                destructive: true,
                onClick: () => setDeleting(deadline),
              },
            ]}
          />
        );
      },
    },
  ];

  const filterControls = (
    <>
      <DataTableFilter label={t('crm.legalDeadlines.case')}>
        <FilterSelect
          id='filter-case'
          label={t('crm.legalDeadlines.case')}
          value={filters.caseId}
          onChange={(caseId) =>
            setFilters((current) => ({ ...current, caseId }))
          }
          options={[
            { value: ALL, label: t('crm.legalDeadlines.allCases') },
            ...cases.map((legalCase) => ({
              value: legalCase.id,
              label: `${legalCase.caseNumber} · ${legalCase.title}`,
            })),
          ]}
        />
      </DataTableFilter>
      <DataTableFilter label={t('crm.legalDeadlines.responsible')}>
        <FilterSelect
          id='filter-responsible'
          label={t('crm.legalDeadlines.responsible')}
          value={filters.responsibleId}
          onChange={(responsibleId) =>
            setFilters((current) => ({ ...current, responsibleId }))
          }
          options={[
            { value: ALL, label: t('crm.legalDeadlines.allResponsible') },
            ...[...new Set(deadlines.map((row) => row.responsibleId))].map(
              (id) => ({ value: id, label: personLabel(id) }),
            ),
          ]}
        />
      </DataTableFilter>
      <DataTableFilter label={t('crm.legalDeadlines.type')}>
        <FilterSelect
          id='filter-type'
          label={t('crm.legalDeadlines.type')}
          value={filters.type}
          onChange={(type) => setFilters((current) => ({ ...current, type }))}
          options={[
            { value: ALL, label: t('crm.legalDeadlines.allTypes') },
            ...LEGAL_DEADLINE_TYPES.map((type) => ({
              value: type,
              label: t(`crm.legalType.${type}`),
            })),
          ]}
        />
      </DataTableFilter>
      <DataTableFilter label={t('crm.legalDeadlines.fulfillmentStatus')}>
        <FilterSelect
          id='filter-status'
          label={t('crm.legalDeadlines.fulfillmentStatus')}
          value={filters.status}
          onChange={(status) =>
            setFilters((current) => ({ ...current, status }))
          }
          options={[
            { value: ALL, label: t('crm.legalDeadlines.allStatuses') },
            ...LEGAL_FULFILLMENT_STATUSES.map((status) => ({
              value: status,
              label: t(`crm.fulfillmentStatus.${status}`),
            })),
          ]}
        />
      </DataTableFilter>
    </>
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.legalDeadlines.title')}
        description={t('crm.legalDeadlines.description')}
        actions={
          canCreate ? (
            <Button onClick={openCreate}>
              <PlusIcon data-icon='inline-start' />
              {t('crm.legalDeadlines.new')}
            </Button>
          ) : null
        }
      />
      {registerError ? (
        <Alert variant='destructive'>
          <CircleAlertIcon />
          <AlertTitle>{t('crm.legalDeadlines.loadFailedTitle')}</AlertTitle>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            <span className='min-w-0 break-words'>{registerError}</span>
            <Button
              variant='outline'
              size='sm'
              onClick={() => void reloadRegister()}
            >
              {t('crm.legalDeadlines.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {actionError ? (
        <p role='alert' className='text-sm text-destructive'>
          {actionError}
        </p>
      ) : null}
      {!registerLoading && myCounts.total > 0 ? (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>
            {t('crm.legalDeadlines.myAlertsTitle', { count: myCounts.total })}
          </AlertTitle>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            <span>
              {t('crm.legalDeadlines.myAlertsDescription', {
                overdue: myCounts.overdue,
                approaching: myCounts.approaching,
                other: myCounts.other,
              })}
            </span>
            <Button
              variant='link'
              size='sm'
              className='h-auto p-0'
              onClick={() => setView('risk')}
            >
              {t('crm.legalDeadlines.openAtRisk')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <Tabs
        value={view}
        onValueChange={(next: string) => {
          if (next === 'list' || next === 'calendar' || next === 'risk')
            setView(next);
        }}
      >
        <TabsList>
          <TabsTrigger value='list'>
            {t('crm.legalDeadlines.viewList')}
          </TabsTrigger>
          <TabsTrigger value='calendar'>
            {t('crm.legalDeadlines.viewCalendar')}
          </TabsTrigger>
          <TabsTrigger value='risk'>
            {t('crm.legalDeadlines.viewRisk')}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {view === 'list' ? (
        <DataTable
          columns={columns}
          data={filtered}
          loading={registerLoading}
          listState={
            registerError
              ? deadlines.length > 0
                ? 'refresh-failed'
                : 'failed'
              : undefined
          }
          onRetry={() => void reloadRegister()}
          search={
            <DataTableSearch
              value={search}
              onSearch={setSearch}
              label={t('crm.legalDeadlines.search')}
            />
          }
          filters={filterControls}
          filterCount={activeFilterCount}
          filtered={hasFilters}
          onClearFilters={clearFilters}
          emptyMessage={
            hasFilters
              ? t('crm.legalDeadlines.noResults')
              : t('crm.legalDeadlines.empty')
          }
          renderCard={(row, card) => {
            const deadline = row.original;
            return (
              <div className='grid gap-2 rounded-lg border p-3'>
                <div className='flex items-start justify-between gap-2'>
                  <div className='min-w-0'>
                    <p className='truncate font-medium' title={deadline.title}>
                      {deadline.title}
                    </p>
                    <p className='text-sm text-muted-foreground'>
                      {formatDueAt(deadline.dueAt, locale)}
                    </p>
                  </div>
                  {card.actions}
                </div>
                <div className='flex flex-wrap gap-1.5'>
                  {deadline.isCritical ? (
                    <StatusBadge tone='warning'>
                      {t('crm.legalDeadlines.critical')}
                    </StatusBadge>
                  ) : null}
                  <StatusBadge tone={TYPE_TONES[deadline.type] ?? 'neutral'}>
                    {t(`crm.legalType.${deadline.type}`, {
                      defaultValue: deadline.type,
                    })}
                  </StatusBadge>
                  <StatusBadge
                    tone={
                      FULFILLMENT_TONES[deadline.fulfillmentStatus] ?? 'neutral'
                    }
                  >
                    {t(`crm.fulfillmentStatus.${deadline.fulfillmentStatus}`, {
                      defaultValue: deadline.fulfillmentStatus,
                    })}
                  </StatusBadge>
                  <RiskLevelBadge level={deadline.risk?.level ?? 'none'} />
                  <RiskFlags risk={deadline.risk} />
                </div>
                <p className='truncate text-sm text-muted-foreground'>
                  {caseLabel(deadline.caseId)} ·{' '}
                  {personLabel(deadline.responsibleId)}
                </p>
              </div>
            );
          }}
        />
      ) : view === 'calendar' ? (
        <>
          <div className='flex flex-wrap items-end gap-3'>{filterControls}</div>
          <DeadlineCalendar
            rows={filtered}
            caseLabel={caseLabel}
            responsibleName={personLabel}
            typeLabel={(type) => t(`crm.legalType.${type}`)}
            loading={registerLoading}
            error={registerError}
            onRetry={() => void reloadRegister()}
            filtered={hasFilters}
            onOpen={openDetails}
          />
        </>
      ) : (
        <>
          <div className='flex flex-wrap items-end gap-3'>{filterControls}</div>
          <DeadlineRiskView
            deadlines={filtered}
            caseLabel={caseLabel}
            responsibleName={personLabel}
            locale={locale}
            canEdit={canEdit}
            busyId={statusBusyId}
            loading={registerLoading}
            error={registerError}
            onRetry={() => void reloadRegister()}
            filtered={hasFilters}
            onOpen={openDetails}
            onSetStatus={(deadline, status) => void setStatus(deadline, status)}
          />
        </>
      )}
      <CrmFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={
          editing
            ? t('crm.legalDeadlines.editTitle')
            : t('crm.legalDeadlines.new')
        }
        submitLabel={editing ? t('crm.save') : t('crm.create')}
        onSubmit={submit}
      >
        <DeadlineFields
          prefix='deadline'
          value={form}
          onChange={setForm}
          cases={cases}
          people={people}
          canChoosePeople={canReadPeople}
          onNewCase={() => {
            setCaseError(null);
            setCaseOpen(true);
          }}
          dueError={dueError}
          verificationError={verificationError}
        />
      </CrmFormDialog>
      <CrmFormDialog
        open={caseOpen}
        onOpenChange={setCaseOpen}
        title={t('crm.legalDeadlines.newCase')}
        onSubmit={submitCase}
      >
        {caseError ? (
          <p role='alert' className='text-sm text-destructive'>
            {caseError}
          </p>
        ) : null}
        <CrmTextField
          label={t('crm.legalDeadlines.caseNumber')}
          name='case-number'
          required
          value={caseForm.caseNumber}
          onChange={(caseNumber) =>
            setCaseForm((current) => ({ ...current, caseNumber }))
          }
        />
        <CrmTextField
          label={t('crm.legalDeadlines.caseTitle')}
          name='case-title'
          required
          value={caseForm.title}
          onChange={(title) =>
            setCaseForm((current) => ({ ...current, title }))
          }
        />
      </CrmFormDialog>
      <CrmFormDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title={t('crm.legalDeadlines.confirmTitle')}
        submitLabel={t('crm.legalDeadlines.confirm')}
        onSubmit={submitConfirmation}
      >
        {confirmationError ? (
          <p role='alert' className='text-sm text-destructive'>
            {confirmationError}
          </p>
        ) : null}
        <p className='text-sm text-muted-foreground'>
          {t('crm.legalDeadlines.confirmDescription', {
            subject: confirming?.title ?? '',
            responsible: personLabel(confirming?.responsibleId ?? ''),
          })}
        </p>
        <CrmSelectField
          label={t('crm.legalDeadlines.confirmationOutcome')}
          name='confirmation-outcome'
          value={confirmation.outcome}
          onChange={(outcome) =>
            setConfirmation((current) => ({
              ...current,
              outcome: outcome === 'rejected' ? 'rejected' : 'confirmed',
            }))
          }
          options={LEGAL_CONFIRMATION_OUTCOMES.map((outcome) => ({
            value: outcome,
            label: t(`crm.confirmationOutcome.${outcome}`),
          }))}
        />
        <div className='space-y-2'>
          <Label htmlFor='confirmation-note'>
            {t('crm.legalDeadlines.confirmationNote')}
          </Label>
          <Textarea
            id='confirmation-note'
            value={confirmation.note ?? ''}
            onChange={(event) =>
              setConfirmation((current) => ({
                ...current,
                note: event.target.value,
              }))
            }
          />
        </div>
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
                  label: t('crm.legalDeadlines.type'),
                  value: t(`crm.legalType.${viewing.type}`, {
                    defaultValue: viewing.type,
                  }),
                },
                {
                  label: t('crm.legalDeadlines.dueAt'),
                  value: formatDueAt(viewing.dueAt, locale),
                },
                {
                  label: t('crm.legalDeadlines.risk'),
                  value: [
                    t(`crm.legalRiskLevel.${viewing.risk?.level ?? 'none'}`),
                    ...(viewing.risk?.flags ?? []).map((flag) =>
                      t(`crm.legalRisk.${flag}`),
                    ),
                  ].join(' · '),
                },
                {
                  label: t('crm.legalDeadlines.case'),
                  value: caseLabel(viewing.caseId),
                },
                {
                  label: t('crm.legalDeadlines.source'),
                  value: viewing.source ?? '',
                },
                {
                  label: t('crm.legalDeadlines.calculationBasis'),
                  value: viewing.calculationBasis ?? '',
                },
                {
                  label: t('crm.legalDeadlines.responsible'),
                  value: personLabel(viewing.responsibleId),
                },
                {
                  label: t('crm.legalDeadlines.critical'),
                  value: viewing.isCritical
                    ? t('crm.legalDeadlines.criticalYes')
                    : t('crm.legalDeadlines.criticalNo'),
                },
                {
                  label: t('crm.legalDeadlines.secondConfirmation'),
                  value:
                    viewing.confirmedById && viewing.confirmedAt
                      ? t('crm.legalDeadlines.confirmedByAt', {
                          person: personLabel(viewing.confirmedById),
                          date: formatDueAt(viewing.confirmedAt, locale),
                        })
                      : t('crm.legalDeadlines.notConfirmed'),
                },
                ...(viewing.confirmationOutcome
                  ? [
                      {
                        label: t('crm.legalDeadlines.confirmationOutcome'),
                        value: t(
                          `crm.confirmationOutcome.${viewing.confirmationOutcome}`,
                          { defaultValue: viewing.confirmationOutcome },
                        ),
                      },
                    ]
                  : []),
                ...(viewing.confirmationNote
                  ? [
                      {
                        label: t('crm.legalDeadlines.confirmationNote'),
                        value: viewing.confirmationNote,
                      },
                    ]
                  : []),
                {
                  label: t('crm.legalDeadlines.verificationStatus'),
                  value: t(
                    `crm.verificationStatus.${viewing.verificationStatus}`,
                    { defaultValue: viewing.verificationStatus },
                  ),
                },
                {
                  label: t('crm.legalDeadlines.fulfillmentStatus'),
                  value: t(
                    `crm.fulfillmentStatus.${viewing.fulfillmentStatus}`,
                    { defaultValue: viewing.fulfillmentStatus },
                  ),
                },
                {
                  label: t('crm.legalDeadlines.notes'),
                  value: viewing.notes ?? '',
                },
              ]
            : []
        }
      >
        {viewing ? (
          <div className='grid gap-4'>
            <div className='grid gap-2'>
              <p className='text-sm font-medium'>
                {t('crm.legalDeadlines.quickStatus')}
              </p>
              {canEdit ? (
                <div className='flex flex-wrap gap-2'>
                  {LEGAL_FULFILLMENT_STATUSES.map((status) => (
                    <Button
                      key={status}
                      type='button'
                      size='sm'
                      variant={
                        viewing.fulfillmentStatus === status
                          ? 'default'
                          : 'outline'
                      }
                      disabled={statusBusyId === viewing.id}
                      onClick={() => void setStatus(viewing, status)}
                    >
                      {t(`crm.fulfillmentStatus.${status}`)}
                    </Button>
                  ))}
                </div>
              ) : (
                <StatusBadge
                  tone={
                    FULFILLMENT_TONES[viewing.fulfillmentStatus] ?? 'neutral'
                  }
                >
                  {t(`crm.fulfillmentStatus.${viewing.fulfillmentStatus}`, {
                    defaultValue: viewing.fulfillmentStatus,
                  })}
                </StatusBadge>
              )}
            </div>
            <div className='grid gap-2'>
              <p className='text-sm font-medium'>
                {t('crm.legalDeadlines.quickVerification')}
              </p>
              {canEdit ? (
                <div className='flex flex-wrap gap-2'>
                  {LEGAL_VERIFICATION_STATUSES.map((status) => (
                    <Button
                      key={status}
                      type='button'
                      size='sm'
                      variant={
                        viewing.verificationStatus === status
                          ? 'default'
                          : 'outline'
                      }
                      disabled={statusBusyId === viewing.id}
                      onClick={() => void setVerification(viewing, status)}
                    >
                      {t(`crm.verificationStatus.${status}`)}
                    </Button>
                  ))}
                </div>
              ) : (
                <StatusBadge
                  tone={
                    VERIFICATION_TONES[viewing.verificationStatus] ?? 'neutral'
                  }
                >
                  {t(`crm.verificationStatus.${viewing.verificationStatus}`, {
                    defaultValue: viewing.verificationStatus,
                  })}
                </StatusBadge>
              )}
              {viewing.isCritical ? (
                <p className='text-xs text-muted-foreground'>
                  {t('crm.legalDeadlines.criticalHint')}
                </p>
              ) : null}
            </div>
            {detailError ? (
              <p role='alert' className='text-sm text-destructive'>
                {detailError}
              </p>
            ) : null}
            <div className='grid gap-2'>
              <p className='text-sm font-medium'>
                {t('crm.legalDeadlines.history')}
              </p>
              {historyLoading ? (
                <p className='text-sm text-muted-foreground'>
                  {t('crm.legalDeadlines.historyLoading')}
                </p>
              ) : historyError ? (
                <div className='flex flex-wrap items-center gap-2'>
                  <p role='alert' className='text-sm text-destructive'>
                    {historyError}
                  </p>
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    onClick={() => void loadHistory(viewing.id)}
                  >
                    {t('crm.legalDeadlines.retry')}
                  </Button>
                </div>
              ) : history && history.length > 0 ? (
                <ul className='grid gap-1.5'>
                  {history.map((event) => {
                    const statusLabel = (value: string | null): string => {
                      if (!value) return '—';
                      return event.field === 'verificationStatus'
                        ? t(`crm.verificationStatus.${value}`, {
                            defaultValue: value,
                          })
                        : t(`crm.fulfillmentStatus.${value}`, {
                            defaultValue: value,
                          });
                    };
                    return (
                      <li
                        key={event.id}
                        data-slot='deadline-history-item'
                        className='rounded-md border p-2 text-sm'
                      >
                        <span className='font-medium'>
                          {t(`crm.legalDeadlines.historyField.${event.field}`, {
                            defaultValue: event.field,
                          })}
                        </span>
                        {' · '}
                        {statusLabel(event.fromValue ?? null)} →{' '}
                        {statusLabel(event.toValue)}
                        <span className='block text-xs text-muted-foreground'>
                          {personLabel(event.changedById)} ·{' '}
                          {formatDueAt(event.changedAt, locale)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className='text-sm text-muted-foreground'>
                  {t('crm.legalDeadlines.historyEmpty')}
                </p>
              )}
            </div>
          </div>
        ) : null}
      </CrmDetailDialog>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('crm.legalDeadlines.deleteTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('crm.legalDeadlines.deleteDescription', {
                subject: deleting?.title ?? '',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('crm.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              onClick={() => void confirmDelete()}
            >
              {t('crm.legalDeadlines.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
