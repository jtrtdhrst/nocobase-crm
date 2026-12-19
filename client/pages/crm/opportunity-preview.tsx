import {
  ApiClientError,
  useApiClient,
  useSubmission,
  useToaster,
} from '@nocobase/app-client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { UsersClient } from '@nocobase/app-plugin-users/client/user-client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useOutletContext, useParams } from 'react-router';
import { Loading } from '#components/loading';
import { PendingButton } from '#components/pending-button';
import { RouteDrawer } from '#components/route-drawer';
import { StatusBadge } from '#components/status-badge';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '#components/ui/field';
import { Input } from '#components/ui/input';
import { Textarea } from '#components/ui/textarea';
import { FeedbackForm } from '#components/feedback-form';
import { DatePicker } from '#components/date-picker';
import { announceDataChange } from '#hooks/use-data-changes';
import { useListData } from '#hooks/use-list-data';
import {
  createProjectFromOpportunity,
  fireOpportunity,
  getOpportunityProject,
  dateToDateOnly,
  parseDateOnly,
  type CrmCompany,
  type CrmContact,
  type CrmOpportunity,
  type CrmProject,
  type CrmTask,
} from './model.js';
import { formatDateOnly, formatMoney } from './opportunity-board-utils.js';
import { opportunityStageVisual } from './opportunity-stage.js';

interface OpportunityTransitionEntry {
  readonly id: string;
  readonly from: string | null;
  readonly to: string;
  readonly actorId: string;
  readonly at: string;
}

interface OpportunityRecordView {
  readonly record: CrmOpportunity;
  readonly state: string;
  readonly version: number | null;
  readonly available: readonly {
    readonly name: string;
    readonly allowed: boolean;
    readonly to: readonly string[];
  }[];
  readonly history: {
    readonly transitions: readonly OpportunityTransitionEntry[];
  };
}

interface OpportunityPreviewContext {
  readonly onOpportunityChanged: () => Promise<void>;
}

interface OpportunityHistoryEntry {
  readonly id: string;
  readonly at: string | null;
  readonly actorId: string | null;
  readonly label: string;
  readonly description?: string | null;
  readonly status?: string;
  readonly dueAt?: string | null;
}

interface ActivityFormValues {
  subject: string;
  description: string;
  dueAtDate: string;
  dueAtTime: string;
}

interface DetailFormValues {
  title: string;
  amount: string;
  currency: string;
  expectedCloseDate: string;
}

const EMPTY_ACTIVITY: ActivityFormValues = {
  subject: '',
  description: '',
  dueAtDate: '',
  dueAtTime: '',
};
const TASK_STATUS_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  open: 'info',
  in_progress: 'warning',
  done: 'success',
  completed: 'success',
  cancelled: 'neutral',
};

function responseRows<T>(body: unknown): T[] {
  const data = (body as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data as T[]) : [];
}

function responseRecord<T>(body: unknown): T | null {
  let data: unknown = body;
  if (data && typeof data === 'object' && 'data' in data) {
    data = (data as { data?: unknown }).data;
  }
  if (data && typeof data === 'object' && 'record' in data) {
    data = (data as { record?: unknown }).record;
  }
  if (data && typeof data === 'object' && 'data' in data) {
    data = (data as { data?: unknown }).data;
  }
  return data && typeof data === 'object' && !Array.isArray(data)
    ? (data as T)
    : null;
}

interface ScopedCrmRecordState<T> {
  readonly id: string;
  readonly record: T | null;
  readonly error?: unknown;
}

function useScopedCrmRecord<T>(
  repository: 'crmCompanies' | 'crmContacts',
  id: string | null | undefined,
) {
  const api = useApiClient();
  const [result, setResult] = useState<ScopedCrmRecordState<T> | null>(null);

  useEffect(() => {
    if (!id) return;

    const controller = new AbortController();
    void api
      .request<unknown>({
        path: `/${repository}/findOne`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filter: { id } }),
        signal: controller.signal,
      })
      .then((body) => {
        if (!controller.signal.aborted) {
          setResult({ id, record: responseRecord<T>(body) });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ id, record: null, error });
        }
      });

    return () => controller.abort();
  }, [api, id, repository]);

  const matchesCurrentRequest = Boolean(id && result?.id === id);
  return {
    record: matchesCurrentRequest ? (result?.record ?? null) : null,
    loading: Boolean(id && !matchesCurrentRequest),
    error: matchesCurrentRequest ? result?.error : undefined,
  };
}

interface OpportunityActivitiesState {
  readonly opportunityId: string;
  readonly revision: number;
  readonly activities?: readonly CrmTask[];
  readonly error?: unknown;
}

