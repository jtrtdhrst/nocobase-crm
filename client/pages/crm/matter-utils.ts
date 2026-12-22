import type { CrmLead, CrmMatter, CrmOpportunity } from './model.js';

export type MatterStatusTone = 'neutral' | 'info' | 'warning' | 'success';

const STATUS_TONES: Readonly<Record<string, MatterStatusTone>> = {
  open: 'info',
  pending: 'warning',
  closed: 'success',
};

/** The badge tone for a matter status; an unknown status stays readable as neutral text. */
export function matterStatusTone(
  status: string | null | undefined,
): MatterStatusTone {
  return (status && STATUS_TONES[status]) || 'neutral';
}

/** What a form saves as the matter's client and where an empty part came from. */
export interface MatterClientValues {
  readonly clientCompanyId: string;
  readonly clientContactId: string;
  /** The linked record that supplied an empty part, for the form's hint. */
  readonly inheritedFrom?: 'lead' | 'opportunity';
}

export interface MatterClientInput {
  readonly clientCompanyId?: string | null;
  readonly clientContactId?: string | null;
  readonly leadId?: string | null;
  readonly opportunityId?: string | null;
}

type ClientSource = {
  readonly companyId?: string | null;
  readonly contactId?: string | null;
};

/**
 * Completes a matter's client from its lead, then its opportunity, without
 * overwriting a link the matter already has. The server applies the same rule
 * when an existing matter is linked to a lead (`/crmLeads/:id/linkMatter`).
 */
export function resolveMatterClient(
  matter: MatterClientInput,
  lead: ClientSource | undefined,
  opportunity: ClientSource | undefined,
): MatterClientValues {
  const ownCompany = matter.clientCompanyId || '';
  const ownContact = matter.clientContactId || '';
  const leadCompany = lead?.companyId || '';
  const leadContact = lead?.contactId || '';
  const opportunityCompany = opportunity?.companyId || '';
  const opportunityContact = opportunity?.contactId || '';
  const fromLead =
    (!ownCompany && leadCompany) || (!ownContact && leadContact) || undefined;
  const fromOpportunity =
    (!ownCompany && !leadCompany && opportunityCompany) ||
    (!ownContact && !leadContact && opportunityContact) ||
    undefined;
  return {
    clientCompanyId: ownCompany || leadCompany || opportunityCompany || '',
    clientContactId: ownContact || leadContact || opportunityContact || '',
    ...(fromLead
      ? { inheritedFrom: 'lead' as const }
      : fromOpportunity
        ? { inheritedFrom: 'opportunity' as const }
        : {}),
  };
}

export interface MatterClientNames {
  readonly companyNames: ReadonlyMap<string, string>;
  readonly contactNames: ReadonlyMap<string, string>;
}

/** A matter's client for display, completed from its lead or opportunity when it has none. */
export function matterClientLabel(
  matter: CrmMatter,
  names: MatterClientNames,
  leads: ReadonlyMap<string, CrmLead>,
  opportunities: ReadonlyMap<string, CrmOpportunity>,
): { readonly label: string; readonly inheritedFrom?: 'lead' | 'opportunity' } {
  const resolved = resolveMatterClient(
    matter,
    matter.leadId ? leads.get(matter.leadId) : undefined,
    matter.opportunityId ? opportunities.get(matter.opportunityId) : undefined,
  );
  const label = [
    resolved.clientCompanyId
      ? names.companyNames.get(resolved.clientCompanyId)
      : undefined,
    resolved.clientContactId
      ? names.contactNames.get(resolved.clientContactId)
      : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    label,
    ...(resolved.inheritedFrom
      ? { inheritedFrom: resolved.inheritedFrom }
      : {}),
  };
}

/**
 * The closed date an edit saves: a matter that stays closed keeps the date it
 * was closed, a matter that becomes closed gets the current time, and a matter
 * that reopens loses it.
 */
export function resolveMatterClosedAt(
  previous: { readonly status: string; readonly closedAt?: string | null },
  nextStatus: string,
  now: string = new Date().toISOString(),
): string | null {
  if (nextStatus !== 'closed') return null;
  if (previous.status === 'closed') return previous.closedAt ?? null;
  return now;
}

/** Formats a stored date in the reader's locale; an absent or invalid value is empty. */
export function formatMatterDate(
  value: string | null | undefined,
  locale: string,
): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
