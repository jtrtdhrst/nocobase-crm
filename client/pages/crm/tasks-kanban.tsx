import { useTranslation } from '@nocobase/i18n/client';
import { useState, type DragEvent, type ReactElement } from 'react';

import { Card, CardContent } from '#components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { StatusBadge } from '#components/status-badge';

import { CRM_TASK_STATUSES, type CrmTask } from './model.js';
import { CrmRowActionButtons } from './shared.js';

const STATUS_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  open: 'info',
  in_progress: 'warning',
  done: 'success',
  cancelled: 'neutral',
};

export interface TasksKanbanProps {
  readonly rows: readonly CrmTask[];
  readonly loading: boolean;
  readonly companyNames: ReadonlyMap<string, string>;
  readonly movingId: string | null;
  readonly canMove: boolean;
  readonly onMove: (task: CrmTask, status: string) => void;
  readonly onView: (task: CrmTask) => void;
  readonly onEdit: (task: CrmTask) => void;
}

export function TasksKanban({
  rows,
  loading,
  companyNames,
  movingId,
  canMove,
  onMove,
  onView,
  onEdit,
}: TasksKanbanProps): ReactElement {
  const { t } = useTranslation();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<string | null>(null);

  const startDrag = (event: DragEvent, id: string): void => {
    setDraggedId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  };

  const dropOnStatus = (event: DragEvent, status: string): void => {
    event.preventDefault();
    setOverStatus(null);
    const id = event.dataTransfer.getData('text/plain') || draggedId;
    setDraggedId(null);
    const task = rows.find((row) => row.id === id);
    if (task && task.status !== status && canMove) onMove(task, status);
  };

  return (
    <div
      className='flex min-w-0 gap-3 overflow-x-auto pb-2'
      data-testid='tasks-kanban'
    >
      {CRM_TASK_STATUSES.map((status) => {
        const cards = rows.filter((row) => row.status === status);
        const isOver = overStatus === status && draggedId !== null;
        return (
          <section
            key={status}
            aria-label={t(`crm.status.${status}`)}
            className={`flex w-64 shrink-0 flex-col gap-2 rounded-lg border bg-muted/40 p-2${isOver ? ' ring-2 ring-ring' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setOverStatus(status);
            }}
            onDragLeave={() =>
              setOverStatus((current) => (current === status ? null : current))
            }
            onDrop={(event) => dropOnStatus(event, status)}
          >
            <h3 className='flex items-center justify-between gap-2 px-1 text-sm font-medium'>
              <span>{t(`crm.status.${status}`)}</span>
              <StatusBadge tone={STATUS_TONES[status] ?? 'neutral'}>
                {cards.length}
              </StatusBadge>
            </h3>
            {loading && cards.length === 0 ? null : cards.length === 0 ? (
              <p className='px-1 py-2 text-sm text-muted-foreground'>
                {t('crm.tasks.kanbanEmpty')}
              </p>
            ) : null}
            {cards.map((task) => (
              <Card
                key={task.id}
                draggable={canMove && movingId !== task.id}
                onDragStart={(event) => startDrag(event, task.id)}
                onDragEnd={() => {
                  setDraggedId(null);
                  setOverStatus(null);
                }}
                data-task-id={task.id}
                data-status={status}
                className={
                  canMove && movingId !== task.id
                    ? 'cursor-grab active:cursor-grabbing'
                    : undefined
                }
              >
                <CardContent className='space-y-3 pt-3'>
                  <div className='flex items-start justify-between gap-2'>
                    <p
                      className='min-w-0 flex-1 truncate font-medium'
                      title={task.subject}
                    >
                      {task.subject}
                    </p>
                    <CrmRowActionButtons
                      onView={() => onView(task)}
                      onEdit={() => onEdit(task)}
                    />
                  </div>
                  <div className='space-y-1 text-sm text-muted-foreground'>
                    <p
                      className='truncate'
                      title={
                        task.companyId
                          ? companyNames.get(task.companyId)
                          : undefined
                      }
                    >
                      {task.companyId
                        ? (companyNames.get(task.companyId) ?? '—')
                        : '—'}
                    </p>
                    <p>{task.dueAt ? task.dueAt.slice(0, 10) : '—'}</p>
                  </div>
                  <StatusBadge tone='neutral'>
                    {t(`crm.tasks.activityTypes.${task.activityType ?? 'task'}`)}
                  </StatusBadge>
                  <Select
                    value={status}
                    disabled={!canMove || movingId === task.id}
                    onValueChange={(next) => {
                      if (typeof next === 'string' && next !== status) {
                        onMove(task, next);
                      }
                    }}
                  >
                    <SelectTrigger
                      aria-label={`${t('crm.tasks.status')}: ${task.subject}`}
                      className='w-full'
                      data-testid={`task-status-${task.id}`}
                    >
                      <SelectValue>
                        {(selected: unknown) =>
                          typeof selected === 'string'
                            ? t(`crm.status.${selected}`)
                            : ''
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {CRM_TASK_STATUSES.map((option) => (
                        <SelectItem key={option} value={option}>
                          {t(`crm.status.${option}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CardContent>
              </Card>
            ))}
          </section>
        );
      })}
    </div>
  );
}
