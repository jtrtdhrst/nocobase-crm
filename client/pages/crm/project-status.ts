import type { StatusTone } from '#components/status-tone';

/**
 * How a delivery project status looks wherever it appears. Project statuses
 * are their own set: a project never carries a sales stage such as won or
 * lost, and the badge always writes the status out beside its colour.
 */
export const PROJECT_STATUS_TONES: Readonly<Record<string, StatusTone>> = {
  planned: 'info',
  in_progress: 'warning',
  on_hold: 'neutral',
  completed: 'success',
  cancelled: 'neutral',
};

/** The tone of a project status; an unknown one stays neutral. */
export function projectStatusTone(status: string): StatusTone {
  return PROJECT_STATUS_TONES[status] ?? 'neutral';
}
