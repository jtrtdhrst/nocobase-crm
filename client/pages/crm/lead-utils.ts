import type { CrmLead } from './model.js';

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
