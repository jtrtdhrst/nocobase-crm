/**
 * The meaning a status shows, with the ground and text colour that carry it:
 * a light tint of the semantic colour, never a solid fill. Shared by
 * `StatusBadge` and the few other places a status appears (an icon tile, a
 * date chip), so one status looks the same everywhere.
 */
export const statusToneClasses = {
  neutral: 'bg-muted text-muted-foreground',
  info: 'bg-primary/8 text-primary dark:bg-primary/15',
  warning: 'bg-(--status-warning-background) text-(--status-warning)',
  success: 'bg-(--status-success-background) text-(--status-success)',
} as const;

export type StatusTone = keyof typeof statusToneClasses;
