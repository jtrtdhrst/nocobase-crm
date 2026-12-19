import {
  CRM_TASK_ACTIVITY_TYPES,
  parseDateOnly,
  type CrmOpportunity,
  type CrmTask,
  type CrmTaskActivityType,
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
export type ActivityHealth = 'scheduled' | 'missing' | 'overdue';

export interface NextActivityState {
  /** scheduled: a future due date; overdue: the nearest due date has passed; missing: nothing planned. */
  readonly health: ActivityHealth;
  /** The activity the indicator describes, when there is one. */
  readonly activity?: CrmTask;
  /** The nearest valid due instant; absent when the activity has no valid due date. */
  readonly dueAt?: Date;
  readonly activeCount: number;
}

const CLOSED_ACTIVITY_STATUSES = new Set(['done', 'completed', 'cancelled']);

/** Only open or in-progress activities can be the next activity. */
export function isOpenActivity(task: Pick<CrmTask, 'status'>): boolean {
  return !CLOSED_ACTIVITY_STATUSES.has(task.status);
}

/** A known activity type, falling back to a plain task for old or unknown values. */
export function normalizeActivityType(
  type: string | null | undefined,
): CrmTaskActivityType {
  return (CRM_TASK_ACTIVITY_TYPES as readonly string[]).includes(type ?? '')
    ? (type as CrmTaskActivityType)
    : 'task';
}

/** A valid ISO due instant, or null for a missing or invalid date. Never guesses one. */
export function activityDueInstant(
  task: Pick<CrmTask, 'dueAt'>,
): number | null {
  if (!task.dueAt) return null;
  const parsed = Date.parse(task.dueAt);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The `crmTasks` filter for the opportunities on screen. The HTTP filter
 * grammar has no `$in` operator for a Field: several ids are one Filter AST
 * whose root is a union of equality conditions, while a single id stays the
 * plain shorthand.
 */
export function opportunityIdsFilter(
  ids: readonly string[],
): Record<string, unknown> {
  if (ids.length === 1) return { opportunityId: ids[0] };
  return {
    kind: 'filter',
    version: 1,
    root: {
      kind: 'group',
      logic: 'or',
      items: ids.map((id) => ({
        kind: 'condition',
        path: ['opportunityId'],
        operator: '$eq',
        value: id,
      })),
    },
  };
}

/**
 * The one next-activity calculation shared by the Kanban card, the list row
 * and the opportunity drawer. It compares due instants, so a day change, a
 * time zone or DST never changes which activity is nearest. A due instant
 * equal to now is not overdue.
 */
export function nextActivityState(
  tasks: readonly CrmTask[],
  now = new Date(),
): NextActivityState {
  const active = tasks.filter(isOpenActivity);
  if (!active.length) return { health: 'missing', activeCount: 0 };
  const timed = active
    .flatMap((task) => {
      const due = activityDueInstant(task);
      return due === null ? [] : [{ task, due }];
    })
    .sort(
      (left, right) =>
        left.due - right.due ||
        left.task.subject.localeCompare(right.task.subject),
    );
  const nearest = timed[0];
  if (!nearest) {
    const activity = [...active].sort((left, right) =>
      left.subject.localeCompare(right.subject),
    )[0];
    return { health: 'missing', activity, activeCount: active.length };
  }
  return {
    health: nearest.due < now.getTime() ? 'overdue' : 'scheduled',
    activity: nearest.task,
    dueAt: new Date(nearest.due),
    activeCount: active.length,
  };
}

/** Whether a scheduled activity falls on the current local day. */
export function isDueToday(
  state: NextActivityState,
  now = new Date(),
): boolean {
  if (state.health !== 'scheduled' || !state.dueAt) return false;
  return (
    state.dueAt.getFullYear() === now.getFullYear() &&
    state.dueAt.getMonth() === now.getMonth() &&
    state.dueAt.getDate() === now.getDate()
  );
}

export function sortOpportunitiesByActivity(
  opportunities: readonly CrmOpportunity[],
  tasksByOpportunity: ReadonlyMap<string, readonly CrmTask[]>,
  now = new Date(),
): CrmOpportunity[] {
  const priority = (opportunity: CrmOpportunity): number => {
    const state = nextActivityState(
      tasksByOpportunity.get(opportunity.id) ?? [],
      now,
    );
    if (state.health === 'overdue') return 0;
    if (isDueToday(state, now)) return 1;
    if (state.health === 'scheduled') return 2;
    return state.activity ? 4 : 3;
  };
  return [...opportunities].sort(
    (left, right) =>
      priority(left) - priority(right) ||
      closeDatePriority(left) - closeDatePriority(right) ||
      left.title.localeCompare(right.title),
  );
}
