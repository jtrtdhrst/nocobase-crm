import { parseDateOnly, type CrmOpportunity } from './model.js';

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
