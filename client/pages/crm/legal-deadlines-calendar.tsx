import { useLocale, useTranslation } from '@nocobase/i18n/client';
import {
  enUS as dateFnsEnUS,
  pl as dateFnsPl,
  zhCN as dateFnsZhCN,
  type Locale as DateFnsLocale,
} from 'date-fns/locale';
import { CalendarOffIcon, CircleAlertIcon } from 'lucide-react';
import {
  useMemo,
  useState,
  type ComponentProps,
  type ReactElement,
} from 'react';
import { Loading } from '#components/loading';
import { Alert, AlertDescription, AlertTitle } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { Calendar, CalendarDayButton } from '#components/ui/calendar';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '#components/ui/empty';
import {
  deadlinesByDay,
  deadlinesOfMonth,
  formatDueAt,
  markedDays,
  type LEGAL_DEADLINE_TYPES,
} from './legal-deadline-utils.js';
import { RiskFlags, RiskLevelBadge } from './legal-deadline-risk.js';
import { dateToDateOnly, type CrmLegalDeadline } from './model.js';

export interface DeadlineCalendarProps {
  readonly rows: readonly CrmLegalDeadline[];
  readonly caseLabel: (caseId: string) => string;
  readonly responsibleName: (userId: string) => string;
  readonly typeLabel: (type: (typeof LEGAL_DEADLINE_TYPES)[number]) => string;
  /** The register is being read or refreshed. */
  readonly loading?: boolean;
  /** Why the last read failed, kept beside whatever rows are still shown. */
  readonly error?: string | null;
  /** Reads the register again after a failure. */
  readonly onRetry?: () => void;
  /** A search or filter is applied, so an empty month is "no results". */
  readonly filtered?: boolean;
  readonly onOpen: (deadline: CrmLegalDeadline) => void;
}

/** The date-fns locale react-day-picker formats the month and weekdays with. */
const DATE_FNS_LOCALES: Readonly<Record<string, DateFnsLocale>> = {
  'en-US': dateFnsEnUS,
  'pl-PL': dateFnsPl,
  'zh-CN': dateFnsZhCN,
};

function deadlineDayButton(
  byDay: ReadonlyMap<string, readonly CrmLegalDeadline[]>,
) {
  return function DeadlineDayButton(
    props: ComponentProps<typeof CalendarDayButton>,
  ): ReactElement {
    const count = byDay.get(dateToDateOnly(props.day.date))?.length ?? 0;
    return (
      <CalendarDayButton {...props}>
        {props.children}
        {count > 0 ? (
          <span
            aria-hidden='true'
            data-deadline-count={count}
            className='absolute bottom-1 size-1.5 rounded-full bg-primary'
          />
        ) : null}
      </CalendarDayButton>
    );
  };
}

/**
 * The deadline register as a month calendar: a day with deadlines carries a
 * dot, and the agenda beside it lists the selected day (or the whole visible
 * month) in time order. Every entry opens the deadline's detail.
 */
