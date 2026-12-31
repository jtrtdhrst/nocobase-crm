import { createUuid } from '@nocobase/app-client';
import type { CrmLead } from './model.js';

/** An idempotency key for one write: a timestamp and a UUID. */
export function newIdempotencyKey(): string {
  return `${Date.now()}.${createUuid()}`;
}

export function leadLabels(lead: CrmLead): string[] {
  const value: unknown = lead.labels;
  if (!Array.isArray(value)) return [];
  const labels: string[] = [];
  for (const label of value as unknown[]) {
    if (typeof label === 'string' && label.trim()) labels.push(label);
  }
  return labels;
}

export function leadLabelTone(
  label: string,
): 'neutral' | 'info' | 'warning' | 'success' {
  const normalized = label.toLocaleLowerCase();
  if (normalized.includes('hot')) return 'warning';
  if (normalized.includes('cold')) return 'neutral';
  if (normalized.includes('warm') || normalized.includes('website'))
    return 'info';
  return 'success';
}

export type LeadHistoryKind = 'received' | 'converted' | 'rejected';

export interface LeadHistoryEntry {
  readonly kind: LeadHistoryKind;
  /** ISO timestamp as the API returned it. */
  readonly at: string;
}

/**
 * The milestones the lead record itself keeps, newest first. There is no
 * separate history table for leads: these are its stored timestamps, so the
 * list never invents an event the record does not have.
 */
export function leadHistory(lead: CrmLead): LeadHistoryEntry[] {
  const entries: LeadHistoryEntry[] = [];
  if (lead.sourceMailReceivedAt)
    entries.push({ kind: 'received', at: lead.sourceMailReceivedAt });
  if (lead.convertedAt)
    entries.push({ kind: 'converted', at: lead.convertedAt });
  if (lead.rejectedAt) entries.push({ kind: 'rejected', at: lead.rejectedAt });
  return entries
    .filter((entry) => !Number.isNaN(Date.parse(entry.at)))
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at));
}
