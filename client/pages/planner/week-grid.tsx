import { useTranslation } from '@nocobase/i18n/client';
import { cn } from 'cn';
import { useEffect, useRef, type ReactElement } from 'react';
import { Button } from '#components/ui/button';
import type { PlannerBlock, PlannerTask } from './model.js';
import {
  HOUR_HEIGHT,
  MIN_BLOCK_MINUTES,
  SNAP_MINUTES,
  addDays,
  dayKey,
  dayLabel,
  durationMinutes,
  formatHour,
  formatTime,
  minutesSinceMidnight,
  sameDay,
  snapMinutes,
  weekdayLabel,
  weekDays,
} from './week.js';

const PX_PER_MINUTE = HOUR_HEIGHT / 60;
const MIN_BLOCK_MS = MIN_BLOCK_MINUTES * 60_000;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

interface WeekGridProps {
  readonly weekStart: Date;
  readonly locale: string;
  readonly now: Date;
  readonly blocks: readonly PlannerBlock[];
  readonly taskById: ReadonlyMap<string, PlannerTask>;
  readonly canCreate: boolean;
  readonly canSchedule: boolean;
  readonly onCreateAt: (start: Date) => void;
  readonly onOpenBlock: (block: PlannerBlock) => void;
  readonly onDropTask: (taskId: string, start: Date) => void;
  readonly onMoveBlock: (block: PlannerBlock, start: Date) => void;
  readonly onResizeBlock: (block: PlannerBlock, start: Date, end: Date) => void;
}

