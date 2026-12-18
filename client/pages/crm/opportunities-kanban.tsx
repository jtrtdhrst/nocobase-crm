import { useTranslation } from '@nocobase/i18n/client';
import { CalendarDays, Clock3, GripVertical, Inbox } from 'lucide-react';
import { useState, type DragEvent, type ReactElement } from 'react';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { statusToneClasses } from '#components/status-tone';
import { Button } from '#components/ui/button';
import { Card, CardContent } from '#components/ui/card';
import { Empty, EmptyMedia, EmptyTitle } from '#components/ui/empty';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Skeleton } from '#components/ui/skeleton';
import {
  FINAL_STAGES,
  OPPORTUNITY_STAGES,
  parseDateOnly,
  transitionsForStageMove,
  type CrmOpportunity,
  type CrmTask,
} from './model.js';
import {
  closeDateState,
  formatMoney,
  getOpportunityActivitySummary,
  sortOpportunitiesByActivity,
  stageCurrencyTotals,
} from './opportunity-board-utils.js';
import { opportunityStageVisual } from './opportunity-stage.js';

export interface OpportunitiesKanbanProps {
  readonly rows: readonly CrmOpportunity[];
  readonly loading: boolean;
  readonly companyNames: ReadonlyMap<string, string>;
  readonly movingId: string | null;
  readonly tasksByOpportunity: ReadonlyMap<string, readonly CrmTask[]>;
  readonly showTaskSummary: boolean;
  readonly canMarkWon: boolean;
  readonly canMarkLost: boolean;
  readonly canDelete: boolean;
  readonly onMove: (opportunity: CrmOpportunity, targetStage: string) => void;
  readonly onWin: (opportunity: CrmOpportunity) => void;
  readonly onLose: (opportunity: CrmOpportunity) => void;
  readonly onDelete: (opportunity: CrmOpportunity) => void;
  readonly onView: (opportunity: CrmOpportunity) => void;
}

/** The stage after this one, while a deal can still move forward. */
function nextStage(stage: string): string | null {
  if (FINAL_STAGES.has(stage)) return null;
  const index = OPPORTUNITY_STAGES.indexOf(stage as never);
  return index >= 0 && index < OPPORTUNITY_STAGES.length - 1
    ? (OPPORTUNITY_STAGES[index + 1] ?? null)
    : null;
}

