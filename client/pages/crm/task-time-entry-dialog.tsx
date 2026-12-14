import { useSubmission } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useLocale, useTranslation } from '@nocobase/i18n/client';
import { Clock3, Play, Square, Timer } from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';
import {
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from 'react-router';

import { RouteDialog } from '#components/route-dialog';
import { useRouteOverlay } from '#components/use-route-overlay';
import { FeedbackForm } from '#components/feedback-form';
import { PendingButton } from '#components/pending-button';
import { DatePicker } from '#components/date-picker';
import { Button } from '#components/ui/button';
import { Input } from '#components/ui/input';
import { Label } from '#components/ui/label';

import {
  createCrmTaskTimeEntry,
  getCrmTaskTimeEntries,
  type CrmApiClient,
  type CrmTask,
  type CrmTaskTimeEntry,
} from './model.js';
import {
  formatTaskDurationInput,
  formatTrackedDuration,
  parseTaskDuration,
  type DurationUnit,
} from './task-time-utils.js';

interface TimeEntryDraft {
  readonly startedAt: string;
  readonly endedAt: string;
  readonly duration: string;
  readonly note: string;
  readonly tags: string;
}

export interface TaskTimeEntryOutletContext {
  readonly api: CrmApiClient;
  readonly tasks: readonly CrmTask[];
  readonly loading: boolean;
  readonly timeTotals: ReadonlyMap<string, number>;
  readonly onSaved: () => void;
}

interface TaskTimeEntryFormProps {
  readonly api: CrmApiClient;
  readonly task: CrmTask;
  readonly totalSeconds: number;
  readonly onSaved: () => void;
}

function localDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localTime(value: Date): string {
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

function fromLocalDateTime(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes, 0, 0);
}

function withLocalDate(value: Date, date: string): Date {
  const next = fromLocalDateTime(date, localTime(value));
  next.setSeconds(value.getSeconds(), value.getMilliseconds());
  return next;
}

function withLocalTime(value: Date, time: string): Date {
  const [hours, minutes] = time.split(':').map(Number);
  const next = new Date(value);
  next.setHours(hours, minutes, 0, 0);
  return next;
}

function initialDraft(): TimeEntryDraft {
  const now = new Date();
  now.setSeconds(0, 0);
  const stamp = now.toISOString();
  return {
    startedAt: stamp,
    endedAt: stamp,
    duration: '',
    note: '',
    tags: '',
  };
}

function entryTags(value: CrmTaskTimeEntry['tags']): readonly string[] {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (!Array.isArray(parsed)) return [];
      const tags: string[] = [];
      for (const tag of parsed as unknown[]) {
        if (typeof tag === 'string') tags.push(tag);
      }
      return tags;
    } catch {
      return [];
    }
  }
  return value ?? [];
}

function durationLabel(
  seconds: number,
  t: (key: string, options: { count: number }) => string,
): string {
  return formatTrackedDuration(seconds, (unit: DurationUnit, count) =>
    t(`crm.tasks.${unit}`, { count }),
  );
}