function useOpportunityActivities(opportunityId: string, allowed: boolean) {
  const api = useApiClient();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<OpportunityActivitiesState | null>(null);
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!opportunityId || !allowed) return;

    const controller = new AbortController();
    void api
      .request<unknown>({
        path: '/crmTasks/findMany',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filter: { opportunityId } }),
        signal: controller.signal,
      })
      .then((body) => {
        if (!controller.signal.aborted) {
          setResult({
            opportunityId,
            revision,
            activities: responseRows<CrmTask>(body),
          });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ opportunityId, revision, error: cause });
        }
      });

    return () => controller.abort();
  }, [allowed, api, opportunityId, revision]);

  const matchesCurrentRequest =
    allowed &&
    result?.opportunityId === opportunityId &&
    result.revision === revision;

  return {
    activities: matchesCurrentRequest ? (result.activities ?? []) : [],
    loading: Boolean(opportunityId && allowed && !matchesCurrentRequest),
    error: matchesCurrentRequest ? result.error : undefined,
    reload,
  };
}

function usePeopleNames(
  ids: readonly string[],
  allowed: boolean,
  currentUser: { readonly id: string; readonly name?: string | null } | null,
): Readonly<Record<string, string>> {
  const api = useApiClient();
  const uniqueIds = useMemo(() => [...new Set(ids)].sort(), [ids]);
  const idKey = uniqueIds.join('\u0000');
  const [result, setResult] = useState<{
    readonly idKey: string;
    readonly names: Readonly<Record<string, string>>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const nextNames: Record<string, string> = {};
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
        for (const person of pages.flatMap((page) => page.items)) {
          nextNames[person.id] = person.name;
        }
        setResult({ idKey, names: nextNames });
      })
      .catch(() => {
        if (active) setResult({ idKey, names: nextNames });
      });
    return () => {
      active = false;
    };
  }, [allowed, api, currentUser?.id, currentUser?.name, idKey, uniqueIds]);

  return {
    ...(allowed && result?.idKey === idKey ? result.names : {}),
    ...(currentUser?.name ? { [currentUser.id]: currentUser.name } : {}),
  };
}

