import {
  PrivacyGuardDeniedError,
  type FieldAction,
  type SanitizeSummary,
} from '../tokens.js';

export interface FieldPolicyRule {
  readonly action: FieldAction;
  readonly maskSuffix: number | null;
}

/**
 * Pure sanitization core. Policies are an explicit allowlist keyed by dotted
 * field path (`field` or `relation.nestedField`); anything without a rule is
 * omitted, and a collection with no rules at all is denied by the caller.
 * Field names that denote confidential data can never be ALLOWed, and
 * confidential-looking values inside allowed free text are replaced with
 * `[REDACTED]`. No raw value is ever sent to a model to decide redaction.
 */
export const REDACTED = '[REDACTED]';

const SENSITIVE_FIELD_HINT =
  /(pesel|nip|regon|email|phone|tel|token|api[_-]?key|secret|password|passwd|iban|bank|account|address|card|salary|contract|passport|paszport|document|dokument|tozsamosc|identity|identyfikator|national[_-]?id|ssn|birth|dateofbirth|first[_-]?name|last[_-]?name|fullname|personname|contactname|personal|private|prywatn|adres|telefon|rachunek|dowod|urodzen|imie|nazwisko)/i;

const VALUE_PATTERNS: readonly RegExp[] = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/giu,
  /\\b(?:PL|DE|GB|FR|NL|BE|ES|IT|CZ|SK|AT|CH)\\d{2}(?:[A-Z0-9]{4}\\s?){2,7}[A-Z0-9]{0,3}\\b/giu,
  /\\b\\d{3}[- ]\\d{3}[- ]\\d{2}[- ]\\d{2}\\b/gu,
  /\\b\\d{11}\\b/g,
  // Labelled Polish business and personal registry identifiers in free text.
  /\\b(?:PESEL|NIP|REGON|KRS)\\s*[:#-]?\\s*(?:\\d[ -]?){9,14}\\b/giu,
  // Polish ID-card series/number and common passport number shapes.
  /\\b[A-Z]{3}\\d{6}\\b/gi,
  /\\b[A-Z]{2}\\d{7}\\b/gi,
  // Polish and international phone-like numbers in free text.
  /(?<!\\d)(?:\\+?48[ .-]?)?(?:\\d{3}[ .-]?){2}\\d{3}(?!\\d)/g,
  // Values explicitly labelled as an ID card, passport or identity document.
  /\\b(?:nr\\.?|numer)?\\s*(?:d[oó]wod(?:u|\\s+osobisty|\\s+osobistego)?|paszportu|dokumentu\\s+to[zż]samo[sś]ci|passport(?:\\s+number)?|identity\\s+document)\\s*[:#-]?\\s*[A-Z0-9][A-Z0-9 -]{3,18}/giu,
  // Explicitly labelled birth dates; ordinary business dates remain intact.
  /\\b(?:data\\s+urodzenia|date\\s+of\\s+birth|dob)\\s*[:#-]?\\s*\\d{1,4}[./-]\\d{1,2}[./-]\\d{2,4}\\b/giu,
  // Names in explicit personal-contact / decision-maker labels.
  /\\b(?:imi[eę]\\s+i\\s+nazwisko|nazwisko|osoba\\s+kontaktowa|osoba\\s+decyzyjna|decydent|kontakt|contact\\s+person|decision\\s+maker)\\s*[:#-]\\s*[\\p{Lu}][\\p{L}'’.-]+(?:\\s+[\\p{Lu}][\\p{L}'’.-]+){1,2}/giu,
  /\\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\\b/g,
  /Bearer\\s+[A-Za-z0-9._~+/=-]{8,}/gi,
];
function patternRedact(text: string, summary: SanitizeSummaryMutable): string {
  let result = text;
  for (const pattern of VALUE_PATTERNS) {
    pattern.lastIndex = 0;
    result = result.replace(pattern, () => {
      summary.patternRedactions += 1;
      return REDACTED;
    });
  }
  return result;
}

interface SanitizeSummaryMutable {
  allowedFields: number;
  redactedFields: number;
  omittedFields: number;
  patternRedactions: number;
}

function partialMask(value: unknown, maskSuffix: number | null): string {
  if (typeof value === 'object' && value !== null) return REDACTED;
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : '';
  const keep = Math.min(Math.max(maskSuffix ?? 2, 0), text.length);
  if (keep === 0) return REDACTED;
  return '*'.repeat(Math.max(text.length - keep, 1)) + text.slice(-keep);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function sanitizeValue(
  value: unknown,
  path: string,
  policies: ReadonlyMap<string, FieldPolicyRule>,
  summary: SanitizeSummaryMutable,
  depth: number,
): unknown {
  if (depth > 12) {
    throw new PrivacyGuardDeniedError();
  }
  const rule = policies.get(path);
  if (!rule || rule.action === 'OMIT') {
    summary.omittedFields += 1;
    return undefined;
  }
  if (rule.action === 'REDACT') {
    summary.redactedFields += 1;
    return REDACTED;
  }
  if (rule.action === 'PARTIAL_MASK') {
    summary.redactedFields += 1;
    return partialMask(value, rule.maskSuffix);
  }
  // ALLOW
  if (SENSITIVE_FIELD_HINT.test(path.split('.').at(-1) ?? path)) {
    summary.redactedFields += 1;
    return REDACTED;
  }
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'number'
  ) {
    summary.allowedFields += 1;
    return value;
  }
  if (typeof value === 'string') {
    summary.allowedFields += 1;
    return patternRedact(value, summary);
  }
  if (value instanceof Date) {
    summary.allowedFields += 1;
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    summary.allowedFields += 1;
    return value.map((item) => {
      const sanitized = sanitizeArrayItem(item, path, policies, summary, depth);
      return sanitized === undefined ? null : sanitized;
    });
  }
  if (isPlainObject(value)) {
    summary.allowedFields += 1;
    return sanitizeObject(value, path, policies, summary, depth + 1);
  }
  throw new PrivacyGuardDeniedError();
}

function sanitizeArrayItem(
  value: unknown,
  path: string,
  policies: ReadonlyMap<string, FieldPolicyRule>,
  summary: SanitizeSummaryMutable,
  depth: number,
): unknown {
  if (isPlainObject(value)) {
    return sanitizeObject(value, path, policies, summary, depth + 1);
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizeArrayItem(item, path, policies, summary, depth + 1),
    );
  }
  if (typeof value === 'string') return patternRedact(value, summary);
  if (value instanceof Date) return value.toISOString();
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'number'
  ) {
    return value;
  }
  throw new PrivacyGuardDeniedError();
}

function sanitizeObject(
  record: Record<string, unknown>,
  prefix: string,
  policies: ReadonlyMap<string, FieldPolicyRule>,
  summary: SanitizeSummaryMutable,
  depth: number,
): Record<string, unknown> | string {
  const keys = Object.keys(record);
  // Dynamic nested content with no classified sub-field fails closed.
  const hasClassifiedChild = keys.some((key) =>
    policies.has(prefix ? `${prefix}.${key}` : key),
  );
  if (keys.length > 0 && prefix !== '' && !hasClassifiedChild) {
    summary.redactedFields += 1;
    // Scalar marker avoids leaking the shape of an unclassified nested object.
    return REDACTED;
  }
  const output: Record<string, unknown> = {};
  for (const key of keys) {
    const path = prefix ? `${prefix}.${key}` : key;
    const sanitized = sanitizeValue(
      record[key],
      path,
      policies,
      summary,
      depth,
    );
    if (sanitized !== undefined) output[key] = sanitized;
  }
  return output;
}

export function sanitizeAiRecords(
  records: ReadonlyArray<Record<string, unknown>>,
  policies: ReadonlyMap<string, FieldPolicyRule>,
): { records: Record<string, unknown>[]; summary: SanitizeSummary } {
  if (policies.size === 0) {
    throw new PrivacyGuardDeniedError();
  }
  const summary: SanitizeSummaryMutable = {
    allowedFields: 0,
    redactedFields: 0,
    omittedFields: 0,
    patternRedactions: 0,
  };
  const sanitized = records.map((record) => {
    if (!isPlainObject(record)) {
      throw new PrivacyGuardDeniedError();
    }
    return sanitizeObject(record, '', policies, summary, 0) as Record<string, unknown>;
  });
  return { records: sanitized, summary };
}