export function OpportunitiesKanban({
  rows,
  loading,
  companyNames,
  movingId,
  tasksByOpportunity,
  showTaskSummary,
  canMarkWon,
  canMarkLost,
  canDelete,
  onMove,
  onWin,
  onLose,
  onDelete,
  onView,
}: OpportunitiesKanbanProps): ReactElement {
  const { t, i18n } = useTranslation();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);

  const startDrag = (event: DragEvent, id: string): void => {
    setDraggedId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  };

  const dropOnStage = (event: DragEvent, stage: string): void => {
    event.preventDefault();
    setOverStage(null);
    const id = event.dataTransfer.getData('text/plain') || draggedId;
    setDraggedId(null);
    const opportunity = rows.find((row) => row.id === id);
    if (opportunity && opportunity.stage !== stage) {
      onMove(opportunity, stage);
    }
  };

  return (
    <div
      className='flex min-w-0 gap-3 overflow-x-auto pb-5'
      data-testid='opportunities-kanban'
    >
      {OPPORTUNITY_STAGES.map((stage) => {
        const cards = sortOpportunitiesByActivity(
          rows.filter((row) => row.stage === stage),
          tasksByOpportunity,
        );
        const totals = stageCurrencyTotals(cards, i18n.language);
        const isOver = overStage === stage && draggedId !== null;
        const visual = opportunityStageVisual(stage);
        return (
          <section
            key={stage}
            aria-label={t(`crm.stage.${stage}`)}
            className={`flex w-72 shrink-0 flex-col gap-3 rounded-xl border border-border/65 bg-muted/40 p-3 transition-colors ${isOver ? 'border-primary/60 bg-primary/5 ring-2 ring-primary/15' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setOverStage(stage);
            }}
            onDragLeave={(event) => {
              // Moving over a child fires dragleave on the column too; keep the highlight until the pointer leaves the column.
              if (
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              )
                return;
              setOverStage((current) => (current === stage ? null : current));
            }}
            onDrop={(event) => dropOnStage(event, stage)}
          >
            <header className='space-y-2 px-0.5'>
              <div className='flex items-center justify-between gap-2'>
                <h3 className='flex min-w-0 items-center gap-2 text-sm font-semibold'>
                  <span
                    aria-hidden='true'
                    className={`size-2.5 shrink-0 rounded-full ${visual.accent}`}
                  />
                  <span className='truncate'>{t(`crm.stage.${stage}`)}</span>
                </h3>
                <span
                  className='rounded-md border bg-background px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground'
                  data-testid={`stage-count-${stage}`}
                >
                  {cards.length}
                </span>
              </div>
              <div
                className='min-h-4 text-xs leading-5 tabular-nums text-muted-foreground'
                data-testid={`stage-total-${stage}`}
              >
                {totals.length
                  ? totals.join(' · ')
                  : t('crm.opportunities.noStageValue')}
              </div>
            </header>
            <div className='flex min-h-16 flex-col gap-2.5'>
              {loading && cards.length === 0 ? (
                <>
                  <Skeleton className='h-28 w-full rounded-xl' />
                  <Skeleton className='h-24 w-full rounded-xl' />
                </>
              ) : cards.length === 0 ? (
                <Empty className='gap-2 border border-dashed border-border/75 bg-background/50 px-3 py-5'>
                  <EmptyMedia className='mb-0 size-6 rounded-md bg-muted text-muted-foreground'>
                    <Inbox aria-hidden='true' className='size-3.5' />
                  </EmptyMedia>
                  <EmptyTitle className='text-xs font-normal text-muted-foreground'>
                    {t('crm.opportunities.kanbanEmpty')}
                  </EmptyTitle>
                </Empty>
              ) : null}
              {cards.map((opportunity) => {
                const dueDate = parseDateOnly(opportunity.expectedCloseDate);
                const dateState = closeDateState(opportunity);
                const isOverdue = dateState === 'overdue';
                const isToday = dateState === 'today';
                const activity = getOpportunityActivitySummary(
                  tasksByOpportunity.get(opportunity.id) ?? [],
                );
                const dateLabel = dueDate
                  ? new Intl.DateTimeFormat(i18n.language, {
                      dateStyle: 'medium',
                    }).format(dueDate)
                  : null;
                const targetStage = nextStage(stage);
                return (
                  <Card
                    key={opportunity.id}
                    draggable={movingId !== opportunity.id}
                    onDragStart={(event) => startDrag(event, opportunity.id)}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setOverStage(null);
                    }}
                    data-opportunity-id={opportunity.id}
                    data-stage={stage}
                    className='group relative gap-0 cursor-grab overflow-hidden rounded-xl border border-border/80 bg-card py-0 shadow-xs transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md active:cursor-grabbing motion-reduce:transform-none'
                  >
                    <span
                      className={`absolute inset-x-0 top-0 h-0.5 ${visual.accent}`}
                      aria-hidden='true'
                    />
                    <CardContent className='space-y-3 p-3.5'>
                      <div className='flex min-w-0 items-start gap-2'>
                        <Button
                          type='button'
                          variant='ghost'
                          onClick={() => onView(opportunity)}
                          className='h-auto min-h-0 min-w-0 flex-1 justify-start bg-transparent p-0 text-left text-sm font-semibold leading-5 whitespace-normal break-words hover:bg-transparent hover:text-primary hover:underline'
                          title={opportunity.title}
                        >
                          {opportunity.title}
                        </Button>
                        <div className='flex shrink-0 items-center gap-1'>
                          <RowActions
                            label={t('crm.actionsFor', {
                              subject: opportunity.title,
                            })}
                            actions={[
                              {
                                key: 'view',
                                label: t('crm.view'),
                                onClick: () => onView(opportunity),
                              },
                              targetStage
                                ? {
                                    key: 'advance',
                                    label: t('crm.opportunities.advanceTo', {
                                      stage: t(`crm.stage.${targetStage}`),
                                    }),
                                    onClick: () =>
                                      onMove(opportunity, targetStage),
                                  }
                                : null,
                              canMarkWon && stage === 'negotiation'
                                ? {
                                    key: 'win',
                                    label: t('crm.opportunities.markWon'),
                                    onClick: () => onWin(opportunity),
                                  }
                                : null,
                              canMarkLost
                                ? {
                                    key: 'lose',
                                    label: t('crm.opportunities.lose'),
                                    destructive: true,
                                    onClick: () => onLose(opportunity),
                                  }
                                : null,
                              canDelete
                                ? {
                                    key: 'delete',
                                    label: t('crm.opportunities.delete'),
                                    destructive: true,
                                    onClick: () => onDelete(opportunity),
                                  }
                                : null,
                            ]}
                          />
                          <GripVertical
                            className='mt-0.5 size-4 shrink-0 text-muted-foreground/35'
                            aria-hidden='true'
                          />
                        </div>
                      </div>
                      <p
                        className='truncate text-xs text-muted-foreground'
                        title={
                          opportunity.companyId
                            ? (companyNames.get(opportunity.companyId) ??
                              undefined)
                            : undefined
                        }
                      >
                        {opportunity.companyId
                          ? (companyNames.get(opportunity.companyId) ?? '—')
                          : '—'}
                      </p>
                      {showTaskSummary ? (
                        <div
                          className='flex min-w-0 items-start gap-1.5 text-xs'
                          data-testid={`opportunity-activity-${opportunity.id}`}
                        >
                          <CalendarDays className='mt-0.5 size-3 shrink-0 text-muted-foreground' aria-hidden='true' />
                          {activity.kind === 'scheduled' && activity.task ? (
                            <span className={activity.overdue ? 'min-w-0 break-words text-destructive' : activity.today ? 'min-w-0 break-words text-[var(--status-warning)]' : 'min-w-0 break-words text-muted-foreground'}>
                              {activity.overdue
                                ? t('crm.opportunities.activityOverdue')
                                : activity.today
                                  ? t('crm.opportunities.activityToday')
                                  : t('crm.opportunities.activityUpcoming')}
                              {': '}
                              {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(activity.task.dueAt!))}
                              {' · '}
                              {activity.task.subject}
                            </span>
                          ) : activity.kind === 'unscheduled' && activity.task ? (
                            <span className='min-w-0 break-words text-[var(--status-warning)]'>
                              {t('crm.opportunities.activityNotScheduled', { subject: activity.task.subject })}
                            </span>
                          ) : (
                            <span className='min-w-0 break-words text-muted-foreground'>
                              {t('crm.opportunities.activityNone')}
                            </span>
                          )}
                          {activity.activeCount > 1 ? (
                            <span className='shrink-0 text-muted-foreground'>
                              +{activity.activeCount - 1}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                      <div className='flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5'>
                        <span className='text-sm font-semibold tabular-nums'>
                          {typeof opportunity.amountCents === 'number' &&
                          opportunity.currency
                            ? formatMoney(
                                opportunity.amountCents,
                                opportunity.currency,
                                i18n.language,
                              )
                            : '—'}
                        </span>
                        {dateLabel ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ${
                              isOverdue || isToday
                                ? statusToneClasses.warning
                                : 'bg-muted text-muted-foreground'
                            }`}
                            title={
                              isOverdue
                                ? t('crm.opportunities.closeOverdue')
                                : t('crm.opportunities.expectedCloseDate')
                            }
                          >
                            {isOverdue ? (
                              <Clock3 className='size-3' aria-hidden='true' />
                            ) : (
                              <CalendarDays
                                className='size-3'
                                aria-hidden='true'
                              />
                            )}
                            {dateLabel}
                          </span>
                        ) : null}
                      </div>
                      <div className='flex items-center justify-between gap-2 border-t border-border/70 pt-2.5'>
                        <StatusBadge tone={visual.tone}>
                          {t(`crm.stage.${stage}`)}
                        </StatusBadge>
                        <Select
                          value={stage}
                          disabled={movingId === opportunity.id}
                          onValueChange={(next) => {
                            if (typeof next === 'string' && next !== stage) {
                              onMove(opportunity, next);
                            }
                          }}
                        >
                          <SelectTrigger
                            aria-label={t('crm.opportunities.stageFor', {
                              subject: opportunity.title,
                            })}
                            className='h-7 w-auto min-w-28 rounded-md border-border/70 bg-muted/40 text-xs shadow-none'
                            data-testid={`stage-select-${opportunity.id}`}
                          >
                            <SelectValue>
                              {(selected: unknown) =>
                                typeof selected === 'string'
                                  ? t(`crm.stage.${selected}`)
                                  : ''
                              }
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {/* Only the moves the lifecycle allows: no backward step, no way out of won or lost. */}
                            {OPPORTUNITY_STAGES.filter(
                              (option) =>
                                option === stage ||
                                transitionsForStageMove(stage, option) !== null,
                            ).map((option) => (
                              <SelectItem key={option} value={option}>
                                {t(`crm.stage.${option}`)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
