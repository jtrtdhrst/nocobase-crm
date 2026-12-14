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
import { OPPORTUNITY_STAGES, type CrmOpportunity } from './model.js';
import { CrmRowActionButtons } from './shared.js';

export interface OpportunitiesKanbanProps {
  readonly rows: readonly CrmOpportunity[];
  readonly loading: boolean;
  readonly companyNames: ReadonlyMap<string, string>;
  readonly movingId: string | null;
  readonly onMove: (opportunity: CrmOpportunity, targetStage: string) => void;
  readonly onView: (opportunity: CrmOpportunity) => void;
  readonly onEdit: (opportunity: CrmOpportunity) => void;
}

export function OpportunitiesKanban({
  rows,
  loading,
  companyNames,
  movingId,
  onMove,
  onView,
  onEdit,
}: OpportunitiesKanbanProps): ReactElement {
  const { t } = useTranslation();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);

  const startDrag = (event: DragEvent, id: string): void => {
    setDraggedId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    const bounds = event.currentTarget.getBoundingClientRect();
    const offsetX = Number.isFinite(event.clientX)
      ? event.clientX - bounds.left
      : 0;
    const offsetY = Number.isFinite(event.clientY)
      ? event.clientY - bounds.top
      : 0;
    event.dataTransfer.setDragImage(event.currentTarget, offsetX, offsetY);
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
      className='flex gap-3 overflow-x-auto pb-2'
      data-testid='opportunities-kanban'
    >
      {OPPORTUNITY_STAGES.map((stage) => {
        const cards = rows.filter((row) => row.stage === stage);
        const isOver = overStage === stage && draggedId !== null;
        return (
          <section
            key={stage}
            aria-label={t(`crm.stage.${stage}`)}
            className={`flex w-64 shrink-0 flex-col gap-2 rounded-lg border bg-muted/40 p-2${isOver ? ' ring-2 ring-ring' : ''}`}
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
            <h3 className='px-1 text-sm font-medium'>
              {t(`crm.stage.${stage}`)}{' '}
              <span className='text-muted-foreground'>({cards.length})</span>
            </h3>
            {loading && cards.length === 0 ? null : cards.length === 0 ? (
              <p className='px-1 py-2 text-sm text-muted-foreground'>
                {t('crm.opportunities.kanbanEmpty')}
              </p>
            ) : null}
            {cards.map((opportunity) => (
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
                className='cursor-grab active:cursor-grabbing'
              >
                <CardContent className='space-y-2 pt-3'>
                  <div className='flex items-start justify-between gap-2'>
                    <p
                      className='min-w-0 flex-1 font-medium'
                      title={opportunity.title}
                    >
                      {opportunity.title}
                    </p>
                    <CrmRowActionButtons
                      onView={() => onView(opportunity)}
                      onEdit={() => onEdit(opportunity)}
                    />
                  </div>
                  <p className='truncate text-sm text-muted-foreground'>
                    {companyNames.get(opportunity.companyId) ?? '—'}
                  </p>
                  <p className='text-sm'>
                    {((opportunity.amountCents ?? 0) / 100).toFixed(2)}{' '}
                    {opportunity.currency ?? ''}
                  </p>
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
                      className='w-full'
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
                </CardContent>
              </Card>
            ))}
          </section>
        );
      })}
    </div>
  );
}
