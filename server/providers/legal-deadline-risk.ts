/**
 * Risk assessment for the legal deadline register.
 *
 * Risk is derived, never stored: every read recomputes it from the deadline's
 * due time, fulfillment and verification status, and whether its responsible
 * account still exists. A deadline that is completed or corrected therefore
 * stops being flagged on the next read - there is no stale warning to clear.
 */

/** How far ahead a deadline counts as approaching, in days. */
export const APPROACHING_WINDOW_DAYS = 7;

/** Within this many hours of its due time an approaching deadline is critical. */
export const CRITICAL_WINDOW_HOURS = 24;

/** The risk conditions, in the order the register reports them. */
export const LEGAL_RISK_FLAGS = [
  'overdue',
  'approaching',
  'unfulfilled',
  'missingVerification',
  'missingResponsible',
] as const;

export type LegalRiskFlag = (typeof LEGAL_RISK_FLAGS)[number];

/** `none` is safe, then increasing urgency. */
export const LEGAL_RISK_LEVELS = [
  'none',
  'attention',
  'warning',
  'critical',
] as const;

export type LegalRiskLevel = (typeof LEGAL_RISK_LEVELS)[number];

export interface LegalDeadlineRiskInput {
  readonly dueAt: string | Date;
  readonly fulfillmentStatus: string;
  readonly verificationStatus: string;
  readonly responsibleId: string;
  /** False when the responsible account was removed or disabled. */
  readonly responsibleExists: boolean;
  readonly now: Date;
}

export interface LegalDeadlineRisk {
  readonly level: LegalRiskLevel;
  readonly flags: readonly LegalRiskFlag[];
  /** Whole hours from now to the due time, negative when overdue, null when the date is invalid. */
  readonly hoursUntilDue: number | null;
}

export interface LegalRiskSummary {
  readonly total: number;
  readonly atRisk: number;
  readonly critical: number;
  readonly warning: number;
  readonly attention: number;
  readonly fulfilled: number;
  readonly flags: Readonly<Record<LegalRiskFlag, number>>;
  readonly byLevel: Readonly<Record<LegalRiskLevel, number>>;
  readonly byFulfillmentStatus: Readonly<Record<string, number>>;
}

const TERMINAL_FULFILLMENT = new Set(['fulfilled', 'cancelled']);
const UNRESOLVED_FULFILLMENT = new Set(['open', 'in_progress']);

const LEVEL_ORDER: Readonly<Record<LegalRiskLevel, number>> = {
  none: 0,
  attention: 1,
  warning: 2,
  critical: 3,
};

/** The more urgent of two levels. */
export function higherRiskLevel(
  left: LegalRiskLevel,
  right: LegalRiskLevel,
): LegalRiskLevel {
  return LEVEL_ORDER[right] > LEVEL_ORDER[left] ? right : left;
}

/**
 * Assesses one deadline. A fulfilled or cancelled obligation is no longer at
 * risk: its warnings disappear with the work, rather than lingering until
 * someone hides them.
 */
export function computeLegalDeadlineRisk(
  input: LegalDeadlineRiskInput,
): LegalDeadlineRisk {
  const due =
    input.dueAt instanceof Date ? input.dueAt : new Date(String(input.dueAt));
  const valid = !Number.isNaN(due.getTime());
  const millisecondsUntilDue = valid
    ? due.getTime() - input.now.getTime()
    : null;
  const hoursUntilDue =
    millisecondsUntilDue === null
      ? null
      : Math.trunc(millisecondsUntilDue / (60 * 60 * 1000));

  if (TERMINAL_FULFILLMENT.has(input.fulfillmentStatus)) {
    return { level: 'none', flags: [], hoursUntilDue };
  }

  const overdue = millisecondsUntilDue !== null && millisecondsUntilDue < 0;
  const approaching =
    millisecondsUntilDue !== null &&
    millisecondsUntilDue >= 0 &&
    millisecondsUntilDue <= APPROACHING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const unfulfilled =
    (overdue || approaching) &&
    UNRESOLVED_FULFILLMENT.has(input.fulfillmentStatus);
  const missingVerification = input.verificationStatus !== 'verified';
  const missingResponsible =
    input.responsibleId.trim().length === 0 || !input.responsibleExists;

  const flags: LegalRiskFlag[] = [];
  if (overdue) flags.push('overdue');
  if (approaching) flags.push('approaching');
  if (unfulfilled) flags.push('unfulfilled');
  if (missingVerification) flags.push('missingVerification');
  if (missingResponsible) flags.push('missingResponsible');

  let level: LegalRiskLevel = 'none';
  if (
    overdue ||
    missingResponsible ||
    (approaching &&
      millisecondsUntilDue !== null &&
      millisecondsUntilDue <= CRITICAL_WINDOW_HOURS * 60 * 60 * 1000)
  ) {
    level = 'critical';
  } else if (approaching || unfulfilled) {
    level = 'warning';
  } else if (missingVerification) {
    level = 'attention';
  }

  return { level, flags, hoursUntilDue };
}

/** One deadline with its assessed risk. */
export interface RiskAssessedDeadline {
  readonly fulfillmentStatus: string;
  readonly risk: LegalDeadlineRisk;
}

/** The register's counts: how many deadlines carry each condition and status. */
export function summarizeLegalRisk(
  rows: readonly RiskAssessedDeadline[],
): LegalRiskSummary {
  const flags = Object.fromEntries(
    LEGAL_RISK_FLAGS.map((flag) => [flag, 0]),
  ) as Record<LegalRiskFlag, number>;
  const byLevel: Record<LegalRiskLevel, number> = {
    none: 0,
    attention: 0,
    warning: 0,
    critical: 0,
  };
  const byFulfillmentStatus: Record<string, number> = {};
  let fulfilled = 0;
  for (const row of rows) {
    for (const flag of row.risk.flags) flags[flag] += 1;
    byLevel[row.risk.level] += 1;
    byFulfillmentStatus[row.fulfillmentStatus] =
      (byFulfillmentStatus[row.fulfillmentStatus] ?? 0) + 1;
    if (row.fulfillmentStatus === 'fulfilled') fulfilled += 1;
  }
  return {
    total: rows.length,
    atRisk: rows.length - byLevel.none,
    critical: byLevel.critical,
    warning: byLevel.warning,
    attention: byLevel.attention,
    fulfilled,
    flags,
    byLevel,
    byFulfillmentStatus,
  };
}
