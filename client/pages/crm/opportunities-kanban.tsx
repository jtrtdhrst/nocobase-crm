import { useTranslation } from '@nocobase/i18n/client';
import { CalendarDays, Clock3, GripVertical } from 'lucide-react';
import { useState, type DragEvent, type ReactElement } from 'react';
import { RowActions } from '#components/row-actions';
import { Button } from '#components/ui/button';
import { Card, CardContent } from '#components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import {
  OPPORTUNITY_STAGES,
  parseDateOnly,
  type CrmOpportunity,
  type CrmTask,
} from './model.js';
import {
  formatMoney,
  getOpportunityActivitySummary,
  sortOpportunitiesByActivity,
  stageCurrencyTotals,
} from './opportunity-board-utils.js';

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

// Intentional, static Tailwind classes. The stage indication is independent of
// the theme's primary colour, and remains distinguishable from the date warning.
const STAGE_COLOURS: Readonly<Record<string, string>> = {
  new: 'bg-muted-foreground/60',
  qualified: 'bg-chart-1',
  proposal: 'bg-chart-4',
  negotiation: 'bg-chart-3',
};

function localToday(): string {
  const today = new Date();
  const year = String(today.getFullYear()).padStart(4, '0');
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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
  const today = localToday();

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
      className='flex min-w-0 gap-3 overflow-x-auto pb-5 pt-1'
      data-testid='opportunities-kanban'
    >
      {OPPORTUNITY_STAGES.map((stage) => {
        const cards = sortOpportunitiesByActivity(
          rows.filter((row) => row.stage === stage),
          tasksByOpportunity,
        );
        const totals = stageCurrencyTotals(cards, i18n.language);
        const isOver = overStage === stage && draggedId !== null;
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
            onDragLeave={() =>
              setOverStage((current) => (current === stage ? null : current))
            }
            onDrop={(event) => dropOnStage(event, stage)}
          >
            <header className='space-y-2 px-0.5'>
              <div className='flex items-center justify-between gap-2'>
                <h3 className='flex min-w-0 items-center gap-2 text-sm font-semibold'>
                  <span
                    aria-hidden='true'
                    className={`size-2.5 shrink-0 rounded-full ${STAGE_COLOURS[stage] ?? 'bg-muted-foreground/60'}`}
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
              {loading && cards.length === 0 ? null : cards.length === 0 ? (
                <p className='rounded-lg border border-dashed border-border/75 bg-background/50 px-3 py-5 text-center text-xs text-muted-foreground'>
                  {t('crm.opportunities.kanbanEmpty')}
                </p>
              ) : null}
              {cards.map((opportunity) => {
                const dueDate = parseDateOnly(opportunity.expectedCloseDate);
                const isOverdue = Boolean(
                  dueDate &&
                  opportunity.expectedCloseDate &&
                  opportunity.expectedCloseDate < today,
                );
                const isToday = Boolean(
                  dueDate && opportunity.expectedCloseDate === today,
                );
                const activity = getOpportunityActivitySummary(
                  tasksByOpportunity.get(opportunity.id) ?? [],
                );
                const dateLabel = dueDate
                  ? new Intl.DateTimeFormat(i18n.language, {
                      dateStyle: 'medium',
                    }).format(dueDate)
                  : null;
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
                      className={`absolute inset-x-0 top-0 h-0.5 ${STAGE_COLOURS[stage] ?? 'bg-muted-foreground/60'}`}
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
                            label={t('crm.actionsFor', { subject: opportunity.title })}
                            actions={[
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
                                    label: t('crm.opportunities.markLost'),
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
                      <p className='truncate text-xs text-muted-foreground'>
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
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ${isOverdue ? 'bg-destructive/10 text-destructive' : isToday ? 'bg-[var(--status-warning-background)] text-[var(--status-warning)]' : 'bg-muted text-muted-foreground'}`}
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
                      <div className='border-t border-border/70 pt-2.5'>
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
                            aria-label={t('crm.opportunities.stage')}
                            className='h-7 w-full rounded-md border-border/70 bg-muted/40 text-xs shadow-none'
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
                            {OPPORTUNITY_STAGES.map((option) => (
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
