export type DurationUnit = 'hourShort' | 'minuteShort' | 'secondShort';

/** Accepts compact and spaced hour/minute/second entries such as `3h20m`. */
export function parseTaskDuration(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  const match = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?$/iu.exec(
    text,
  );
  if (!match || !match.slice(1).some(Boolean)) return null;
  const seconds =
    Number(match[1] ?? 0) * 3600 +
    Number(match[2] ?? 0) * 60 +
    Number(match[3] ?? 0);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

/** Formats seconds as locale-independent text accepted by `parseTaskDuration`. */
export function formatTaskDurationInput(seconds: number): string {
  const remaining = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const secondsPart = remaining % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (secondsPart > 0) parts.push(`${secondsPart}s`);
  return parts.length > 0 ? parts.join(' ') : '0s';
}

export function formatTrackedDuration(
  seconds: number,
  translate: (unit: DurationUnit, count: number) => string,
): string {
  const remaining = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const secondsPart = remaining % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(translate('hourShort', hours));
  if (minutes > 0) parts.push(translate('minuteShort', minutes));
  if (secondsPart > 0) parts.push(translate('secondShort', secondsPart));
  return parts.length > 0 ? parts.join(' ') : translate('hourShort', 0);
}