function minutesOfDay(date: Date): number {
  return minutesSinceMidnight(date);
}
export function WeekGrid({
  weekStart,
  locale,
  now,
  blocks,
  taskById,
  canCreate,
  canSchedule,
  onCreateAt,
  onOpenBlock,
  onDropTask,
  onMoveBlock,
  onResizeBlock,
}: WeekGridProps): ReactElement {
  const { t } = useTranslation();
  const days = weekDays(weekStart);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 7 * HOUR_HEIGHT;
  }, []);

  const applyResize = (
    block: PlannerBlock,
    edge: 'start' | 'end',
    deltaMinutes: number,
  ): void => {
    if (deltaMinutes === 0) return;
    const originalStart = new Date(block.startAt);
    const originalEnd = new Date(block.endAt);
    if (edge === 'start') {
      const nextStart = new Date(
        originalStart.getTime() + deltaMinutes * 60_000,
      );
      if (originalEnd.getTime() - nextStart.getTime() < MIN_BLOCK_MS) return;
      onResizeBlock(block, nextStart, originalEnd);
    } else {
      const nextEnd = new Date(originalEnd.getTime() + deltaMinutes * 60_000);
      if (nextEnd.getTime() - originalStart.getTime() < MIN_BLOCK_MS) return;
      onResizeBlock(block, originalStart, nextEnd);
    }
  };

  const startResize = (
    event: React.PointerEvent<HTMLButtonElement>,
    block: PlannerBlock,
    edge: 'start' | 'end',
  ): void => {
    event.preventDefault();
    event.stopPropagation();
    const originY = event.clientY;
    const onPointerUp = (upEvent: PointerEvent): void => {
      window.removeEventListener('pointerup', onPointerUp);
      applyResize(
        block,
        edge,
        snapMinutes((upEvent.clientY - originY) / PX_PER_MINUTE),
      );
    };
    window.addEventListener('pointerup', onPointerUp);
  };

  const resizeKeys = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    block: PlannerBlock,
    edge: 'start' | 'end',
  ): void => {
    const delta =
      event.key === 'ArrowDown'
        ? SNAP_MINUTES
        : event.key === 'ArrowUp'
          ? -SNAP_MINUTES
          : 0;
    if (delta === 0) return;
    event.preventDefault();
    applyResize(block, edge, delta);
  };

  return (
    <div className='rounded-lg border border-border bg-card'>
      {/* A phone keeps a readable day width and scrolls the week inside the
          card; the page itself never scrolls sideways. */}
      <div className='overflow-x-auto'>
        <div className='min-w-[36rem] sm:min-w-0'>
          <div className='grid grid-cols-[2.5rem_repeat(7,minmax(0,1fr))] border-b border-border sm:grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]'>
            <div aria-hidden='true' />
            {days.map((day) => (
              <div
                key={dayKey(day)}
                className={cn(
                  'min-w-0 border-l border-border px-1 py-2 text-center',
                  sameDay(day, now) && 'bg-accent/40',
                )}
              >
                <div className='truncate text-xs text-muted-foreground'>
                  {weekdayLabel(day, locale)}
                </div>
                <div className='truncate text-sm font-medium'>
                  {dayLabel(day, locale)}
                </div>
              </div>
            ))}
          </div>
          <div
            ref={scrollRef}
            className='max-h-[60vh] overflow-y-auto'
            data-testid='planner-grid-scroll'
          >
            <div className='grid grid-cols-[2.5rem_repeat(7,minmax(0,1fr))] sm:grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]'>
              <div aria-hidden='true' className='relative'>
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    className='relative border-t border-transparent text-right'
                    style={{ height: HOUR_HEIGHT }}
                  >
                    <span className='absolute -top-2 right-1 text-xs text-muted-foreground'>
                      {formatHour(hour, locale)}
                    </span>
                  </div>
                ))}
              </div>
              {days.map((day) => {
                const dayStart = new Date(day);
                dayStart.setHours(0, 0, 0, 0);
                const dayEnd = addDays(dayStart, 1);
                const dayBlocks = blocks.filter(
                  (block) =>
                    Date.parse(block.startAt) < dayEnd.getTime() &&
                    Date.parse(block.endAt) > dayStart.getTime(),
                );
                const isToday = sameDay(day, now);
                return (
                  <div
                    key={dayKey(day)}
                    className={cn(
                      'relative min-w-0 border-l border-border',
                      isToday && 'bg-accent/20',
                    )}
                    style={{ height: HOUR_HEIGHT * 24 }}
                    data-testid={`planner-day-${dayKey(day)}`}
                    onDragOver={(event) => {
                      if (!canSchedule) return;
                      if (
                        event.dataTransfer.types.includes(
                          'application/x-planner-task',
                        ) ||
                        event.dataTransfer.types.includes(
                          'application/x-planner-block',
                        )
                      ) {
                        event.preventDefault();
                      }
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (!canSchedule) return;
                      const rect = event.currentTarget.getBoundingClientRect();
                      const minutes = snapMinutes(
                        (event.clientY - rect.top) / PX_PER_MINUTE,
                      );
                      const start = new Date(dayStart);
                      start.setMinutes(minutes);
                      const taskId = event.dataTransfer.getData(
                        'application/x-planner-task',
                      );
                      const blockId = event.dataTransfer.getData(
                        'application/x-planner-block',
                      );
                      if (taskId) {
                        onDropTask(taskId, start);
                      } else if (blockId) {
                        const block = blocks.find((row) => row.id === blockId);
                        if (block) onMoveBlock(block, start);
                      }
                    }}
                  >
                    {HOURS.map((hour) => (
                      <Button
                        key={hour}
                        type='button'
                        variant='ghost'
                        tabIndex={-1}
                        disabled={!canCreate}
                        aria-label={t('crm.planner.createAt', {
                          time: formatTime(
                            new Date(
                              day.getFullYear(),
                              day.getMonth(),
                              day.getDate(),
                              hour,
                            ),
                            locale,
                          ),
                        })}
                        className='block h-14 w-full rounded-none border-t border-border/60 p-0 hover:bg-accent/50'
                        style={{ height: HOUR_HEIGHT }}
                        data-testid={`planner-slot-${dayKey(day)}-${hour}`}
                        onClick={() => {
                          const start = new Date(dayStart);
                          start.setHours(hour);
                          onCreateAt(start);
                        }}
                      />
                    ))}
                    {isToday ? (
                      <div
                        aria-hidden='true'
                        className='pointer-events-none absolute inset-x-0 z-10 border-t border-destructive'
                        style={{ top: minutesOfDay(now) * PX_PER_MINUTE }}
                      >
                        <span className='absolute -top-1 -left-1 size-2 rounded-full bg-destructive' />
                      </div>
                    ) : null}
                    {dayBlocks.map((block) => {
                      const start = new Date(block.startAt);
                      const end = new Date(block.endAt);
                      const visibleStart = start < dayStart ? dayStart : start;
                      const visibleEnd = end > dayEnd ? dayEnd : end;
                      const top = minutesOfDay(visibleStart) * PX_PER_MINUTE;
                      const height = Math.max(
                        18,
                        durationMinutes(
                          visibleStart.toISOString(),
                          visibleEnd.toISOString(),
                        ) * PX_PER_MINUTE,
                      );
                      const task = taskById.get(block.taskId);
                      return (
                        <div
                          key={block.id}
                          className='absolute inset-x-0.5 z-20'
                          style={{ top, height }}
                        >
                          <Button
                            type='button'
                            variant='secondary'
                            size='xs'
                            draggable={canSchedule}
                            className='size-full justify-start overflow-hidden rounded-md border border-border px-1 py-0 text-left'
                            data-testid={`planner-block-${block.id}`}
                            title={`${task?.subject ?? ''} ${formatTime(start, locale)}–${formatTime(end, locale)}`.trim()}
                            onDragStart={(event) => {
                              if (!canSchedule) return;
                              event.dataTransfer.setData(
                                'application/x-planner-block',
                                block.id,
                              );
                              event.dataTransfer.effectAllowed = 'move';
                            }}
                            onClick={() => onOpenBlock(block)}
                          >
                            <span className='truncate text-xs font-medium'>
                              {task?.subject ?? t('crm.planner.untitledTask')}
                            </span>
                            <span className='truncate text-xs text-muted-foreground'>
                              {formatTime(start, locale)}–
                              {formatTime(end, locale)}
                            </span>
                          </Button>
                          <Button
                            type='button'
                            variant='ghost'
                            size='xs'
                            aria-label={t('crm.planner.resizeStart')}
                            disabled={!canSchedule}
                            className='absolute inset-x-0 top-0 h-2 cursor-ns-resize rounded-none p-0 opacity-0 hover:opacity-100 focus-visible:opacity-100'
                            data-testid={`planner-resize-start-${block.id}`}
                            onPointerDown={(event) =>
                              startResize(event, block, 'start')
                            }
                            onKeyDown={(event) =>
                              resizeKeys(event, block, 'start')
                            }
                          />
                          <Button
                            type='button'
                            variant='ghost'
                            size='xs'
                            aria-label={t('crm.planner.resizeEnd')}
                            disabled={!canSchedule}
                            className='absolute inset-x-0 bottom-0 h-2 cursor-ns-resize rounded-none p-0 opacity-0 hover:opacity-100 focus-visible:opacity-100'
                            data-testid={`planner-resize-end-${block.id}`}
                            onPointerDown={(event) =>
                              startResize(event, block, 'end')
                            }
                            onKeyDown={(event) =>
                              resizeKeys(event, block, 'end')
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
