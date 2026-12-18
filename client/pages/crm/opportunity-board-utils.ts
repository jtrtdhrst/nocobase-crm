import {
  parseDateOnly,
  type CrmOpportunity,
  type CrmTask,
} from './model.js';

const FINAL_STAGES = new Set(['won', 'lost']);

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

export function formatMoney(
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

/** A date-only value in the interface language, or null when it is absent or invalid. */
export function formatDateOnly(
  value: string | null | undefined,
  language: string,
): string | null {
  const date = parseDateOnly(value);
  return date
    ? new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date)
    : null;
}

export type CloseDateState = 'overdue' | 'today' | 'upcoming';

/**
 * How an open deal's expected close date reads today: a final stage has no
 * urgency, and a deal without a valid date has no state at all.
 */
export function closeDateState(
  opportunity: Pick<CrmOpportunity, 'stage' | 'expectedCloseDate'>,
  today = new Date(),
): CloseDateState | null {
  if (FINAL_STAGES.has(opportunity.stage)) return null;
  const date = parseDateOnly(opportunity.expectedCloseDate);
  if (!date) return null;
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (date.getTime() < day.getTime()) return 'overdue';
  if (date.getTime() === day.getTime()) return 'today';
  return 'upcoming';
}

export interface OpportunitySummary {
  readonly total: number;
  readonly active: number;
  readonly won: number;
  readonly lost: number;
  /** Open pipeline value per currency, formatted for the interface language. */
  readonly openValue: readonly string[];
  /** Won value per currency, formatted for the interface language. */
  readonly wonValue: readonly string[];
}

/** The counts and value totals a pipeline summary shows; currencies are never mixed. */
export function opportunitySummary(
  opportunities: readonly CrmOpportunity[],
  language: string,
): OpportunitySummary {
  const open = opportunities.filter(
    (opportunity) => !FINAL_STAGES.has(opportunity.stage),
  );
  const won = opportunities.filter(
    (opportunity) => opportunity.stage === 'won',
  );
  const lost = opportunities.filter(
    (opportunity) => opportunity.stage === 'lost',
  );
  return {
    total: opportunities.length,
    active: open.length,
    won: won.length,
    lost: lost.length,
    openValue: stageCurrencyTotals(open, language),
    wonValue: stageCurrencyTotals(won, language),
  };
}
export interface OpportunityActivitySummary {
  readonly kind: 'scheduled' | 'unscheduled' | 'none';
  readonly task?: CrmTask;
  readonly overdue?: boolean;
  readonly today?: boolean;
  readonly activeCount: number;
}

const CLOSED_TASK_STATUSES = new Set(['done', 'completed', 'cancelled']);

export function getOpportunityActivitySummary(
  tasks: readonly CrmTask[],
  now = new Date(),
): OpportunityActivitySummary {
  const active = tasks
    .filter((task) => !CLOSED_TASK_STATUSES.has(task.status))
    .sort((left, right) => {
      const leftDue = left.dueAt ? Date.parse(left.dueAt) : Number.POSITIVE_INFINITY;
      const rightDue = right.dueAt ? Date.parse(right.dueAt) : Number.POSITIVE_INFINITY;
      return leftDue - rightDue || left.subject.localeCompare(right.subject);
    });
  const task = active[0];
  if (!task) return { kind: 'none', activeCount: 0 };
  if (!task.dueAt || !Number.isFinite(Date.parse(task.dueAt))) {
    return { kind: 'unscheduled', task, activeCount: active.length };
  }
  const due = new Date(task.dueAt);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return {
    kind: 'scheduled',
    task,
    overdue: due < now,
    today: due >= now && due < startOfTomorrow && due >= startOfToday,
    activeCount: active.length,
  };
}

export function sortOpportunitiesByActivity(
  opportunities: readonly CrmOpportunity[],
  tasksByOpportunity: ReadonlyMap<string, readonly CrmTask[]>,
  now = new Date(),
): CrmOpportunity[] {
  const priority = (opportunity: CrmOpportunity): number => {
    const summary = getOpportunityActivitySummary(
      tasksByOpportunity.get(opportunity.id) ?? [],
      now,
    );
    if (summary.kind === 'none') return 3;
    if (summary.kind === 'unscheduled') return 4;
    if (summary.overdue) return 0;
    if (summary.today) return 1;
    return 2;
  };
  return [...opportunities].sort(
    (left, right) =>
      priority(left) - priority(right) ||
      closeDatePriority(left) - closeDatePriority(right) ||
      left.title.localeCompare(right.title),
  );
}
