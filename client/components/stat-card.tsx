import type { LucideIcon } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';

import { cn } from 'cn';
import { statusToneClasses, type StatusTone } from '#components/status-tone';
import { Card, CardContent } from '#components/ui/card';

export interface StatCardProps {
  /** What the figure counts, such as "Open pipeline". */
  readonly label: ReactNode;
  /** The figure itself, already formatted for the interface language. */
  readonly value: ReactNode;
  /** A short qualification under the figure, such as "across 12 deals". */
  readonly hint?: ReactNode;
  readonly icon?: LucideIcon;
  /** The meaning of the figure; neutral when omitted. */
  readonly tone?: StatusTone;
  readonly className?: string;
}

/**
 * One compact figure in a page's summary row: a label, the value in tabular
 * figures, an optional hint and an icon tile in the tone's status colours.
 * The tone colours the icon only; the figure keeps the page's foreground so a
 * row of cards stays calm and every value reads at the same strength.
 */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
  className,
}: StatCardProps): ReactElement {
  return (
    <Card size='sm' className={cn('gap-2', className)}>
      <CardContent className='flex items-start justify-between gap-3'>
        <div className='flex min-w-0 flex-col gap-1'>
          <p className='truncate text-xs font-medium tracking-wide text-muted-foreground uppercase'>
            {label}
          </p>
          <p className='text-xl leading-tight font-semibold tabular-nums break-words'>
            {value}
          </p>
          {hint ? (
            <p className='text-xs text-muted-foreground'>{hint}</p>
          ) : null}
        </div>
        {Icon ? (
          <span
            aria-hidden='true'
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-lg',
              statusToneClasses[tone],
            )}
          >
            <Icon className='size-4' />
          </span>
        ) : null}
      </CardContent>
    </Card>
  );
}
