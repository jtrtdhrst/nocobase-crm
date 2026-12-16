import { useTranslation } from '@nocobase/i18n/client';
import { CalendarDays, Clock3, GripVertical } from 'lucide-react';
import { useState, type DragEvent, type ReactElement } from 'react';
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
} from './model.js';

export interface OpportunitiesKanbanProps {
  readonly rows: readonly CrmOpportunity[];
  readonly loading: boolean;
  readonly companyNames: ReadonlyMap<string, string>;
  readonly movingId: string | null;
  readonly onMove: (opportunity: CrmOpportunity, targetStage: string) => void;
  readonly onView: (opportunity: CrmOpportunity) => void;
}

// Intentional, static Tailwind classes. The stage indication is independent of
// the theme's primary colour, and remains distinguishable from the date warning.
const STAGE_COLOURS: Readonly<Record<string, string>> = {
  new: 'bg-muted-foreground/60',
  qualified: 'bg-chart-1',
  proposal: 'bg-chart-4',
  negotiation: 'bg-chart-3',
  won: 'bg-chart-2',
  lost: 'bg-chart-5',
};

/** A close-date priority is not a next-activity priority: do not infer tasks from it. */
function closeDatePriority(opportunity: CrmOpportunity): number {
  const closeDate = parseDateOnly(opportunity.expectedCloseDate);
  return closeDate ? closeDate.getTime() : Number.POSITIVE_INFINITY;
}

export function sortOpportunitiesByCloseDate(
  opportunities: readonly CrmOpportunity[],
): CrmOpportunity[] {
  return [...opportunities].sort(
    (a, b) =>
      closeDatePriority(a) - closeDatePriority(b) ||
      a.title.localeCompare(b.title),
  );
}

function formatMoney(
  cents: number,
  currency: string,
  language: string,
): string {
  try {
    return new Intl.NumberFormat(language, {
      style: 'currency',
      currency,
      minimumFractionDigits: Math.abs(cents) % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

/** Keep currency totals separate; PLN and USD must never be added together. */
export function stageCurrencyTotals(
  opportunities: readonly CrmOpportunity[],
  language: string,
): string[] {
  const totals = new Map<string, number>();
  for (const opportunity of opportunities) {
    if (
      !opportunity.currency ||
      typeof opportunity.amountCents !== 'number' ||
      !Number.isFinite(opportunity.amountCents)
    ) {
      continue;
    }
    const currency = opportunity.currency.toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + opportunity.amountCents);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, cents]) => formatMoney(cents, currency, language));
}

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
  onMove,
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
        const cards = sortOpportunitiesByCloseDate(
          rows.filter((row) => row.stage === stage),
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
                {totals.length ? totals.join(' · ') : t('crm.opportunities.noStageValue')}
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
                  dueDate && opportunity.expectedCloseDate && opportunity.expectedCloseDate < today &&
                  stage !== 'won' && stage !== 'lost',
                );
                const isToday = Boolean(
                  dueDate && opportunity.expectedCloseDate === today &&
                  stage !== 'won' && stage !== 'lost',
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
                      <div className='flex items-start gap-2'>
                        <Button
                          type='button'
                          variant='ghost'
                          onClick={() => onView(opportunity)}
                          className='h-auto min-h-0 min-w-0 flex-1 justify-start bg-transparent p-0 text-left text-sm font-semibold leading-5 whitespace-normal break-words hover:bg-transparent hover:text-primary hover:underline'
                          title={opportunity.title}
                        >
                          {opportunity.title}
                        </Button>
                        <GripVertical
                          className='mt-0.5 size-4 shrink-0 text-muted-foreground/35'
                          aria-hidden='true'
                        />
                      </div>
                      <p className='truncate text-xs text-muted-foreground'>
                        {companyNames.get(opportunity.companyId) ?? '—'}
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
                        {dateLabel ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${isOverdue ? 'bg-destructive/10 text-destructive' : isToday ? 'bg-[var(--status-warning-background)] text-[var(--status-warning)]' : 'bg-muted text-muted-foreground'}`}
                            title={
                              isOverdue
                                ? t('crm.opportunities.closeOverdue')
                                : t('crm.opportunities.expectedCloseDate')
                            }
                          >
                            {isOverdue ? (
                              <Clock3 className='size-3' aria-hidden='true' />
                            ) : (
                              <CalendarDays className='size-3' aria-hidden='true' />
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