function TaskTimeEntryForm({
  api,
  task,
  totalSeconds,
  onSaved,
}: TaskTimeEntryFormProps): ReactElement {
  const { t } = useTranslation();
  const { locale } = useLocale();
  const { session } = useAuthentication();
  const navigate = useNavigate();
  const location = useLocation();
  const formId = useId();
  const user = session?.user;
  const userId = user?.id ? String(user.id) : '';
  const userName = user?.name || user?.email || t('crm.tasks.currentUser');
  const submission = useSubmission({
    scope: `${userId || 'signed-in-user'}:crm.tasks:timeEntries:${task.id}`,
  });
  const savedDraft = useMemo(() => initialDraft(), []);
  const [draft, setDraft] = useState(savedDraft);
  const [timerStartedAt, setTimerStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now);
  const [saveError, setSaveError] = useState(false);
  const [durationAttempted, setDurationAttempted] = useState(false);
  const [entries, setEntries] = useState<readonly CrmTaskTimeEntry[]>([]);
  const [entriesTotal, setEntriesTotal] = useState(totalSeconds);
  const [entriesLoading, setEntriesLoading] = useState(true);
  const [entriesError, setEntriesError] = useState(false);
  const [entriesRevision, setEntriesRevision] = useState(0);

  const formatDuration = (seconds: number): string =>
    durationLabel(seconds, (key, options) => t(key, options));
  const timerElapsed =
    timerStartedAt === null
      ? 0
      : Math.max(0, Math.floor((now - timerStartedAt) / 1000));
  const durationSeconds = parseTaskDuration(draft.duration);
  const startedAt = new Date(draft.startedAt);
  const endedAt = new Date(draft.endedAt);
  const rangeSeconds = Math.floor(
    (endedAt.getTime() - startedAt.getTime()) / 1000,
  );
  const durationInvalid =
    durationAttempted &&
    draft.duration.trim() !== '' &&
    (durationSeconds === null || durationSeconds < 1);
  const rangeInvalid =
    durationAttempted &&
    (timerStartedAt !== null || (durationSeconds === null && rangeSeconds < 1));
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
  });
  const dateTimeFormatter = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const endDateDiffers = localDate(startedAt) !== localDate(endedAt);

  useEffect(() => {
    if (timerStartedAt === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [timerStartedAt]);

  useEffect(() => {
    let active = true;
    void getCrmTaskTimeEntries(api, task.id).then(
      (result) => {
        if (!active) return;
        setEntries(result.entries);
        setEntriesTotal(result.totalSeconds);
        setEntriesLoading(false);
      },
      () => {
        if (!active) return;
        setEntriesError(true);
        setEntriesLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [api, entriesRevision, task.id]);

  const updateDuration = (value: string): void => {
    setDurationAttempted(false);
    setDraft((current) => {
      const seconds = parseTaskDuration(value);
      if (seconds === null || seconds < 1) {
        return { ...current, duration: value };
      }
      const start = new Date(current.startedAt);
      return {
        ...current,
        duration: value,
        endedAt: new Date(start.getTime() + seconds * 1000).toISOString(),
      };
    });
  };

  const updateDate = (date: string): void => {
    setDraft((current) => {
      const start = withLocalDate(new Date(current.startedAt), date);
      const seconds = parseTaskDuration(current.duration);
      const end =
        seconds !== null && seconds > 0
          ? new Date(start.getTime() + seconds * 1000)
          : withLocalDate(new Date(current.endedAt), date);
      return {
        ...current,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
      };
    });
  };

  const updateStartTime = (time: string): void => {
    setDraft((current) => {
      const start = withLocalTime(new Date(current.startedAt), time);
      const seconds = parseTaskDuration(current.duration);
      const end =
        seconds !== null && seconds > 0
          ? new Date(start.getTime() + seconds * 1000)
          : new Date(current.endedAt);
      return {
        ...current,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
      };
    });
  };

  const updateEndTime = (time: string): void => {
    setDraft((current) => {
      const start = new Date(current.startedAt);
      const end = fromLocalDateTime(localDate(start), time);
      if (end.getTime() <= start.getTime()) {
        end.setDate(end.getDate() + 1);
      }
      const seconds = Math.floor((end.getTime() - start.getTime()) / 1000);
      return {
        ...current,
        endedAt: end.toISOString(),
        duration: seconds > 0 ? formatTaskDurationInput(seconds) : '',
      };
    });
  };

  const toggleTimer = (): void => {
    if (timerStartedAt === null) {
      const start = new Date();
      setNow(start.getTime());
      setTimerStartedAt(start.getTime());
      setDurationAttempted(false);
      setDraft((current) => ({
        ...current,
        startedAt: start.toISOString(),
        endedAt: start.toISOString(),
        duration: '',
      }));
      return;
    }

    const stop = Math.max(Date.now(), timerStartedAt + 1000);
    const seconds = Math.max(1, Math.floor((stop - timerStartedAt) / 1000));
    setTimerStartedAt(null);
    setDraft((current) => ({
      ...current,
      endedAt: new Date(stop).toISOString(),
      duration: formatTaskDurationInput(seconds),
    }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setDurationAttempted(true);
    setSaveError(false);
    if (timerStartedAt !== null) return;
    const duration = parseTaskDuration(draft.duration);
    if (draft.duration.trim() && (duration === null || duration < 1)) return;

    const start = new Date(draft.startedAt);
    const end =
      duration !== null
        ? new Date(start.getTime() + duration * 1000)
        : new Date(draft.endedAt);
    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) ||
      end.getTime() <= start.getTime()
    ) {
      return;
    }

    const values = {
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
      ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
      ...(draft.tags.trim()
        ? {
            tags: [
              ...new Set(
                draft.tags
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean),
              ),
            ],
          }
        : {}),
    };

    try {
      const saved = await submission.run(values, (key, signal, input) =>
        createCrmTaskTimeEntry(api, task.id, input, key, signal),
      );
      if (!saved) return;
      onSaved();
      await navigate({ pathname: '..', search: location.search });
    } catch {
      setSaveError(true);
    }
  };

  const currentUserInitial = userName
    .trim()
    .slice(0, 1)
    .toLocaleUpperCase(locale);

  return (
    <RouteDialog
      title={t('crm.tasks.timeOnTask')}
      description={task.subject}
      footer={
        <TaskTimeEntryFooter
          formId={formId}
          submitting={submission.submitting}
        />
      }
    >
      <div className='flex items-center justify-between border-b pb-3'>
        <span className='text-sm text-muted-foreground'>
          {t('crm.tasks.trackedTimeTotal')}
        </span>
        <span className='shrink-0 font-semibold'>
          {formatDuration(entriesTotal)}
        </span>
      </div>
      <FeedbackForm
        id={formId}
        noValidate
        className='grid gap-4'
        onSubmit={submit}
        error={saveError ? new Error('Time entry save failed') : undefined}
        errorContent={<p>{t('crm.tasks.timeEntrySaveFailed')}</p>}
        submitting={submission.submitting}
        values={() => draft}
        savedValues={savedDraft}
      >
        <div className='flex min-w-0 items-center gap-3 rounded-lg border p-3'>
          <span className='grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium text-muted-foreground'>
            {currentUserInitial}
          </span>
          <div className='min-w-0'>
            <p className='truncate font-medium'>{userName}</p>
            <p className='text-xs text-muted-foreground'>
              {t('crm.tasks.recordedBy')}
            </p>
          </div>
        </div>

        <div className='grid gap-3'>
          <div className='space-y-2'>
            <Label htmlFor={`${formId}-duration`}>
              {t('crm.tasks.duration')}
            </Label>
            <div className='flex gap-2'>
              <div className='relative min-w-0 flex-1'>
                <Timer
                  className='pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground'
                  aria-hidden='true'
                />
                <Input
                  id={`${formId}-duration`}
                  aria-invalid={durationInvalid || rangeInvalid}
                  aria-describedby={
                    durationInvalid || rangeInvalid
                      ? `${formId}-duration-error`
                      : undefined
                  }
                  className='pl-9'
                  placeholder={t('crm.tasks.durationPlaceholder')}
                  value={
                    timerStartedAt === null
                      ? draft.duration
                      : formatDuration(timerElapsed)
                  }
                  disabled={timerStartedAt !== null}
                  onChange={(event) => updateDuration(event.target.value)}
                />
              </div>
              <Button
                type='button'
                size='icon'
                variant={timerStartedAt === null ? 'secondary' : 'outline'}
                onClick={toggleTimer}
                aria-label={
                  timerStartedAt === null
                    ? t('crm.tasks.startTimer')
                    : t('crm.tasks.stopTimer')
                }
              >
                {timerStartedAt === null ? (
                  <Play className='size-4' aria-hidden='true' />
                ) : (
                  <Square className='size-4' aria-hidden='true' />
                )}
              </Button>
            </div>
            {durationInvalid || rangeInvalid ? (
              <p
                id={`${formId}-duration-error`}
                className='text-sm text-destructive'
                role='alert'
              >
                {durationInvalid
                  ? t('crm.tasks.invalidDuration')
                  : t('crm.tasks.invalidRange')}
              </p>
            ) : null}
            {timerStartedAt !== null ? (
              <p className='text-sm text-muted-foreground' role='status'>
                {t('crm.tasks.timeElapsed', {
                  defaultValue: '{{duration}} elapsed',
                  duration: formatDuration(timerElapsed),
                })}
              </p>
            ) : null}
          </div>

          <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
            <div className='space-y-2'>
              <Label htmlFor={`${formId}-date`}>{t('crm.tasks.date')}</Label>
              <DatePicker
                id={`${formId}-date`}
                value={
                  Number.isNaN(startedAt.getTime()) ? undefined : startedAt
                }
                disabled={timerStartedAt !== null}
                onChange={(date) => {
                  if (date) updateDate(localDate(date));
                }}
              />
            </div>
            <div className='space-y-2'>
              <Label htmlFor={`${formId}-start`}>
                {t('crm.tasks.startTime')}
              </Label>
              <Input
                id={`${formId}-start`}
                type='time'
                value={localTime(startedAt)}
                disabled={timerStartedAt !== null}
                onChange={(event) => updateStartTime(event.target.value)}
              />
            </div>
            <div className='space-y-2'>
              <Label htmlFor={`${formId}-end`}>{t('crm.tasks.endTime')}</Label>
              <Input
                id={`${formId}-end`}
                type='time'
                value={localTime(endedAt)}
                disabled={timerStartedAt !== null}
                onChange={(event) => updateEndTime(event.target.value)}
              />
            </div>
          </div>
          {endDateDiffers ? (
            <p className='text-xs text-muted-foreground'>
              {t('crm.tasks.endsNextDay', {
                date: dateFormatter.format(endedAt),
              })}
            </p>
          ) : null}

          <div className='space-y-2'>
            <Label htmlFor={`${formId}-note`}>{t('crm.tasks.note')}</Label>
            <Input
              id={`${formId}-note`}
              placeholder={t('crm.tasks.notePlaceholder')}
              value={draft.note}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  note: event.target.value,
                }))
              }
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor={`${formId}-tags`}>{t('crm.tasks.tags')}</Label>
            <Input
              id={`${formId}-tags`}
              placeholder={t('crm.tasks.tagsPlaceholder')}
              value={draft.tags}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  tags: event.target.value,
                }))
              }
            />
          </div>
        </div>

        <section aria-label={t('crm.tasks.timeEntries')} className='space-y-2'>
          <h3 className='text-sm font-medium'>{t('crm.tasks.timeEntries')}</h3>
          {entriesLoading ? (
            <p className='text-sm text-muted-foreground' role='status'>
              {t('status.loading')}
            </p>
          ) : entriesError ? (
            <div className='flex items-center justify-between gap-2'>
              <p className='text-sm text-destructive' role='alert'>
                {t('crm.tasks.timeEntriesLoadFailed')}
              </p>
              <Button
                type='button'
                size='sm'
                variant='outline'
                onClick={() => {
                  setEntriesLoading(true);
                  setEntriesError(false);
                  setEntriesRevision((revision) => revision + 1);
                }}
              >
                {t('crm.tasks.retry')}
              </Button>
            </div>
          ) : entries.length === 0 ? (
            <p className='text-sm text-muted-foreground'>
              {t('crm.tasks.noTimeEntries')}
            </p>
          ) : (
            <ul className='max-h-36 space-y-2 overflow-y-auto'>
              {entries.map((entry) => {
                const tags = entryTags(entry.tags);
                const recordedBy =
                  entry.userId === userId ? userName : t('crm.tasks.otherUser');
                return (
                  <li
                    key={entry.id}
                    className='rounded-lg border bg-muted/30 p-2.5'
                  >
                    <div className='flex items-start justify-between gap-2'>
                      <p className='min-w-0 flex-1 break-words'>
                        {entry.note || t('crm.tasks.noNote')}
                      </p>
                      <span className='shrink-0 font-medium'>
                        {formatDuration(entry.durationSeconds)}
                      </span>
                    </div>
                    <p className='mt-1 text-xs text-muted-foreground'>
                      {dateTimeFormatter.format(new Date(entry.startedAt))}
                      {' – '}
                      {dateTimeFormatter.format(new Date(entry.endedAt))}
                      {' · '}
                      {recordedBy}
                    </p>
                    {tags.length > 0 ? (
                      <p className='mt-1 text-xs text-muted-foreground'>
                        {tags.join(', ')}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </FeedbackForm>
    </RouteDialog>
  );
}

function TaskTimeEntryFooter({
  formId,
  submitting,
}: {
  readonly formId: string;
  readonly submitting: boolean;
}): ReactElement {
  const { t } = useTranslation();
  const { close, isClosing } = useRouteOverlay();
  return (
    <>
      <Button
        type='button'
        variant='outline'
        disabled={submitting || isClosing}
        onClick={() => void close()}
      >
        {t('crm.cancel')}
      </Button>
      <PendingButton
        type='submit'
        form={formId}
        busy={submitting}
        pendingLabel={t('status.saving')}
        aria-label={t('crm.tasks.saveTimeEntry')}
      >
        <Clock3 className='size-4' aria-hidden='true' />
        {t('crm.tasks.saveTimeEntry')}
      </PendingButton>
    </>
  );
}

export default function TaskTimeEntryPage(): ReactElement {
  const { t } = useTranslation();
  const { taskId } = useParams();
  const { api, tasks, loading, timeTotals, onSaved } =
    useOutletContext<TaskTimeEntryOutletContext>();
  const { can: canTrackTime } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'trackTime',
  });
  const task = tasks.find((row) => row.id === taskId);

  if (!canTrackTime) {
    return (
      <RouteDialog title={t('crm.tasks.timeOnTask')}>
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.tasks.timeEntryUnavailable')}
        </p>
      </RouteDialog>
    );
  }
  if (loading) {
    return (
      <RouteDialog title={t('crm.tasks.timeOnTask')}>
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      </RouteDialog>
    );
  }
  if (!task) {
    return (
      <RouteDialog title={t('crm.tasks.timeOnTask')}>
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.tasks.timeEntryUnavailable')}
        </p>
      </RouteDialog>
    );
  }

  return (
    <TaskTimeEntryForm
      key={task.id}
      api={api}
      task={task}
      totalSeconds={timeTotals.get(task.id) ?? 0}
      onSaved={onSaved}
    />
  );
}
