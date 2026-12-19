import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';

import { Button } from '../components/ui/button.js';
import { Input } from '../components/ui/input.js';
import { Textarea } from '../components/ui/textarea.js';
import {
  createEvent,
  createMapping,
  deleteEvent,
  deleteMapping,
  loadCalendars,
  loadEvents,
  loadTaskOptions,
  pushTask,
  resolveMappingConflict,
  type CalendarView,
  type EventView,
  type MappingView,
  type TaskOption,
} from '../lib/model.js';

const DAY = 24 * 60 * 60_000;

const range = (): { from: string; to: string } => {
  const from = new Date();
  return {
    from: from.toISOString(),
    to: new Date(from.getTime() + 30 * DAY).toISOString(),
  };
};

const eventStart = (event: EventView): Date | null => {
  if (event.allDay && event.startDate) {
    return new Date(`${event.startDate}T00:00:00`);
  }
  return event.start ? new Date(event.start) : null;
};

const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const toIso = (value: string): string => new Date(value).toISOString();

/** The Google-side title recorded with a pending conflict, when there is one. */
const conflictProviderSummary = (mapping: MappingView): string | null => {
  const provider = mapping.conflictPayload?.provider;
  if (!provider || typeof provider !== 'object') return null;
  const summary = (provider as { summary?: unknown }).summary;
  return typeof summary === 'string' && summary ? summary : null;
};

/** `datetime-local` wants local wall time without a zone suffix. */
const localInput = (value: Date): string =>
  new Date(value.getTime() - value.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);

/** Defaults for a new event, fixed once per page load. */
const initialTimes = {
  start: localInput(new Date(Date.now() + 60 * 60_000)),
  end: localInput(new Date(Date.now() + 120 * 60_000)),
};

/**
 * Planner adapter boundary: the selected Google calendars and the person's CRM
 * tasks on one timeline. Google events are read-only until mapped to a task.
 */