export function DeadlineCalendar({
  rows,
  caseLabel,
  responsibleName,
  typeLabel,
  loading = false,
  error = null,
  onRetry,
  filtered = false,
  onOpen,
}: DeadlineCalendarProps): ReactElement {
  const { t } = useTranslation();
  const { locale } = useLocale();
  const [month, setMonth] = useState(() => new Date());
  const [selected, setSelected] = useState<Date | undefined>();
  const byDay = useMemo(() => deadlinesByDay(rows), [rows]);
  const marks = useMemo(() => markedDays(rows), [rows]);
  const selectedKey = selected ? dateToDateOnly(selected) : '';
  const agenda = selected
    ? (byDay.get(selectedKey) ?? [])
    : deadlinesOfMonth(rows, month);
  const dayButton = useMemo(() => deadlineDayButton(byDay), [byDay]);
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
  }).format(month);
  const fullDay = (day: Date): string =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(day);
  const dayPickerLocale = DATE_FNS_LOCALES[locale];

  return (
    <div className='grid min-w-0 gap-6 lg:grid-cols-[auto_minmax(0,1fr)]'>
      <div
        className='w-fit max-w-full min-w-0 rounded-lg border'
        aria-busy={loading || undefined}
      >
        <Calendar
          mode='single'
          locale={dayPickerLocale}
          labels={{
            labelNav: () => t('crm.legalDeadlines.calendar.navigation'),
            labelPrevious: () => t('crm.legalDeadlines.calendar.previousMonth'),
            labelNext: () => t('crm.legalDeadlines.calendar.nextMonth'),
            labelDayButton: (day) => {
              const count = byDay.get(dateToDateOnly(day))?.length ?? 0;
              const date = fullDay(day);
              return count > 0
                ? t('crm.legalDeadlines.calendar.dayWithDeadlines', {
                    date,
                    count,
                  })
                : date;
            },
          }}
          month={month}
          onMonthChange={setMonth}
          selected={selected}
          onSelect={setSelected}
          modifiers={{ hasDeadline: marks }}
          modifiersClassNames={{ hasDeadline: 'font-semibold' }}
          components={{ DayButton: dayButton }}
          className='[--cell-size:--spacing(9)] sm:[--cell-size:--spacing(10)]'
        />
      </div>
      <section
        aria-label={t('crm.legalDeadlines.calendar.title')}
        className='min-w-0'
      >
        <h2 className='mb-3 text-sm font-medium' aria-live='polite'>
          {selected
            ? t('crm.legalDeadlines.calendar.dayTitle', {
                date: fullDay(selected),
              })
            : t('crm.legalDeadlines.calendar.monthTitle', {
                month: monthLabel,
              })}
        </h2>
        {error ? (
          <Alert variant='destructive' className='mb-3'>
            <CircleAlertIcon />
            <AlertTitle>{t('crm.legalDeadlines.loadFailedTitle')}</AlertTitle>
            <AlertDescription className='flex flex-wrap items-center gap-2'>
              <span className='min-w-0 break-words'>{error}</span>
              {onRetry ? (
                <Button variant='outline' size='sm' onClick={onRetry}>
                  {t('crm.legalDeadlines.retry')}
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
        {loading && rows.length === 0 ? (
          <Loading
            label={t('crm.legalDeadlines.loading')}
            className='min-h-24'
          />
        ) : error && rows.length === 0 ? null : rows.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant='icon'>
                <CalendarOffIcon />
              </EmptyMedia>
              <EmptyTitle>
                {filtered
                  ? t('crm.legalDeadlines.noResults')
                  : t('crm.legalDeadlines.empty')}
              </EmptyTitle>
              {filtered ? (
                <EmptyDescription>
                  {t('crm.legalDeadlines.calendar.monthEmpty')}
                </EmptyDescription>
              ) : null}
            </EmptyHeader>
          </Empty>
        ) : agenda.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {selected
              ? t('crm.legalDeadlines.calendar.dayEmpty')
              : t('crm.legalDeadlines.calendar.monthEmpty')}
          </p>
        ) : (
          <ul className='grid gap-2'>
            {agenda.map((deadline) => (
              <li
                key={deadline.id}
                className='min-w-0 rounded-lg border p-3 text-sm'
              >
                <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-2'>
                  <Button
                    type='button'
                    variant='link'
                    className='h-auto min-w-0 max-w-full justify-start whitespace-normal break-words p-0 text-left font-medium'
                    onClick={() => onOpen(deadline)}
                  >
                    {deadline.title}
                  </Button>
                  <span className='text-muted-foreground tabular-nums whitespace-nowrap'>
                    {formatDueAt(deadline.dueAt, locale)}
                  </span>
                </div>
                {deadline.risk && deadline.risk.level !== 'none' ? (
                  <div className='mt-1 flex flex-wrap gap-1'>
                    <RiskLevelBadge level={deadline.risk.level} />
                    <RiskFlags risk={deadline.risk} />
                  </div>
                ) : null}
                <p className='mt-1 min-w-0 break-words text-muted-foreground'>
                  {[
                    typeLabel(
                      deadline.type as (typeof LEGAL_DEADLINE_TYPES)[number],
                    ),
                    caseLabel(deadline.caseId),
                    responsibleName(deadline.responsibleId),
                  ].join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
