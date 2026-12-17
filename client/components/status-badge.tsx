import type { ComponentProps, ReactElement } from 'react';
import { cn } from 'cn';
import { statusToneClasses, type StatusTone } from '#components/status-tone';
import { Badge } from '#components/ui/badge';

/**
 * Quiet semantic status labels, a light ground and coloured text without an outline; reserve solid primary fills for
 * actions. Every badge has one compact size (`client/styles.css`); `size='sm'` is still accepted and draws the same.
 */
export function StatusBadge({
  tone = 'neutral',
  size,
  className,
  ...props
}: Omit<ComponentProps<typeof Badge>, 'variant'> & {
  readonly tone?: StatusTone;
  readonly size?: 'sm';
}): ReactElement {
  return (
    <Badge
      {...props}
      data-size={size}
      variant='secondary'
      className={cn(statusToneClasses[tone], className)}
    />
  );
}