export default function CalendarPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [events, setEvents] = useState<EventView[]>([]);
  const [calendars, setCalendars] = useState<CalendarView[]>([]);
  const [tasks, setTasks] = useState<TaskOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [taskChoice, setTaskChoice] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    calendarId: '',
    summary: '',
    start: '',
    end: '',
    location: '',
    description: '',
    taskId: '',
  });
  const [showForm, setShowForm] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [eventRows, calendarRows, taskRows] = await Promise.all([
        loadEvents(api, range()),
        loadCalendars(api),
        loadTaskOptions(api),
      ]);
      setEvents(eventRows);
      setCalendars(calendarRows);
      setTasks(taskRows);
      setError(null);
    } catch {
      setError(t('googleCalendar.loadEventsFailed'));
    }
  }, [api, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const writableCalendars = useMemo(
    () =>
      calendars.filter(
        (calendar) =>
          calendar.enabled &&
          (calendar.accessRole === 'owner' || calendar.accessRole === 'writer'),
      ),
    [calendars],
  );

  const defaultCalendarId = useMemo(() => {
    const preferred =
      writableCalendars.find((calendar) => calendar.defaultWritable) ??
      writableCalendars[0];
    return preferred?.id ?? '';
  }, [writableCalendars]);

  // The form starts from the default calendar and the next full hour without
  // writing that default back into state.
  const effectiveCalendarId = form.calendarId || defaultCalendarId;
  const effectiveStart = form.start || initialTimes.start;
  const effectiveEnd = form.end || initialTimes.end;

  const run = useCallback(
    async (key: string, action: () => Promise<void>) => {
      if (busy) return;
      setBusy(key);
      setError(null);
      try {
        await action();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  const grouped = useMemo(() => {
    const groups = new Map<string, EventView[]>();
    for (const event of events) {
      const start = eventStart(event);
      if (!start) continue;
      const key = dayKey(start);
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [events]);

  return (
    <section className='flex flex-col gap-4'>
      <header className='flex flex-wrap items-start justify-between gap-3'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-lg font-semibold'>
            {t('googleCalendar.calendar.title')}
          </h1>
          <p className='text-sm text-muted-foreground'>
            {t('googleCalendar.calendar.description')}
          </p>
          <p className='text-xs text-muted-foreground'>
            {t('googleCalendar.range')}
          </p>
        </div>
        <Button
          size='sm'
          disabled={writableCalendars.length === 0}
          onClick={() => setShowForm((value) => !value)}
        >
          {t('googleCalendar.newEvent')}
        </Button>
      </header>

      {notice ? (
        <p className='rounded-lg border bg-muted px-3 py-2 text-sm'>{notice}</p>
      ) : null}
      {error ? (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      ) : null}

      {showForm ? (
        <form
          className='grid gap-3 rounded-lg border p-3 md:grid-cols-2'
          onSubmit={(submit) => {
            submit.preventDefault();
            void run('create', async () => {
              await createEvent(api, {
                calendarId: effectiveCalendarId,
                summary: form.summary,
                start: toIso(effectiveStart),
                end: toIso(effectiveEnd),
                ...(form.location ? { location: form.location } : {}),
                ...(form.description ? { description: form.description } : {}),
                ...(form.taskId ? { taskId: form.taskId } : {}),
              });
              setNotice(t('googleCalendar.eventCreated'));
              setShowForm(false);
              setForm((current) => ({
                ...current,
                summary: '',
                description: '',
              }));
              await refresh();
            });
          }}
        >
          <label className='flex flex-col gap-1 text-sm'>
            {t('googleCalendar.calendars')}
            <select
              className='h-8 rounded-lg border border-input bg-transparent px-2'
              value={effectiveCalendarId}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  calendarId: event.target.value,
                }))
              }
              required
            >
              {writableCalendars.map((calendar) => (
                <option key={calendar.id} value={calendar.id}>
                  {calendar.summary ?? calendar.id}
                </option>
              ))}
            </select>
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            {t('googleCalendar.summary')}
            <Input
              value={form.summary}
              maxLength={255}
              required
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  summary: event.target.value,
                }))
              }
            />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            {t('googleCalendar.start')}
            <Input
              type='datetime-local'
              value={effectiveStart}
              required
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  start: event.target.value,
                }))
              }
            />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            {t('googleCalendar.end')}
            <Input
              type='datetime-local'
              value={effectiveEnd}
              required
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  end: event.target.value,
                }))
              }
            />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            {t('googleCalendar.location')}
            <Input
              value={form.location}
              maxLength={500}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  location: event.target.value,
                }))
              }
            />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            {t('googleCalendar.linkTask')}
            <select
              className='h-8 rounded-lg border border-input bg-transparent px-2'
              value={form.taskId}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  taskId: event.target.value,
                }))
              }
            >
              <option value=''>{t('googleCalendar.noTaskLink')}</option>
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.subject}
                </option>
              ))}
            </select>
          </label>
          <label className='flex flex-col gap-1 text-sm md:col-span-2'>
            {t('googleCalendar.description')}
            <Textarea
              value={form.description}
              maxLength={8000}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
            />
          </label>
          <div className='flex gap-2 md:col-span-2'>
            <Button type='submit' size='sm' disabled={busy !== null}>
              {t('googleCalendar.createEvent')}
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={() => setShowForm(false)}
            >
              {t('googleCalendar.cancel')}
            </Button>
          </div>
        </form>
      ) : null}

      {grouped.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('googleCalendar.noEvents')}
        </p>
      ) : (
        <div className='flex flex-col gap-4'>
          {grouped.map(([day, rows]) => (
            <section key={day} className='flex flex-col gap-2'>
              <h2 className='text-sm font-semibold'>{day}</h2>
              <ul className='flex flex-col divide-y rounded-lg border'>
                {rows.map((event) => {
                  const start = eventStart(event);
                  const mapping = event.mappings[0];
                  return (
                    <li
                      key={event.id}
                      className='flex flex-col gap-2 px-3 py-2'
                    >
                      <div className='flex flex-wrap items-baseline justify-between gap-2'>
                        <div className='flex flex-col'>
                          <span className='text-sm font-medium'>
                            {event.summary ?? event.providerEventId}
                          </span>
                          <span className='text-xs text-muted-foreground'>
                            {event.allDay
                              ? t('googleCalendar.allDay')
                              : start
                                ? start.toLocaleTimeString()
                                : ''}
                            {event.location ? ` · ${event.location}` : ''}
                          </span>
                        </div>
                        <span className='rounded-full border px-2 py-0.5 text-xs'>
                          Google
                        </span>
                      </div>
                      {mapping ? (
                        <div className='flex flex-wrap items-center gap-2 text-xs'>
                          <span>
                            {t('googleCalendar.mappedTask')}:{' '}
                            <strong>
                              {mapping.targetLabel ?? mapping.targetId}
                            </strong>
                          </span>
                          {mapping.conflictState === 'pending' ? (
                            <>
                              <span className='text-destructive'>
                                {t('googleCalendar.conflict')}
                                {conflictProviderSummary(mapping)
                                  ? ` Google: ${conflictProviderSummary(mapping)}`
                                  : ''}
                              </span>
                              <Button
                                variant='outline'
                                size='sm'
                                disabled={busy !== null}
                                onClick={() => {
                                  void run(
                                    `resolve-provider:${mapping.id}`,
                                    async () => {
                                      await resolveMappingConflict(
                                        api,
                                        mapping.id,
                                        'acceptProvider',
                                      );
                                      await refresh();
                                    },
                                  );
                                }}
                              >
                                {t('googleCalendar.acceptGoogle')}
                              </Button>
                              <Button
                                variant='ghost'
                                size='sm'
                                disabled={busy !== null}
                                onClick={() => {
                                  void run(
                                    `resolve-local:${mapping.id}`,
                                    async () => {
                                      await resolveMappingConflict(
                                        api,
                                        mapping.id,
                                        'dismiss',
                                      );
                                      await refresh();
                                    },
                                  );
                                }}
                              >
                                {t('googleCalendar.keepMine')}
                              </Button>
                            </>
                          ) : null}
                          {mapping.conflictState === 'providerDeleted' ? (
                            <span className='text-muted-foreground'>
                              {t('googleCalendar.providerDeleted')}
                            </span>
                          ) : null}
                          <Button
                            variant='ghost'
                            size='sm'
                            disabled={busy !== null}
                            onClick={() => {
                              void run(`unmap:${mapping.id}`, async () => {
                                await deleteMapping(api, mapping.id);
                                await refresh();
                              });
                            }}
                          >
                            {t('googleCalendar.unmap')}
                          </Button>
                        </div>
                      ) : (
                        <div className='flex flex-wrap items-center gap-2'>
                          <select
                            className='h-7 rounded-lg border border-input bg-transparent px-2 text-xs'
                            value={taskChoice[event.id] ?? ''}
                            onChange={(change) =>
                              setTaskChoice((current) => ({
                                ...current,
                                [event.id]: change.target.value,
                              }))
                            }
                          >
                            <option value=''>
                              {t('googleCalendar.mapToTask')}
                            </option>
                            {tasks.map((task) => (
                              <option key={task.id} value={task.id}>
                                {task.subject}
                              </option>
                            ))}
                          </select>
                          <Button
                            variant='outline'
                            size='sm'
                            disabled={busy !== null || !taskChoice[event.id]}
                            onClick={() => {
                              const targetId = taskChoice[event.id];
                              if (!targetId) return;
                              void run(`map:${event.id}`, async () => {
                                await createMapping(api, {
                                  eventId: event.id,
                                  targetType: 'crmTask',
                                  targetId,
                                });
                                await refresh();
                              });
                            }}
                          >
                            {t('googleCalendar.mapToTask')}
                          </Button>
                        </div>
                      )}
                      <div className='flex flex-wrap gap-2'>
                        <Button
                          variant='destructive'
                          size='sm'
                          disabled={busy !== null}
                          onClick={() => {
                            if (
                              !window.confirm(t('googleCalendar.deleteConfirm'))
                            )
                              return;
                            void run(`delete:${event.id}`, async () => {
                              await deleteEvent(api, event.id);
                              setNotice(t('googleCalendar.eventDeleted'));
                              await refresh();
                            });
                          }}
                        >
                          {t('googleCalendar.deleteEvent')}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <section className='flex flex-col gap-2'>
        <h2 className='text-sm font-semibold'>CRM tasks</h2>
        <ul className='flex flex-col divide-y rounded-lg border'>
          {tasks.map((task) => (
            <li
              key={task.id}
              className='flex items-center justify-between gap-2 px-3 py-2'
            >
              <span className='text-sm'>{task.subject}</span>
              <Button
                variant='outline'
                size='sm'
                disabled={busy !== null}
                onClick={() => {
                  void run(`publish:${task.id}`, async () => {
                    await pushTask(api, task.id);
                    setNotice(t('googleCalendar.taskPushed'));
                    await refresh();
                  });
                }}
              >
                {t('googleCalendar.pushTask')}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
