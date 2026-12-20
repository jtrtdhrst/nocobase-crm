import { useTranslation } from '@nocobase/i18n/client';
import { cn } from 'cn';
import { CalendarPlus, Search } from 'lucide-react';
import type { ReactElement } from 'react';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import { Input } from '#components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { PRIORITY_TONES, TASK_PRIORITIES, type PlannerTask } from './model.js';

interface BacklogPanelProps {
  readonly tasks: readonly PlannerTask[];
  readonly search: string;
  readonly priority: string;
  readonly canSchedule: boolean;
  readonly onSearch: (value: string) => void;
  readonly onPriority: (value: string) => void;
  readonly onOpenTask: (task: PlannerTask) => void;
  readonly onScheduleTask: (task: PlannerTask) => void;
}

const ALL = 'all';

export function BacklogPanel({
  tasks,
  search,
  priority,
  canSchedule,
  onSearch,
  onPriority,
  onOpenTask,
  onScheduleTask,
}: BacklogPanelProps): ReactElement {
  const { t } = useTranslation();
  return (
    <aside className='flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-3 lg:w-72 lg:shrink-0'>
      <h2 className='text-sm font-semibold'>{t('crm.planner.backlog')}</h2>
      <div className='relative'>
        <Search
          aria-hidden='true'
          className='pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground'
        />
        <Input
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder={t('crm.planner.searchBacklog')}
          aria-label={t('crm.planner.searchBacklog')}
          className='pl-8'
        />
      </div>
      <Select
        value={priority}
        onValueChange={(next) => onPriority(String(next))}
      >
        <SelectTrigger aria-label={t('crm.planner.filterPriority')}>
          <SelectValue>
            {(selected: unknown) =>
              selected === ALL
                ? t('crm.planner.allPriorities')
                : t(`crm.priority.${String(selected)}`)
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t('crm.planner.allPriorities')}</SelectItem>
          {TASK_PRIORITIES.map((value) => (
            <SelectItem key={value} value={value}>
              {t(`crm.priority.${value}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ul
        className='flex max-h-[40vh] flex-col gap-2 overflow-y-auto lg:max-h-[62vh]'
        data-testid='planner-backlog'
      >
        {tasks.length === 0 ? (
          <li className='text-sm text-muted-foreground'>
            {t('crm.planner.backlogEmpty')}
          </li>
        ) : null}
        {tasks.map((task) => (
          <li
            key={task.id}
            draggable={canSchedule}
            onDragStart={(event) => {
              if (!canSchedule) return;
              event.dataTransfer.setData('application/x-planner-task', task.id);
              event.dataTransfer.effectAllowed = 'move';
            }}
            className={cn(
              'flex min-w-0 items-center gap-1 rounded-md border border-border bg-background p-1',
              canSchedule && 'cursor-grab',
            )}
            data-testid={`planner-backlog-item-${task.id}`}
          >
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='h-auto min-w-0 flex-1 flex-col items-start gap-0.5 px-1 py-1 text-left whitespace-normal'
              onClick={() => onOpenTask(task)}
            >
              <span className='w-full truncate text-sm font-medium'>
                {task.subject}
              </span>
              <span className='flex flex-wrap items-center gap-1'>
                <StatusBadge tone={PRIORITY_TONES[task.priority] ?? 'neutral'}>
                  {t(`crm.priority.${task.priority}`)}
                </StatusBadge>
                {task.timeEstimateMinutes ? (
                  <span className='text-xs text-muted-foreground'>
                    {t('crm.planner.minutesShort', {
                      count: task.timeEstimateMinutes,
                    })}
                  </span>
                ) : null}
              </span>
            </Button>
            {canSchedule ? (
              <Button
                type='button'
                variant='outline'
                size='icon-sm'
                aria-label={t('crm.planner.scheduleTask')}
                title={t('crm.planner.scheduleTask')}
                data-testid={`planner-schedule-${task.id}`}
                onClick={() => onScheduleTask(task)}
              >
                <CalendarPlus />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </aside>
  );
}
