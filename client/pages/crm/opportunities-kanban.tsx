import { useTranslation } from '@nocobase/i18n/client';
import {
  ArrowRight,
  CalendarDays,
  Clock3,
  GripVertical,
  Inbox,
} from 'lucide-react';
import { useState, type DragEvent, type ReactElement } from 'react';
import { RowActions } from '#components/row-actions';
import { statusToneClasses } from '#components/status-tone';
import { Button } from '#components/ui/button';
import { Card, CardContent } from '#components/ui/card';
import { Empty, EmptyMedia, EmptyTitle } from '#components/ui/empty';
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
  OpportunityActivityIndicator,
  type ActivityAccess,
} from './opportunity-activity-indicator.js';
import {
  closeDateState,
  formatMoney,
  sortOpportunitiesByActivity,
  stageCurrencyTotals,
} from './opportunity-board-utils.js';
import { opportunityStageVisual } from './opportunity-stage.js';

export interface OpportunitiesKanbanProps {
  readonly rows: readonly CrmOpportunity[];
  readonly loading: boolean;
  readonly companyNames: ReadonlyMap<string, string>;
  readonly contactNames: ReadonlyMap<string, string>;
  readonly movingId: string | null;
  readonly tasksByOpportunity: ReadonlyMap<string, readonly CrmTask[]>;
  readonly activityAccess: ActivityAccess;
  readonly canCreateActivity: boolean;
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
  contactNames,
  movingId,
  tasksByOpportunity,
  activityAccess,
  canCreateActivity,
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
  const dragged = draggedId
    ? (rows.find((row) => row.id === draggedId) ?? null)
    : null;
  /** A column accepts a card only when the lifecycle has that move. */
  const canDropOn = (stage: string): boolean =>
    dragged ? transitionsForStageMove(dragged.stage, stage) !== null : false;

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
    if (
      opportunity &&
      opportunity.stage !== stage &&
      transitionsForStageMove(opportunity.stage, stage) !== null
    ) {
      onMove(opportunity, stage);
    }
  };

  return (
    <>
      {/* The drag gesture has a keyboard equivalent: the advance button on every card. */}
      <p id='opportunities-kanban-hint' className='sr-only'>
        {t('crm.opportunities.kanbanHint')}
      </p>
      <div
        className='flex min-w-0 gap-3 overflow-x-auto pb-5'
        data-testid='opportunities-kanban'
        aria-describedby='opportunities-kanban-hint'
      >
        {OPPORTUNITY_STAGES.map((stage) => {
          const cards = sortOpportunitiesByActivity(
            rows.filter((row) => row.stage === stage),
            tasksByOpportunity,
          );
          const totals = stageCurrencyTotals(cards, i18n.language);
          const isOver = overStage === stage && dragged !== null;
          const isDimmed =
            dragged !== null && dragged.stage !== stage && !canDropOn(stage);
          const visual = opportunityStageVisual(stage);
          return (
            <section
              key={stage}
              aria-label={t(`crm.stage.${stage}`)}
              className={`flex w-72 shrink-0 flex-col gap-3 rounded-xl border border-border/65 bg-muted/40 p-3 transition-colors ${isOver ? 'border-primary/60 bg-primary/5 ring-2 ring-primary/15' : ''} ${isDimmed ? 'opacity-60' : ''}`}
              onDragOver={(event) => {
                if (!canDropOn(stage)) return;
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
                  const clientName = opportunity.companyId
                    ? companyNames.get(opportunity.companyId)
                    : opportunity.contactId
                      ? contactNames.get(opportunity.contactId)
                      : undefined;
                  const dueDate = parseDateOnly(opportunity.expectedCloseDate);
                  const dateState = closeDateState(opportunity);
                  const isOverdue = dateState === 'overdue';
                  const isToday = dateState === 'today';
                  const activities =
                    tasksByOpportunity.get(opportunity.id) ?? [];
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
                          <OpportunityActivityIndicator
                            activities={activities}
                            access={activityAccess}
                            canCreate={canCreateActivity}
                            onAddActivity={() => onView(opportunity)}
                          />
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
                          title={clientName ?? undefined}
                        >
                          {clientName ?? '—'}
                        </p>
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
                          <div className='flex items-center gap-1'>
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
                                  <Clock3
                                    className='size-3'
                                    aria-hidden='true'
                                  />
                                ) : (
                                  <CalendarDays
                                    className='size-3'
                                    aria-hidden='true'
                                  />
                                )}
                                {dateLabel}
                              </span>
                            ) : null}
                            {targetStage ? (
                              // The keyboard alternative to dragging: one advance action per card.
                              <Button
                                type='button'
                                size='icon-sm'
                                variant='outline'
                                aria-label={t('crm.opportunities.advanceTo', {
                                  stage: t(`crm.stage.${targetStage}`),
                                })}
                                title={t('crm.opportunities.advanceTo', {
                                  stage: t(`crm.stage.${targetStage}`),
                                })}
                                disabled={movingId === opportunity.id}
                                onClick={() => onMove(opportunity, targetStage)}
                              >
                                <ArrowRight aria-hidden='true' />
                              </Button>
                            ) : null}
                          </div>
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
    </>
  );
}
