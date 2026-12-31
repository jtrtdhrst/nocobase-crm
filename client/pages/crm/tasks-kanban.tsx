import { useTranslation } from '@nocobase/i18n/client';
import { useState, type DragEvent, type ReactElement } from 'react';

import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import { Card, CardContent } from '#components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';

import { CRM_TASK_STATUSES, type CrmTask } from './model.js';
import { CrmRowActionButtons } from './shared.js';
import {
  formatTaskDueAt,
  isTaskOverdue,
  taskActivityType,
  taskStatusTone,
} from './task-utils.js';

export interface TasksKanbanProps {
  readonly rows: readonly CrmTask[];
  readonly loading: boolean;
  readonly companyNames: ReadonlyMap<string, string>;
  readonly projectNames?: ReadonlyMap<string, string>;
  readonly movingId: string | null;
  readonly canMove: boolean;
  readonly canEdit?: boolean;
  readonly onMove: (task: CrmTask, status: string) => void;
  readonly onView: (task: CrmTask) => void;
  readonly onEdit: (task: CrmTask) => void;
}

export function TasksKanban({
  rows,
  loading,
  companyNames,
  projectNames,
  movingId,
  canMove,
  canEdit = true,
  onMove,
  onView,
  onEdit,
}: TasksKanbanProps): ReactElement {
  const { t, i18n } = useTranslation();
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
      className='flex min-w-0 flex-col gap-3 sm:flex-row sm:overflow-x-auto sm:pb-2'
      data-testid='tasks-kanban'
    >
      {CRM_TASK_STATUSES.map((status) => {
        const cards = rows.filter((row) => row.status === status);
        const isOver = overStatus === status && draggedId !== null;
        return (
          <section
            key={status}
            aria-label={t(`crm.status.${status}`)}
            className={`flex min-w-0 flex-col gap-2 rounded-lg border bg-muted/40 p-2 sm:w-64 sm:shrink-0${isOver ? ' ring-2 ring-ring' : ''}`}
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
              <StatusBadge tone={taskStatusTone(status)}>
                {cards.length}
              </StatusBadge>
            </h3>
            {loading && cards.length === 0 ? null : cards.length === 0 ? (
              <p className='px-1 py-2 text-sm text-muted-foreground'>
                {t('crm.tasks.kanbanEmpty')}
              </p>
            ) : null}
            {cards.map((task) => {
              const due = formatTaskDueAt(task.dueAt, i18n.language);
              const overdue = isTaskOverdue(task);
              const company = task.companyId
                ? companyNames.get(task.companyId)
                : undefined;
              const project = task.projectId
                ? projectNames?.get(task.projectId)
                : undefined;
              return (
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
                  <CardContent className='space-y-3 px-3'>
                    <div className='flex min-w-0 items-start justify-between gap-1'>
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        className='h-auto min-w-0 flex-1 justify-start px-0 text-left font-medium whitespace-normal text-foreground transition-none hover:bg-transparent'
                        onClick={() => onView(task)}
                      >
                        {task.subject}
                      </Button>
                      <CrmRowActionButtons
                        onView={() => onView(task)}
                        onEdit={() => onEdit(task)}
                        canEdit={canEdit}
                      />
                    </div>
                    <div className='space-y-1 text-sm text-muted-foreground'>
                      <p className='truncate' title={company}>
                        {company ?? '—'}
                      </p>
                      {project ? (
                        <p className='truncate' title={project}>
                          {project}
                        </p>
                      ) : null}
                      <p
                        className={
                          overdue ? 'text-(--status-warning)' : undefined
                        }
                      >
                        {due ?? '—'}
                        {overdue ? (
                          <span className='sr-only'>
                            {' '}
                            {t('crm.tasks.overdue')}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <StatusBadge tone='neutral'>
                      {t(`crm.tasks.activityTypes.${taskActivityType(task)}`, {
                        defaultValue: task.activityType ?? 'task',
                      })}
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
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