function formatDateTime(
  value: string | null | undefined,
  locale: string,
): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function FieldList({
  items,
  className,
}: {
  readonly items: readonly { label: string; value: ReactNode }[];
  readonly className?: string;
}): ReactElement {
  return (
    <dl className={`grid gap-x-6 gap-y-4 ${className ?? 'sm:grid-cols-2'}`}>
      {items.map((item) => (
        <div
          key={item.label}
          className='flex min-w-0 flex-col items-start gap-1'
        >
          <dt className='text-sm text-muted-foreground'>{item.label}</dt>
          <dd className='w-full min-w-0 break-words'>
            {item.value ?? <span className='text-muted-foreground'>—</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function CrmOpportunityPreview(): ReactElement {
  const { t, i18n } = useTranslation();
  const { id = '' } = useParams();
  const context = useOutletContext<OpportunityPreviewContext>();
  const toaster = useToaster();
  const { session } = useAuthentication();
  const opportunityEdit = useCan({
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'edit',
  });
  const [editingDetails, setEditingDetails] = useState(false);
  const request = useListData<{ data: OpportunityRecordView }>(
    `/crmOpportunities/${encodeURIComponent(id)}/view`,
    { scopes: [`crmOpportunities/${id}`] },
  );
  const opportunityView = request.error ? undefined : request.data?.data;
  const opportunity = opportunityView?.record;
  const userRead = useCan({
    resource: { type: 'user', id: '*' },
    action: 'read',
  });
  const taskRead = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'view',
  });
  const taskCreate = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });
  const opportunityOwnerId = opportunity?.ownerId;
  const activityQuery = useOpportunityActivities(
    opportunity?.id ?? '',
    taskRead.can,
  );
  const personIds = useMemo(
    () => [
      ...(opportunityOwnerId ? [opportunityOwnerId] : []),
      ...(opportunityView?.history.transitions.map((entry) => entry.actorId) ??
        []),
      ...activityQuery.activities.flatMap((activity) =>
        activity.ownerId ? [activity.ownerId] : [],
      ),
    ],
    [
      activityQuery.activities,
      opportunityOwnerId,
      opportunityView?.history.transitions,
    ],
  );
  const people = usePeopleNames(personIds, userRead.can, session?.user ?? null);
  const companyQuery = useScopedCrmRecord<CrmCompany>(
    'crmCompanies',
    opportunity?.companyId,
  );
  const contactQuery = useScopedCrmRecord<CrmContact>(
    'crmContacts',
    opportunity?.contactId,
  );
  const company = companyQuery.record;
  const contact = contactQuery.record;
  const status =
    request.error instanceof ApiClientError ? request.error.status : undefined;
  const formatDate = useCallback(
    (value: string | null | undefined) => formatDateTime(value, i18n.language),
    [i18n.language],
  );
  const historyEntries = useMemo<readonly OpportunityHistoryEntry[]>(
    () =>
      [
        ...(opportunityView?.history.transitions.map((entry) => ({
          id: `stage-${entry.id}`,
          at: entry.at,
          actorId: entry.actorId,
          label: entry.from
            ? t('crm.opportunities.historyChanged', {
                from: t(`crm.stage.${entry.from}`),
                to: t(`crm.stage.${entry.to}`),
              })
            : t('crm.opportunities.historyCreated', {
                stage: t(`crm.stage.${entry.to}`),
              }),
        })) ?? []),
        ...(taskRead.can
          ? activityQuery.activities.map((activity) => ({
              id: `activity-${activity.id}`,
              at: activity.statusChangedAt ?? null,
              actorId: activity.ownerId ?? null,
              label: t('crm.opportunities.activityHistory', {
                subject: activity.subject,
              }),
              description: activity.description,
              status: activity.status,
              dueAt: activity.dueAt,
            }))
          : []),
      ].sort(
        (left, right) =>
          (left.at ? Date.parse(left.at) : 0) -
          (right.at ? Date.parse(right.at) : 0),
      ),
    [
      activityQuery.activities,
      opportunityView?.history.transitions,
      t,
      taskRead.can,
    ],
  );
  return (
    <RouteDrawer
      title={opportunity?.title ?? t('crm.opportunities.preview')}
      className='sm:max-w-6xl'
    >
      {request.error ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-col items-start gap-2'>
            <p>
              {t(
                status === 404
                  ? 'crm.opportunities.previewGone'
                  : status === 403
                    ? 'crm.opportunities.previewDenied'
                    : status === 401
                      ? 'crm.opportunities.previewExpired'
                      : 'crm.opportunities.previewFailed',
              )}
            </p>
            {[401, 403, 404].includes(status ?? 0) ? null : (
              <Button variant='outline' onClick={request.reload}>
                {t('crm.opportunities.retry')}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : opportunity && opportunityView ? (
        <div
          className='grid min-w-0 gap-8 lg:grid-cols-[minmax(16rem,0.36fr)_minmax(0,0.64fr)]'
          data-testid='opportunity-preview'
        >
          <aside className='min-w-0 space-y-6 lg:border-r lg:pr-6'>
            <section
              aria-labelledby='opportunity-overview-heading'
              className='flex flex-col gap-4'
            >
              <div className='flex items-center justify-between gap-2'>
                <h3
                  id='opportunity-overview-heading'
                  className='text-sm font-medium'
                >
                  {t('crm.opportunities.overview')}
                </h3>
                {opportunityEdit.can && !editingDetails ? (
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    data-testid='opportunity-edit'
                    onClick={() => setEditingDetails(true)}
                  >
                    {t('crm.edit')}
                  </Button>
                ) : null}
              </div>
              {editingDetails ? (
                <OpportunityDetailsForm
                  opportunity={opportunity}
                  onCancelled={() => setEditingDetails(false)}
                  onSaved={async () => {
                    setEditingDetails(false);
                    request.reload();
                    await context.onOpportunityChanged();
                    toaster.show({
                      type: 'success',
                      title: t('crm.opportunities.detailsSaved'),
                    });
                  }}
                />
              ) : (
                <FieldList
                  className='grid-cols-1'
                  items={[
                    {
                      label: t('crm.opportunities.stage'),
                      value: (
                        <span data-testid='opportunity-stage'>
                          <StatusBadge
                            tone={
                              opportunityStageVisual(opportunityView.state).tone
                            }
                          >
                            {t(`crm.stage.${opportunityView.state}`)}
                          </StatusBadge>
                        </span>
                      ),
                    },
                    {
                      label: t('crm.opportunities.amount'),
                      value:
                        opportunity.amountCents == null || !opportunity.currency
                          ? null
                          : formatMoney(
                              opportunity.amountCents,
                              opportunity.currency,
                              i18n.language,
                            ),
                    },
                    {
                      label: t('crm.opportunities.expectedCloseDate'),
                      value: formatDateOnly(
                        opportunity.expectedCloseDate,
                        i18n.language,
                      ),
                    },
                    {
                      label: t('crm.opportunities.owner'),
                      value: people[opportunity.ownerId] ?? null,
                    },
                  ]}
                />
              )}
            </section>

            {contact ? (
              <section
                className='min-w-0 border-t pt-5'
                aria-labelledby='opportunity-contact-heading'
              >
                <h3
                  id='opportunity-contact-heading'
                  className='mb-3 text-sm font-medium'
                >
                  {t('crm.opportunities.person')}
                </h3>
                <h4 className='mb-3 break-words font-medium'>
                  {contact.firstName} {contact.lastName}
                </h4>
                <FieldList
                  className='grid-cols-1'
                  items={[
                    {
                      label: t('crm.contacts.jobTitle'),
                      value: contact.title,
                    },
                    {
                      label: t('crm.contacts.email'),
                      value: contact.email,
                    },
                    {
                      label: t('crm.contacts.phone'),
                      value: contact.phone,
                    },
                  ]}
                />
              </section>
            ) : null}

            {company ? (
              <section
                className='min-w-0 border-t pt-5'
                aria-labelledby='opportunity-company-heading'
              >
                <h3
                  id='opportunity-company-heading'
                  className='mb-3 text-sm font-medium'
                >
                  {t('crm.opportunities.organization')}
                </h3>
                <h4 className='mb-3 truncate font-medium' title={company.name}>
                  {company.name}
                </h4>
                <FieldList
                  className='grid-cols-1'
                  items={[
                    {
                      label: t('crm.companies.industry'),
                      value: company.industry,
                    },
                    {
                      label: t('crm.companies.email'),
                      value: company.email,
                    },
                    {
                      label: t('crm.companies.phone'),
                      value: company.phone,
                    },
                  ]}
                />
              </section>
            ) : null}

            <OpportunityProgression
              opportunity={opportunity}
              view={opportunityView}
              onChanged={async () => {
                request.reload();
                await context.onOpportunityChanged();
              }}
            />
            <OpportunityProject
              opportunity={opportunity}
              view={opportunityView}
              onChanged={async () => {
                request.reload();
                await context.onOpportunityChanged();
              }}
            />
          </aside>

          <div className='min-w-0 space-y-8'>
            {taskRead.can || taskCreate.can ? (
              <>
                <OpportunityFocus
                  activities={activityQuery.activities}
                  loading={activityQuery.loading}
                  error={activityQuery.error}
                  formatDate={formatDate}
                  ownerNames={people}
                  onReload={activityQuery.reload}
                  form={
                    taskCreate.can ? (
                      <ActivityForm
                        opportunityId={opportunity.id}
                        onCreated={activityQuery.reload}
                      />
                    ) : null
                  }
                />
              </>
            ) : null}

            <section
              className='flex min-w-0 flex-col gap-3 border-t pt-5'
              aria-labelledby='opportunity-history-heading'
            >
              <h3
                id='opportunity-history-heading'
                className='text-sm font-medium'
              >
                {t('crm.opportunities.history')}
              </h3>
              {historyEntries.length ? (
                <ol
                  className='flex min-w-0 flex-col gap-4 border-l pl-4'
                  data-testid='opportunity-history'
                >
                  {historyEntries.map((entry) => (
                    <li key={entry.id} className='flex min-w-0 flex-col gap-1'>
                      <div className='flex min-w-0 flex-wrap items-center gap-2'>
                        <p className='min-w-0 flex-1 break-words'>
                          {entry.label}
                        </p>
                        {entry.status ? (
                          <StatusBadge
                            tone={TASK_STATUS_TONES[entry.status] ?? 'neutral'}
                          >
                            {t(`crm.status.${entry.status}`)}
                          </StatusBadge>
                        ) : null}
                      </div>
                      {entry.description ? (
                        <p className='break-words text-sm text-muted-foreground'>
                          {entry.description}
                        </p>
                      ) : null}
                      <div className='flex min-w-0 flex-wrap gap-x-2 text-sm text-muted-foreground'>
                        {formatDate(entry.at) ? (
                          <time dateTime={entry.at ?? undefined}>
                            {formatDate(entry.at)}
                          </time>
                        ) : (
                          <span>—</span>
                        )}
                        {entry.actorId && people[entry.actorId] ? (
                          <span>{people[entry.actorId]}</span>
                        ) : null}
                      </div>
                      {entry.dueAt && formatDate(entry.dueAt) ? (
                        <p className='break-words text-sm text-muted-foreground'>
                          {t('crm.opportunities.activityScheduledFor', {
                            date: formatDate(entry.dueAt),
                          })}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className='text-sm text-muted-foreground'>
                  {t('crm.opportunities.historyEmpty')}
                </p>
              )}
            </section>
          </div>
        </div>
      ) : (
        <Loading label={t('crm.opportunities.loading')} className='min-h-24' />
      )}
    </RouteDrawer>
  );
}

function OpportunityDetailsForm({
  opportunity,
  onCancelled,
  onSaved,
}: {
  readonly opportunity: CrmOpportunity;
  readonly onCancelled: () => void;
  readonly onSaved: () => Promise<void>;
}): ReactElement | null {
  const { t } = useTranslation();
  const api = useApiClient();
  const { session } = useAuthentication();
  const permission = useCan({
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'edit',
  });
  const formId = useId();
  const submission = useSubmission({
    scope: `${session?.user.id}:crm:opportunity-details:${opportunity.id}`,
  });
  const initialValues: DetailFormValues = {
    title: opportunity.title ?? '',
    amount:
      opportunity.amountCents == null
        ? ''
        : String(opportunity.amountCents / 100),
    currency: opportunity.currency ?? 'PLN',
    expectedCloseDate: opportunity.expectedCloseDate ?? '',
  };
  const form = useForm<DetailFormValues>({
    defaultValues: initialValues,
    shouldFocusError: false,
  });
  const [error, setError] = useState<unknown>();
  if (!permission.can) return null;

  const submit = async (): Promise<void> => {
    setError(undefined);
    try {
      const saved = await submission.run(
        form.getValues(),
        async (key, signal, input) => {
          let valid = false;
          await form.handleSubmit(() => {
            valid = true;
          })();
          if (!valid) return;
          const amount = Number.parseFloat(input.amount);
          return api.request({
            path: '/crmOpportunities/updateOne',
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Idempotency-Key': key,
            },
            signal,
            body: JSON.stringify({
              filter: { id: opportunity.id },
              values: {
                title: input.title.trim(),
                ...(input.currency.trim()
                  ? { currency: input.currency.trim() }
                  : {}),
                ...(Number.isFinite(amount)
                  ? { amountCents: Math.round(amount * 100) }
                  : {}),
                expectedCloseDate: input.expectedCloseDate || null,
              },
            }),
          });
        },
      );
      if (!saved) return;
      await onSaved();
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <FeedbackForm
      id={formId}
      data-testid='opportunity-edit-form'
      className='grid min-w-0 gap-4'
      values={form.getValues}
      savedValues={initialValues}
      error={error}
      errorContent={t('crm.opportunities.detailsSaveFailed')}
      validationErrors={form.formState.errors}
      submitting={submission.submitting}
      onSubmit={async (event) => {
        event.preventDefault();
        await submit();
      }}
    >
      <fieldset disabled={submission.submitting} className='min-w-0'>
        <FieldGroup>
          <Controller
            control={form.control}
            name='title'
            rules={{
              validate: (value) =>
                value.trim().length > 0 || t('crm.validation.required'),
            }}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-title`}>
                  {t('crm.opportunities.dealTitle')}
                  <span aria-hidden='true' className='text-destructive'>
                    {' '}
                    *
                  </span>
                </FieldLabel>
                <Input
                  {...field}
                  id={`${formId}-title`}
                  aria-required='true'
                  aria-invalid={fieldState.invalid}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name='amount'
            rules={{
              validate: (value) =>
                value.trim() === '' ||
                Number.isFinite(Number.parseFloat(value)) ||
                t('crm.opportunities.detailsSaveFailed'),
            }}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-amount`}>
                  {t('crm.opportunities.amount')}
                </FieldLabel>
                <Input
                  {...field}
                  id={`${formId}-amount`}
                  type='number'
                  aria-invalid={fieldState.invalid}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name='currency'
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-currency`}>
                  {t('crm.opportunities.currency')}
                </FieldLabel>
                <Input
                  {...field}
                  id={`${formId}-currency`}
                  aria-invalid={fieldState.invalid}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name='expectedCloseDate'
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-expected-close-date`}>
                  {t('crm.opportunities.expectedCloseDate')}
                </FieldLabel>
                <DatePicker
                  id={`${formId}-expected-close-date`}
                  value={parseDateOnly(field.value)}
                  onChange={(date) => field.onChange(dateToDateOnly(date))}
                  placeholder={t('crm.opportunities.chooseExpectedCloseDate')}
                  clearLabel={t('crm.opportunities.clearExpectedCloseDate')}
                  clearable
                  invalid={fieldState.invalid}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
        </FieldGroup>
      </fieldset>
      <div className='flex flex-wrap gap-2'>
        <PendingButton
          type='submit'
          form={formId}
          busy={submission.submitting}
          pendingLabel={t('crm.opportunities.saving')}
          disabled={!session}
        >
          {t('crm.save')}
        </PendingButton>
        <Button
          type='button'
          variant='outline'
          disabled={submission.submitting}
          onClick={onCancelled}
        >
          {t('crm.cancel')}
        </Button>
      </div>
    </FeedbackForm>
  );
}

function OpportunityProgression({
  opportunity,
  view,
  onChanged,
}: {
  readonly opportunity: CrmOpportunity;
  readonly view: OpportunityRecordView;
  readonly onChanged: () => Promise<void>;
}): ReactElement | null {
  const { t } = useTranslation();
  const api = useApiClient();
  const toaster = useToaster();
  const permission = useCan({
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'advance',
  });
  // Winning opens the delivery project, so it needs the project permission too.
  const projectPermission = useCan({
    resource: { type: 'composite', id: 'crm.projects' },
    action: 'create',
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const transition = view.available.find(
    (candidate) =>
      candidate.allowed &&
      candidate.name !== 'lose' &&
      candidate.to.some((stage) => stage !== view.state),
  );
  if (!transition || !permission.can) return null;
  if (transition.name === 'win' && !projectPermission.can) return null;

  const targetStage = transition.to[0];
  const advance = async (): Promise<void> => {
    setPending(true);
    setError(false);
    try {
      await fireOpportunity(
        api,
        {
          ...opportunity,
          stage: view.state,
          lifecycleVersion: view.version ?? opportunity.lifecycleVersion,
        },
        transition.name,
      );
      await onChanged();
      toaster.show({
        type: 'success',
        title: t('crm.opportunities.stageAdvanced', {
          stage: t(`crm.stage.${targetStage}`),
        }),
      });
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <section
      className='flex flex-wrap items-center gap-3 border-t pt-4'
      aria-label={t('crm.opportunities.stage')}
    >
      <Button
        data-testid='opportunity-progress'
        disabled={pending}
        onClick={() => void advance()}
      >
        {pending
          ? t('crm.opportunities.saving')
          : t('crm.opportunities.advanceTo', {
              stage: t(`crm.stage.${targetStage}`),
            })}
      </Button>
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.opportunities.stageAdvanceFailed')}
        </p>
      ) : null}
    </section>
  );
}

/**
 * The delivery project of a won opportunity. Winning already opens it on the
 * server; this section shows the existing project or retries the creation
 * idempotently, so a repeat never makes a second one.
 */
function OpportunityProject({
  opportunity,
  view,
  onChanged,
}: {
  readonly opportunity: CrmOpportunity;
  readonly view: OpportunityRecordView;
  readonly onChanged: () => Promise<void>;
}): ReactElement | null {
  const { t } = useTranslation();
  const api = useApiClient();
  const toaster = useToaster();
  const createPermission = useCan({
    resource: { type: 'composite', id: 'crm.projects' },
    action: 'create',
  });
  const viewPermission = useCan({
    resource: { type: 'composite', id: 'crm.projects' },
    action: 'view',
  });
  const submission = useSubmission({
    scope: `crm:opportunity-project:${opportunity.id}`,
  });
  const [project, setProject] = useState<CrmProject | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const won = view.state === 'won';

  useEffect(() => {
    if (!won || !viewPermission.can) return;
    let active = true;
    void getOpportunityProject(api, opportunity.id).then(
      (result) => {
        if (!active) return;
        setProject(result);
        setLoaded(true);
        setFailed(false);
      },
      () => {
        if (active) {
          setFailed(true);
          setLoaded(true);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [api, opportunity.id, view.version, viewPermission.can, won]);

  if (!won) return null;
  const loading = viewPermission.can && !loaded && !failed;

  const create = async (): Promise<void> => {
    try {
      const result = await submission.run(
        { opportunityId: opportunity.id },
        async (key, signal, input) =>
          createProjectFromOpportunity(api, input.opportunityId, key, signal),
      );
      if (!result) return;
      toaster.show({
        type: 'success',
        title: result.created
          ? t('crm.projects.created')
          : t('crm.projects.alreadyExists'),
      });
      setProject({ id: result.projectId } as CrmProject);
      setLoaded(true);
      await onChanged();
    } catch {
      toaster.show({ type: 'error', title: t('crm.projects.createFailed') });
    }
  };

  return (
    <section
      className='flex min-w-0 flex-col gap-3 border-t pt-5'
      aria-labelledby='opportunity-project-heading'
    >
      <h3 id='opportunity-project-heading' className='text-sm font-medium'>
        {t('crm.projects.delivery')}
      </h3>
      {project ? (
        <Link
          to={`/crm/projects/${encodeURIComponent(project.id)}/drawer`}
          className='w-fit underline'
        >
          {t('crm.projects.openProject')}
        </Link>
      ) : loading ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.projects.loading')}
        </p>
      ) : createPermission.can ? (
        <>
          <p className='text-sm text-muted-foreground'>
            {t('crm.projects.createHint')}
          </p>
          <PendingButton
            type='button'
            busy={submission.submitting}
            onClick={() => void create()}
          >
            {t('crm.projects.create')}
          </PendingButton>
        </>
      ) : failed ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.projects.loadFailed')}
        </p>
      ) : null}
    </section>
  );
}

function OpportunityFocus({
  activities,
  loading,
  error,
  formatDate,
  ownerNames,
  onReload,
  form,
}: {
  readonly activities: readonly CrmTask[];
  readonly loading: boolean;
  readonly error: unknown;
  readonly formatDate: (value: string | null | undefined) => string | null;
  readonly ownerNames: Readonly<Record<string, string>>;
  readonly onReload: () => void;
  readonly form: ReactNode;
}): ReactElement {
  const { t } = useTranslation();
  const upcoming = useMemo(
    () =>
      activities
        .filter(
          (activity) =>
            activity.dueAt &&
            !['done', 'completed', 'cancelled'].includes(activity.status),
        )
        .sort(
          (left, right) =>
            Date.parse(left.dueAt ?? '') - Date.parse(right.dueAt ?? ''),
        ),
    [activities],
  );

  return (
    <section
      className='flex min-w-0 flex-col gap-3 border-t pt-4'
      aria-labelledby='opportunity-activities-heading'
    >
      <h3 id='opportunity-activities-heading' className='text-sm font-medium'>
        {t('crm.opportunities.activities')}
      </h3>
      <section
        className='flex min-w-0 flex-col gap-3'
        aria-labelledby='opportunity-focus-heading'
      >
        <h4 id='opportunity-focus-heading' className='font-medium'>
          {t('crm.opportunities.focus')}
        </h4>
        {loading ? (
          <Loading
            label={t('crm.opportunities.loading')}
            className='min-h-12'
          />
        ) : error ? (
          <Alert variant='destructive'>
            <AlertDescription className='flex flex-col items-start gap-2'>
              <p>
                {error instanceof ApiClientError && error.status === 403
                  ? t('crm.opportunities.activitiesDenied')
                  : t('crm.opportunities.activitiesFailed')}
              </p>
              <Button variant='outline' size='sm' onClick={onReload}>
                {t('crm.opportunities.retry')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : upcoming.length ? (
          <ol className='flex min-w-0 flex-col gap-3'>
            {upcoming.map((activity) => (
              <li
                key={activity.id}
                className='flex min-w-0 flex-col gap-2 rounded-lg border p-3'
              >
                <div className='flex min-w-0 flex-wrap items-center justify-between gap-2'>
                  <p className='min-w-0 flex-1 break-words font-medium'>
                    {activity.subject}
                  </p>
                  <StatusBadge
                    tone={TASK_STATUS_TONES[activity.status] ?? 'neutral'}
                  >
                    {t(`crm.status.${activity.status}`)}
                  </StatusBadge>
                </div>
                <p className='break-words text-sm text-muted-foreground'>
                  {t('crm.opportunities.activityScheduledFor', {
                    date: formatDate(activity.dueAt) ?? '—',
                  })}
                  {activity.ownerId && ownerNames[activity.ownerId]
                    ? ` · ${ownerNames[activity.ownerId]}`
                    : ''}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className='text-sm text-muted-foreground'>
            {t('crm.opportunities.focusEmpty')}
          </p>
        )}
        {form}
      </section>
    </section>
  );
}

function ActivityForm({
  opportunityId,
  onCreated,
}: {
  readonly opportunityId: string;
  readonly onCreated: () => void;
}): ReactElement | null {
  const { t } = useTranslation();
  const api = useApiClient();
  const toaster = useToaster();
  const { session } = useAuthentication();
  const permission = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });
  const formId = useId();
  const submission = useSubmission({
    scope: `${session?.user.id}:crm:opportunity-activity:${opportunityId}`,
  });
  const form = useForm<ActivityFormValues>({
    defaultValues: EMPTY_ACTIVITY,
    shouldFocusError: false,
  });
  const [error, setError] = useState<unknown>();
  if (!permission.can) return null;

  const submit = async (): Promise<void> => {
    setError(undefined);
    try {
      const saved = await submission.run(
        form.getValues(),
        async (key, signal, input) => {
          let valid = false;
          await form.handleSubmit(() => {
            valid = true;
          })();
          if (!valid) return;
          return api.request<{ data: CrmTask }>({
            path: `/crmOpportunities/${encodeURIComponent(opportunityId)}/activities`,
            method: 'POST',
            headers: { 'Idempotency-Key': key },
            signal,
            json: {
              subject: input.subject.trim(),
              ...(input.description.trim()
                ? { description: input.description.trim() }
                : {}),
              ...(input.dueAtDate && input.dueAtTime
                ? {
                    dueAt: new Date(
                      `${input.dueAtDate}T${input.dueAtTime}`,
                    ).toISOString(),
                  }
                : {}),
            },
          });
        },
      );
      if (!saved) return;
      announceDataChange({ scopes: [`crmTasks/opportunity/${opportunityId}`] });
      form.reset(EMPTY_ACTIVITY);
      onCreated();
      toaster.show({
        type: 'success',
        title: t('crm.opportunities.activityCreated'),
      });
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <FeedbackForm
      id={formId}
      className='flex min-w-0 flex-col gap-3 rounded-lg border p-3'
      values={form.getValues}
      savedValues={EMPTY_ACTIVITY}
      error={error}
      errorContent={
        submission.pending
          ? t('crm.opportunities.activityUncertain')
          : error instanceof ApiClientError && error.status === 403
            ? t('crm.opportunities.activityDenied')
            : undefined
      }
      validationErrors={form.formState.errors}
      submitting={submission.submitting}
      onSubmit={async (event) => {
        event.preventDefault();
        await submit();
      }}
    >
      <fieldset disabled={submission.submitting} className='min-w-0'>
        <FieldGroup>
          <Controller
            control={form.control}
            name='subject'
            rules={{
              validate: (value) =>
                value.trim().length > 0
                  ? value.trim().length <= 255 ||
                    t('crm.opportunities.activitySubjectTooLong')
                  : t('crm.validation.required'),
            }}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-subject`}>
                  {t('crm.opportunities.activitySubject')}
                  <span aria-hidden='true' className='text-destructive'>
                    {' '}
                    *
                  </span>
                </FieldLabel>
                <Input
                  {...field}
                  id={`${formId}-subject`}
                  aria-required='true'
                  aria-invalid={fieldState.invalid}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name='description'
            rules={{
              validate: (value) =>
                value.length <= 5000 ||
                t('crm.opportunities.activityDescriptionTooLong'),
            }}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${formId}-description`}>
                  {t('crm.opportunities.activityDescription')}
                </FieldLabel>
                <Textarea
                  {...field}
                  id={`${formId}-description`}
                  rows={3}
                  aria-invalid={fieldState.invalid}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <div className='grid min-w-0 gap-3 sm:grid-cols-2'>
            <Controller
              control={form.control}
              name='dueAtDate'
              rules={{
                validate: (value) =>
                  !value || form.getValues('dueAtTime')
                    ? true
                    : t('crm.opportunities.activityScheduleIncomplete'),
              }}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={`${formId}-due-at-date`}>
                    {t('crm.opportunities.activityScheduleDate')}
                  </FieldLabel>
                  <DatePicker
                    id={`${formId}-due-at-date`}
                    value={parseDateOnly(field.value)}
                    onChange={(date) => field.onChange(dateToDateOnly(date))}
                    placeholder={t('crm.opportunities.activityChooseDate')}
                    clearLabel={t('crm.opportunities.activityClearDate')}
                    clearable
                    invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name='dueAtTime'
              rules={{
                validate: (value) =>
                  !value || form.getValues('dueAtDate')
                    ? true
                    : t('crm.opportunities.activityScheduleIncomplete'),
              }}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={`${formId}-due-at-time`}>
                    {t('crm.opportunities.activityScheduleTime')}
                  </FieldLabel>
                  <Input
                    {...field}
                    id={`${formId}-due-at-time`}
                    type='time'
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
          </div>
        </FieldGroup>
      </fieldset>
      <PendingButton
        type='submit'
        form={formId}
        busy={submission.submitting}
        pendingLabel={t('crm.opportunities.saving')}
        disabled={!session}
        className='self-start'
      >
        {t('crm.opportunities.addActivity')}
      </PendingButton>
    </FeedbackForm>
  );
}
