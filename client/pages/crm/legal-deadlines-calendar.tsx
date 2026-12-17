import { useLocale, useTranslation } from '@nocobase/i18n/client';
import {
  useMemo,
  useState,
  type ComponentProps,
  type ReactElement,
} from 'react';
import { Calendar, CalendarDayButton } from '#components/ui/calendar';
import { Button } from '#components/ui/button';
import {
  deadlinesByDay,
  deadlinesOfMonth,
  formatDueAt,
  markedDays,
  type LEGAL_DEADLINE_TYPES,
} from './legal-deadline-utils.js';
import { dateToDateOnly, type CrmLegalDeadline } from './model.js';

export interface DeadlineCalendarProps {
  readonly rows: readonly CrmLegalDeadline[];
  readonly caseLabel: (caseId: string) => string;
  readonly responsibleName: (userId: string) => string;
  readonly typeLabel: (type: (typeof LEGAL_DEADLINE_TYPES)[number]) => string;
  readonly onOpen: (deadline: CrmLegalDeadline) => void;
}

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

  return (
    <div className='grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)]'>
      <div className='w-fit rounded-lg border'>
        <Calendar
          mode='single'
          month={month}
          onMonthChange={setMonth}
          selected={selected}
          onSelect={setSelected}
          modifiers={{ hasDeadline: marks }}
          modifiersClassNames={{ hasDeadline: 'font-semibold' }}
          components={{ DayButton: dayButton }}
        />
      </div>
      <section
        aria-label={t('crm.legalDeadlines.calendar.title')}
        className='min-w-0'
      >
        <h2 className='mb-3 text-sm font-medium'>
          {selected
            ? t('crm.legalDeadlines.calendar.dayTitle', {
                date: new Intl.DateTimeFormat(locale, {
                  dateStyle: 'full',
                }).format(selected),
              })
            : t('crm.legalDeadlines.calendar.monthTitle')}
        </h2>
        {agenda.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {selected
              ? t('crm.legalDeadlines.calendar.dayEmpty')
              : t('crm.legalDeadlines.calendar.monthEmpty')}
          </p>
        ) : (
          <ul className='grid gap-2'>
            {agenda.map((deadline) => (
              <li key={deadline.id} className='rounded-lg border p-3 text-sm'>
                <div className='flex flex-wrap items-baseline justify-between gap-2'>
                  <Button
                    type='button'
                    variant='link'
                    className='h-auto p-0 font-medium'
                    onClick={() => onOpen(deadline)}
                  >
                    {deadline.title}
                  </Button>
                  <span className='text-muted-foreground tabular-nums'>
                    {formatDueAt(deadline.dueAt, locale)}
                  </span>
                </div>
                <p className='mt-1 text-muted-foreground'>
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
