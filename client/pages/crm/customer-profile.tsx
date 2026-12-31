import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Outlet, useParams } from 'react-router';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '#components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Loading } from '#components/loading';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { StatusBadge } from '#components/status-badge';
import { useDataChange } from '#hooks/use-data-changes';
import { useListData } from '#hooks/use-list-data';
import { AttachmentDialog, NoteDialog } from './customer-forms.js';
import {
  AddContactDialog,
  CompanyRelationshipActions,
  ContactPersonsSection,
} from './company-relationships.js';
import {
  customerRecordPath,
  getCustomer360,
  type Customer360,
  type CustomerKind,
  type CustomerTimelineEntry,
} from './customer-model.js';
import type { CrmProjectList } from './model.js';
import { projectStatusTone } from './project-status.js';

type Tone = 'neutral' | 'info' | 'warning' | 'success';

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function formatDateTime(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dateTimeFormatter.format(date);
}

function formatMoney(
  cents: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (typeof cents !== 'number') return '';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'PLN',
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency ?? ''}`.trim();
  }
}

const TASK_TONES: Readonly<Record<string, Tone>> = {
  open: 'info',
  in_progress: 'warning',
  done: 'success',
  completed: 'success',
  cancelled: 'neutral',
};

const STAGE_TONES: Readonly<Record<string, Tone>> = {
  new: 'info',
  qualified: 'info',
  proposal: 'warning',
  negotiation: 'warning',
  won: 'success',
  lost: 'neutral',
};

const MATTER_TONES: Readonly<Record<string, Tone>> = {
  open: 'info',
  pending: 'warning',
  closed: 'success',
};

const TIMELINE_TONES: Readonly<Record<string, Tone>> = {
  'opportunity.state': 'info',
  'opportunity.stage': 'info',
  'lead.received': 'warning',
  'lead.converted': 'success',
  'lead.rejected': 'neutral',
  'task.state': 'info',
  'task.due': 'warning',
  'time.recorded': 'neutral',
  'note.note': 'neutral',
  'note.email': 'info',
  'note.meeting': 'warning',
  'note.decision': 'success',
  'note.arrangement': 'warning',
  'matter.opened': 'warning',
  'matter.closed': 'success',
  'attachment.added': 'neutral',
};

const TIMELINE_GROUPS = [
  'all',
  'opportunity',
  'lead',
  'task',
  'email',
  'meeting',
  'note',
  'decision',
  'arrangement',
  'matter',
  'attachment',
] as const;

type TimelineGroup = (typeof TIMELINE_GROUPS)[number];

function timelineGroup(entry: CustomerTimelineEntry): TimelineGroup {
  if (entry.kind.startsWith('opportunity')) return 'opportunity';
  if (entry.kind.startsWith('lead')) return 'lead';
  if (entry.kind.startsWith('task') || entry.kind === 'time.recorded')
    return 'task';
  if (entry.kind === 'note.email') return 'email';
  if (entry.kind === 'note.meeting') return 'meeting';
  if (entry.kind === 'note.decision') return 'decision';
  if (entry.kind === 'note.arrangement') return 'arrangement';
  if (entry.kind === 'note.note') return 'note';
  if (entry.kind.startsWith('matter')) return 'matter';
  if (entry.kind.startsWith('attachment')) return 'attachment';
  return 'note';
}

interface ProfileEntry {
  readonly id: string;
  readonly title: string;
  readonly to: string;
  readonly at?: string | null;
  readonly meta?: ReactNode;
}

/**
 * One relationship card. Each card owns its loading, error and empty state so
 * a failed read stays visible as a failure instead of turning into "nothing
 * recorded", and a slow read never makes the other cards wait.
 */
function ProfileSection({
  title,
  count,
  empty,
  children,
  className,
  state = 'ready',
  onRetry,
}: {
  readonly title: string;
  readonly count: number;
  readonly empty: string;
  readonly children?: ReactNode;
  readonly className?: string;
  readonly state?: SectionState;
  readonly onRetry?: () => void;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <Card className={className}>
      <CardHeader className='flex flex-row items-center justify-between gap-2 space-y-0'>
        <CardTitle className='flex min-w-0 items-center gap-2 text-base'>
          <span className='truncate'>{title}</span>
          {state === 'ready' ? (
            <StatusBadge tone='neutral'>{count}</StatusBadge>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {state === 'loading' ? (
          <p className='text-sm text-muted-foreground' role='status'>
            {t('crm.customers.sectionLoading')}
          </p>
        ) : state === 'error' ? (
          <div className='flex flex-col items-start gap-1'>
            <p className='text-sm text-destructive' role='alert'>
              {t('crm.customers.sectionLoadFailed')}
            </p>
            {onRetry ? (
              <Button
                type='button'
                size='sm'
                variant='outline'
                onClick={onRetry}
              >
                {t('crm.customers.retry')}
              </Button>
            ) : null}
          </div>
        ) : count === 0 ? (
          <p className='text-sm text-muted-foreground'>{empty}</p>
        ) : (
          <ul className='divide-y divide-border'>{children}</ul>
        )}
      </CardContent>
    </Card>
  );
}

type SectionState = 'loading' | 'error' | 'ready';

function EntryList({
  entries,
}: {
  readonly entries: readonly ProfileEntry[];
}): ReactElement {
  return (
    <>
      {entries.map((entry) => (
        <li key={entry.id} className='py-2 first:pt-0 last:pb-0'>
          <RecordLink to={entry.to} className='block truncate'>
            {entry.title}
          </RecordLink>
          {entry.meta || entry.at ? (
            <div className='mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground'>
              {entry.meta}
              {entry.at ? (
                <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </>
  );
}

/** A label and its value: side by side on wide screens, stacked on a phone. */
function IdentityField({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className='grid gap-0.5 sm:grid-cols-[7rem_1fr] sm:gap-2'>
      <dt className='text-sm text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 text-sm break-words'>{children}</dd>
    </div>
  );
}

function timelineCopy(
  entry: CustomerTimelineEntry,
  t: (key: string, options?: Record<string, unknown>) => string,
): { title: string; description?: string } {
  const detail = entry.detail;
  const stage = (value: unknown): string =>
    typeof value === 'string' ? t(`crm.stage.${value}`) : '—';
  const status = (value: unknown): string =>
    typeof value === 'string' ? t(`crm.status.${value}`) : '—';
  switch (entry.kind) {
    case 'opportunity.state': {
      const money = formatMoney(
        typeof detail.amountCents === 'number' ? detail.amountCents : null,
        typeof detail.currency === 'string' ? detail.currency : null,
      );
      return {
        title: t('crm.customers.timelineEvent.opportunityState', {
          stage: stage(detail.stage),
        }),
        ...(money
          ? {
              description: t('crm.customers.timelineEvent.amount', {
                amount: money,
              }),
            }
          : {}),
      };
    }
    case 'opportunity.stage':
      return {
        title: t('crm.customers.timelineEvent.opportunityStage', {
          from: stage(detail.from),
          to: stage(detail.to),
        }),
      };
    case 'lead.received':
      return {
        title: t('crm.customers.timelineEvent.leadReceived'),
        ...(typeof detail.sender === 'string'
          ? {
              description: t('crm.customers.timelineEvent.from', {
                address: detail.sender,
              }),
            }
          : {}),
      };
    case 'lead.converted':
      return { title: t('crm.customers.timelineEvent.leadConverted') };
    case 'lead.rejected':
      return { title: t('crm.customers.timelineEvent.leadRejected') };
    case 'task.state':
      return {
        title: t('crm.customers.timelineEvent.taskState', {
          status: status(detail.status),
        }),
      };
    case 'task.due':
      return { title: t('crm.customers.timelineEvent.taskDue') };
    case 'time.recorded': {
      const seconds =
        typeof detail.durationSeconds === 'number' ? detail.durationSeconds : 0;
      return {
        title: t('crm.customers.timelineEvent.timeRecorded', {
          duration: formatDuration(seconds),
        }),
      };
    }
    case 'note.email':
      return {
        title:
          typeof detail.title === 'string' ? detail.title : entry.record.label,
        ...(typeof detail.address === 'string'
          ? {
              description: t(
                detail.direction === 'outbound'
                  ? 'crm.customers.timelineEvent.emailTo'
                  : 'crm.customers.timelineEvent.emailFrom',
                { address: detail.address },
              ),
            }
          : {}),
      };
    case 'note.meeting':
      return {
        title:
          typeof detail.title === 'string' ? detail.title : entry.record.label,
        description: t('crm.customers.timelineEvent.meetingHeld'),
      };
    case 'note.decision':
      return {
        title:
          typeof detail.title === 'string' ? detail.title : entry.record.label,
        description: t('crm.customers.timelineEvent.decisionMade'),
      };
    case 'note.arrangement':
      return {
        title:
          typeof detail.title === 'string' ? detail.title : entry.record.label,
        description: t('crm.customers.timelineEvent.arrangementAgreed'),
      };
    case 'note.note':
      return {
        title:
          typeof detail.title === 'string' ? detail.title : entry.record.label,
        description: t('crm.customers.timelineEvent.noteAdded'),
      };
    case 'matter.opened':
      return {
        title: t('crm.customers.timelineEvent.matterOpened', {
          status: t(
            `crm.customers.matterStatus.${String(detail.status ?? 'open')}`,
          ),
        }),
      };
    case 'matter.closed':
      return { title: t('crm.customers.timelineEvent.matterClosed') };
    case 'attachment.added':
      return {
        title: t('crm.customers.timelineEvent.attachmentAdded', {
          filename: String(detail.filename ?? entry.record.label),
        }),
      };
    default:
      return { title: entry.record.label };
  }
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

function TimelineEntry({
  entry,
  kind,
  customerId,
}: {
  readonly entry: CustomerTimelineEntry;
  readonly kind: CustomerKind;
  readonly customerId: string;
}): ReactElement {
  const { t } = useTranslation();
  const copy = timelineCopy(entry, t);
  const to = customerRecordPath(
    kind,
    customerId,
    entry.record.type,
    entry.record.id,
    entry.detail,
  );
  return (
    <li className='relative pb-4 pl-4 last:pb-0'>
      <span
        aria-hidden='true'
        className='absolute top-1.5 left-0 size-2 -translate-x-1/2 rounded-full bg-primary'
      />
      <div className='flex flex-wrap items-center gap-2'>
        <RecordLink to={to}>{copy.title}</RecordLink>
        <StatusBadge tone={TIMELINE_TONES[entry.kind] ?? 'neutral'}>
          {t(`crm.customers.timelineTypes.${timelineGroup(entry)}`)}
        </StatusBadge>
        <time className='text-xs text-muted-foreground' dateTime={entry.at}>
          {formatDateTime(entry.at)}
        </time>
      </div>
      {copy.description ? (
        <p className='mt-1 text-sm text-muted-foreground'>{copy.description}</p>
      ) : null}
      <p className='mt-1 text-xs text-muted-foreground'>
        {t('crm.customers.source')}: {entry.record.label}
      </p>
    </li>
  );
}

export default function CrmCustomer360Page(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const params = useParams();
  const customerType: CustomerKind =
    params.customerType === 'contact' ? 'contact' : 'company';
  const customerId = params.customerId ?? '';
  const customerKey = `${customerType}:${customerId}`;
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.customers' },
    action: 'create',
  });
  const { can: canViewProjects } = useCan({
    resource: { type: 'composite', id: 'crm.projects' },
    action: 'view',
  });
  const [data, setData] = useState<Customer360 | null>(null);
  const [loadedCustomerKey, setLoadedCustomerKey] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | undefined>();
  const [noteOpen, setNoteOpen] = useState(false);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState<TimelineGroup>('all');

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const next = await getCustomer360(
          api,
          customerType,
          customerId,
          signal,
        );
        if (signal?.aborted) return;
        setData(next);
        setLoadedCustomerKey(`${customerType}:${customerId}`);
        setError(null);
        setStatus(undefined);
      } catch (cause) {
        if (signal?.aborted) return;
        setError(cause instanceof Error ? cause.message : 'Request failed');
        setStatus(cause instanceof ApiClientError ? cause.status : undefined);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api, customerId, customerType],
  );

  useEffect(() => {
    const controller = new AbortController();
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; reload toggles the loading flag.
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const reload = useCallback(async () => {
    await load();
  }, [load]);

  // Keep the last successful response during a retry of the same customer, but
  // never render it under a different route's customer identity.
  const currentData = loadedCustomerKey === customerKey ? data : null;

  // A note, matter or attachment written or deleted in the record drawer
  // changes what this profile shows; read it again without a page reload.
  useDataChange(['crmNotes', 'crmMatters', 'crmAttachments'], () => {
    void load();
  });

  const timeline = useMemo(() => {
    const entries = currentData?.timeline ?? [];
    return timelineFilter === 'all'
      ? entries
      : entries.filter((entry) => timelineGroup(entry) === timelineFilter);
  }, [currentData, timelineFilter]);

  const emails = useMemo(() => {
    if (!currentData) return [];
    const noteEmails = currentData.notes
      .filter((note) => note.kind === 'email')
      .map((note) => ({
        id: `note-${note.id}`,
        title: note.title ?? note.id,
        to: customerRecordPath(customerType, customerId, 'note', note.id),
        at: note.occurredAt,
        meta: note.address ? <span>{note.address}</span> : undefined,
      }));
    const mailLeads = currentData.leads
      .filter((lead) => lead.sourceMailMessageId)
      .map((lead) => ({
        id: `lead-${lead.id}`,
        title: lead.title ?? lead.id,
        to: customerRecordPath(customerType, customerId, 'lead', lead.id),
        at: lead.sourceMailReceivedAt,
        meta: lead.sourceMailSender ? (
          <span>{lead.sourceMailSender}</span>
        ) : undefined,
      }));
    return [...noteEmails, ...mailLeads].sort((left, right) =>
      (right.at ?? '').localeCompare(left.at ?? ''),
    );
  }, [customerId, customerType, currentData]);

  const meetings = useMemo(
    () =>
      (currentData?.notes ?? [])
        .filter((note) => note.kind === 'meeting')
        .map((note) => ({
          id: note.id,
          title: note.title ?? note.id,
          to: customerRecordPath(customerType, customerId, 'note', note.id),
          at: note.occurredAt,
        })),
    [customerId, customerType, currentData],
  );

  const decisions = useMemo(
    () =>
      (currentData?.notes ?? []).filter(
        (note) => note.kind === 'decision' || note.kind === 'arrangement',
      ),
    [currentData],
  );

  const plainNotes = useMemo(
    () => (currentData?.notes ?? []).filter((note) => note.kind === 'note'),
    [currentData],
  );

  const taskEntries = useMemo<ProfileEntry[]>(
    () =>
      (currentData?.tasks ?? []).map((task) => ({
        id: task.id,
        title: task.subject ?? task.id,
        to: customerRecordPath(customerType, customerId, 'task', task.id),
        at: task.dueAt ?? task.statusChangedAt,
        meta: task.status ? (
          <StatusBadge tone={TASK_TONES[task.status] ?? 'neutral'}>
            {t(`crm.status.${task.status}`)}
          </StatusBadge>
        ) : undefined,
      })),
    [customerId, customerType, currentData, t],
  );

  // Delivery projects are not part of the 360 payload, so this card reads the
  // existing project list on its own and keeps its own loading and error state.
  const projectsRequest = useListData<{ data: CrmProjectList }>(
    '/crmProjects/list',
    { scopes: ['crmProjects'], active: canViewProjects },
  );

  const customer = currentData?.customer;
  const company = customer?.company ?? null;
  const contact = customer?.contact ?? null;
  const companyHref = company
    ? `/crm/customers/company/${encodeURIComponent(company.id)}`
    : '';
  const contactHref = contact
    ? `/crm/customers/contact/${encodeURIComponent(contact.id)}`
    : '';
  // One profile request feeds most cards; a card reports the request's state
  // instead of pretending an unread area is empty. A retry of this same route
  // keeps its last successful data visible, with the banner carrying failures.
  const profileState: SectionState = currentData
    ? 'ready'
    : loading
      ? 'loading'
      : error
        ? 'error'
        : 'loading';
  const reloadFailed = Boolean(error && currentData);
  const profileErrorMessage = t(
    status === 404
      ? 'crm.customers.notFound'
      : status === 403
        ? 'crm.customers.denied'
        : status === 401
          ? 'crm.customers.expired'
          : 'crm.customers.loadFailed',
  );
  const customerProjects = useMemo(() => {
    const rows = projectsRequest.data?.data.projects ?? [];
    if (company) {
      const companyContactIds = new Set(
        (customer?.contacts ?? []).map((person) => person.id),
      );
      return rows.filter(
        (row) =>
          row.companyId === company.id ||
          (row.contactId !== null &&
            row.contactId !== undefined &&
            companyContactIds.has(row.contactId)),
      );
    }
    if (contact) return rows.filter((row) => row.contactId === contact.id);
    return [];
  }, [company, contact, customer?.contacts, projectsRequest.data]);
  const projectsState: SectionState =
    profileState !== 'ready'
      ? profileState
      : projectsRequest.error
        ? 'error'
        : projectsRequest.loading && !projectsRequest.data
          ? 'loading'
          : 'ready';
  const opportunities = currentData?.opportunities ?? [];
  const leads = currentData?.leads ?? [];
  const attachments = currentData?.attachments ?? [];
  const matters = currentData?.matters ?? [];
  const allTimeline = currentData?.timeline ?? [];

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('crm.customers.title')}
        title={
          customer
            ? customer.label || t('crm.customers.untitled')
            : profileState === 'loading'
              ? t('crm.customers.loading')
              : t('crm.customers.untitled')
        }
        description={
          customer
            ? t(
                customer.kind === 'company'
                  ? 'crm.customers.companyDescription'
                  : 'crm.customers.contactDescription',
              )
            : undefined
        }
        actions={
          canCreate && currentData ? (
            <>
              <Button onClick={() => setNoteOpen(true)}>
                {t('crm.customers.addNote')}
              </Button>
              <Button variant='outline' onClick={() => setAttachmentOpen(true)}>
                {t('crm.customers.addAttachment')}
              </Button>
            </>
          ) : undefined
        }
      />

      {reloadFailed ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-col items-start gap-2'>
            <p>{profileErrorMessage}</p>
            <Button variant='outline' onClick={() => void reload()}>
              {t('crm.customers.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className='grid gap-4 lg:grid-cols-3'>
        <Card className='lg:col-span-1'>
          <CardHeader>
            <CardTitle className='text-base'>
              {t('crm.customers.identity')}
            </CardTitle>
          </CardHeader>
          <CardContent className='space-y-4'>
            {profileState === 'loading' ? (
              <Loading
                label={t('crm.customers.loading')}
                className='min-h-16'
              />
            ) : profileState === 'error' ? (
              <div className='flex flex-col items-start gap-2'>
                <p className='text-sm text-destructive' role='alert'>
                  {profileErrorMessage}
                </p>
                <Button variant='outline' onClick={() => void reload()}>
                  {t('crm.customers.retry')}
                </Button>
              </div>
            ) : (
              <>
                {company ? (
                  <dl className='grid gap-2'>
                    <IdentityField label={t('crm.companies.name')}>
                      <RecordLink to={companyHref}>
                        {company.name || '—'}
                      </RecordLink>
                    </IdentityField>
                    {(
                      [
                        ['crm.companies.industry', company.industry],
                        ['crm.companies.phone', company.phone],
                        ['crm.companies.website', company.website],
                        ['crm.companies.address', company.address],
                        ['crm.companies.nip', company.nip],
                        ['crm.companies.regon', company.regon],
                        ['crm.companies.krs', company.krs],
                        ['crm.companies.vatStatus', company.vatStatus],
                        [
                          'crm.companies.workingAddress',
                          company.workingAddress,
                        ],
                      ] as Array<[string, string | null | undefined]>
                    ).map(([key, value]) => (
                      <IdentityField key={key} label={t(key)}>
                        {value || '—'}
                      </IdentityField>
                    ))}
                  </dl>
                ) : null}
                {contact ? (
                  <dl className='grid gap-2'>
                    <IdentityField label={t('crm.contacts.name')}>
                      <RecordLink to={contactHref}>
                        {[contact.firstName, contact.lastName]
                          .filter(Boolean)
                          .join(' ') || '—'}
                      </RecordLink>
                    </IdentityField>
                    {(
                      [
                        ['crm.contacts.jobTitle', contact.title],
                        ['crm.contacts.email', contact.email],
                        ['crm.contacts.phone', contact.phone],
                      ] as Array<[string, string | null | undefined]>
                    ).map(([key, value]) => (
                      <IdentityField key={key} label={t(key)}>
                        {value || '—'}
                      </IdentityField>
                    ))}
                  </dl>
                ) : null}
              </>
            )}
            {customerType === 'company' ? (
              <ContactPersonsSection
                companyId={company?.id ?? customerId}
                contacts={customer?.contacts ?? []}
                loading={profileState === 'loading'}
                error={profileState === 'error' ? 'failed' : null}
                onAddContact={() => setContactOpen(true)}
                onRetry={() => void reload()}
              />
            ) : null}
            {company ? (
              <CompanyRelationshipActions
                companyId={company.id}
                companyName={company.name ?? ''}
              />
            ) : null}
          </CardContent>
        </Card>

        <Card className='lg:col-span-2'>
          <CardHeader className='flex flex-row flex-wrap items-center justify-between gap-2 space-y-0'>
            <CardTitle className='text-base'>
              {t('crm.customers.timeline')}
            </CardTitle>
            <Select
              value={timelineFilter}
              onValueChange={(value) =>
                setTimelineFilter(
                  TIMELINE_GROUPS.includes(value as TimelineGroup)
                    ? (value as TimelineGroup)
                    : 'all',
                )
              }
            >
              <SelectTrigger
                className='w-full sm:w-44'
                disabled={profileState !== 'ready'}
                aria-label={t('crm.customers.timelineFilter')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMELINE_GROUPS.map((group) => (
                  <SelectItem key={group} value={group}>
                    {t(`crm.customers.timelineTypes.${group}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardHeader>
          <CardContent>
            {profileState === 'loading' ? (
              <p className='text-sm text-muted-foreground' role='status'>
                {t('crm.customers.sectionLoading')}
              </p>
            ) : profileState === 'error' ? (
              <p className='text-sm text-destructive' role='alert'>
                {t('crm.customers.sectionLoadFailed')}
              </p>
            ) : timeline.length === 0 ? (
              <p className='text-sm text-muted-foreground'>
                {t('crm.customers.timelineEmpty')}
              </p>
            ) : (
              <ol className='relative ml-1 border-l border-border'>
                {timeline.map((entry) => (
                  <TimelineEntry
                    key={entry.id}
                    entry={entry}
                    kind={customerType}
                    customerId={customerId}
                  />
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <ProfileSection
          title={t('crm.customers.opportunities')}
          count={opportunities.length}
          empty={t('crm.customers.noOpportunities')}
          state={profileState}
        >
          <EntryList
            entries={opportunities.map((opportunity) => ({
              id: opportunity.id,
              title: opportunity.title ?? opportunity.id,
              to: customerRecordPath(
                customerType,
                customerId,
                'opportunity',
                opportunity.id,
              ),
              at: opportunity.statusChangedAt,
              meta: (
                <>
                  <StatusBadge
                    tone={STAGE_TONES[opportunity.stage ?? ''] ?? 'neutral'}
                  >
                    {t(`crm.stage.${opportunity.stage ?? 'new'}`)}
                  </StatusBadge>
                  {formatMoney(
                    opportunity.amountCents,
                    opportunity.currency,
                  ) ? (
                    <span>
                      {formatMoney(
                        opportunity.amountCents,
                        opportunity.currency,
                      )}
                    </span>
                  ) : null}
                </>
              ),
            }))}
          />
        </ProfileSection>

        {canViewProjects ? (
          <ProfileSection
            title={t('crm.customers.projects')}
            count={customerProjects.length}
            empty={t('crm.customers.noProjects')}
            state={projectsState}
            onRetry={
              projectsRequest.error
                ? () => projectsRequest.reload()
                : error
                  ? () => void reload()
                  : undefined
            }
          >
            <EntryList
              entries={customerProjects.map((project) => ({
                id: project.id,
                title: project.title,
                to: `/crm/projects/${encodeURIComponent(project.id)}`,
                at: project.createdAt,
                meta: (
                  <StatusBadge tone={projectStatusTone(project.status)}>
                    {t(`crm.projects.statuses.${project.status}`)}
                  </StatusBadge>
                ),
              }))}
            />
          </ProfileSection>
        ) : null}

        <ProfileSection
          title={t('crm.customers.leads')}
          count={leads.length}
          empty={t('crm.customers.noLeads')}
          state={profileState}
        >
          <EntryList
            entries={leads.map((lead) => ({
              id: lead.id,
              title: lead.title ?? lead.id,
              to: customerRecordPath(customerType, customerId, 'lead', lead.id),
              at:
                lead.convertedAt ??
                lead.rejectedAt ??
                lead.sourceMailReceivedAt,
              meta: (
                <StatusBadge
                  tone={
                    lead.convertedOpportunityId
                      ? 'success'
                      : lead.rejectedAt
                        ? 'neutral'
                        : 'info'
                  }
                >
                  {t(
                    lead.convertedOpportunityId
                      ? 'crm.leads.converted'
                      : lead.rejectedAt
                        ? 'crm.leads.rejectedState'
                        : 'crm.leads.status',
                  )}
                </StatusBadge>
              ),
            }))}
          />
        </ProfileSection>

        <ProfileSection
          title={t('crm.customers.tasksAndMeetings')}
          count={taskEntries.length + meetings.length}
          empty={t('crm.customers.noTasks')}
          state={profileState}
        >
          <EntryList entries={[...taskEntries, ...meetings]} />
        </ProfileSection>

        <ProfileSection
          title={t('crm.customers.emails')}
          count={emails.length}
          empty={t('crm.customers.noEmails')}
          state={profileState}
        >
          <EntryList entries={emails} />
        </ProfileSection>

        <ProfileSection
          title={t('crm.customers.attachments')}
          count={attachments.length}
          empty={t('crm.customers.noAttachments')}
          state={profileState}
        >
          <EntryList
            entries={attachments.map((attachment) => ({
              id: attachment.id,
              title: attachment.filename,
              to: customerRecordPath(
                customerType,
                customerId,
                'attachment',
                attachment.id,
              ),
              at: attachment.createdAt,
              meta: <span>{attachment.mimeType}</span>,
            }))}
          />
        </ProfileSection>

        <ProfileSection
          title={t('crm.customers.notesAndDecisions')}
          count={plainNotes.length + decisions.length}
          empty={t('crm.customers.noNotes')}
          state={profileState}
        >
          <EntryList
            entries={[...plainNotes, ...decisions]
              .sort((left, right) =>
                (right.occurredAt ?? '').localeCompare(left.occurredAt ?? ''),
              )
              .map((note) => ({
                id: note.id,
                title: note.title ?? note.id,
                to: customerRecordPath(
                  customerType,
                  customerId,
                  'note',
                  note.id,
                ),
                at: note.occurredAt,
                meta: (
                  <StatusBadge tone='neutral'>
                    {t(`crm.customers.kinds.${note.kind ?? 'note'}`)}
                  </StatusBadge>
                ),
              }))}
          />
        </ProfileSection>

        <ProfileSection
          title={t('crm.customers.matters')}
          count={matters.length}
          empty={t('crm.customers.noMatters')}
          state={profileState}
        >
          <EntryList
            entries={matters.map((matter) => ({
              id: matter.id,
              title: matter.title ?? matter.id,
              to: customerRecordPath(
                customerType,
                customerId,
                'matter',
                matter.id,
              ),
              at: matter.openedAt,
              meta: (
                <>
                  {matter.matterNumber ? (
                    <span>{matter.matterNumber}</span>
                  ) : null}
                  <StatusBadge
                    tone={MATTER_TONES[matter.status ?? 'open'] ?? 'neutral'}
                  >
                    {t(`crm.customers.matterStatus.${matter.status ?? 'open'}`)}
                  </StatusBadge>
                </>
              ),
            }))}
          />
        </ProfileSection>

        <ProfileSection
          title={t('crm.customers.recent')}
          count={Math.min(allTimeline.length, 6)}
          empty={t('crm.customers.timelineEmpty')}
          state={profileState}
        >
          <ol className='relative ml-1 border-l border-border'>
            {allTimeline.slice(0, 6).map((entry) => (
              <TimelineEntry
                key={entry.id}
                entry={entry}
                kind={customerType}
                customerId={customerId}
              />
            ))}
          </ol>
        </ProfileSection>
      </div>

      {customer ? (
        <NoteDialog
          open={noteOpen}
          onOpenChange={setNoteOpen}
          customer={customer}
          matters={matters}
          onSaved={reload}
        />
      ) : null}
      <AttachmentDialog
        open={attachmentOpen}
        onOpenChange={setAttachmentOpen}
        customerKind={customerType}
        customerId={customerId}
        onUploaded={reload}
      />
      {customerType === 'company' ? (
        <AddContactDialog
          companyId={company?.id ?? customerId}
          open={contactOpen}
          onOpenChange={setContactOpen}
          onCreated={reload}
        />
      ) : null}
      <Outlet />
    </PageContainer>
  );
}
