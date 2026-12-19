import { useTranslation } from '@nocobase/i18n/client';
import { Plus } from 'lucide-react';
import type { ReactElement } from 'react';
import { Button } from '#components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '#components/ui/popover';
import type { CrmTask } from './model.js';
import {
  activityDueInstant,
  nextActivityState,
  normalizeActivityType,
  type ActivityHealth,
} from './opportunity-board-utils.js';

/**
 * What the page knows about the activity data behind one indicator:
 * `denied` means the viewer cannot read tasks at all, `error` means the read
 * failed. Neither may ever look like "no activity".
 */
export type ActivityAccess = 'view' | 'loading' | 'denied' | 'error';

export interface OpportunityActivityIndicatorProps {
  readonly activities: readonly CrmTask[];
  readonly access: ActivityAccess;
  readonly canCreate?: boolean;
  readonly onAddActivity?: () => void;
  readonly now?: Date;
}

const DOT_CLASSES: Readonly<
  Record<ActivityHealth | 'unavailable' | 'loading', string>
> = {
  scheduled: 'bg-(--status-success)',
  missing: 'bg-(--status-warning)',
  overdue: 'bg-destructive',
  unavailable: 'bg-muted-foreground',
  loading: 'bg-muted-foreground/40',
};

function healthLabelKey(health: ActivityHealth, hasActivity: boolean): string {
  if (health === 'scheduled')
    return 'crm.opportunities.activityHealthScheduled';
  if (health === 'overdue') return 'crm.opportunities.activityHealthOverdue';
  return hasActivity
    ? 'crm.opportunities.activityHealthNoDueDate'
    : 'crm.opportunities.activityHealthMissing';
}

/**
 * Pipedrive-style next-activity dot. The colour is only a hint: the button's
 * accessible name and the popover carry the state, the type, the subject and
 * the local due time. It is a real button, so it works by keyboard and Escape
 * closes the popover.
 */
export function OpportunityActivityIndicator({
  activities,
  access,
  canCreate = false,
  onAddActivity,
  now,
}: OpportunityActivityIndicatorProps): ReactElement | null {
  const { t, i18n } = useTranslation();
  // Without crm.tasks/view no activity detail may be fetched or hinted at.
  if (access === 'denied') return null;

  const formatDue = (dueAt: Date | string): string => {
    const date = dueAt instanceof Date ? dueAt : new Date(dueAt);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  };

  if (access === 'loading') {
    return (
      <span
        aria-label={t('crm.opportunities.activityLoading')}
        aria-busy='true'
        className={`inline-block size-2.5 shrink-0 rounded-full ${DOT_CLASSES.loading}`}
        data-activity-health='loading'
        role='status'
      />
    );
  }

  if (access === 'error') {
    return (
      <Popover>
        <PopoverTrigger
          render={
            <Button
              type='button'
              variant='ghost'
              size='icon'
              className='size-7 shrink-0 rounded-full'
              aria-label={t('crm.opportunities.activityUnavailable')}
              data-activity-health='unavailable'
            />
          }
        >
          <span
            aria-hidden='true'
            className={`size-2.5 rounded-full ${DOT_CLASSES.unavailable}`}
          />
        </PopoverTrigger>
        <PopoverContent align='start' className='w-64'>
          <PopoverHeader>
            <PopoverTitle>
              {t('crm.opportunities.activityUnavailable')}
            </PopoverTitle>
            <PopoverDescription>
              {t('crm.opportunities.activityUnavailableHint')}
            </PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>
    );
  }

  const state = nextActivityState(activities, now);
  const activity = state.activity;
  const label = t(healthLabelKey(state.health, Boolean(activity)));
  const type = activity
    ? t(
        `crm.tasks.activityTypes.${normalizeActivityType(activity.activityType)}`,
      )
    : null;
  const due = state.dueAt ? formatDue(state.dueAt) : null;
  const accessibleName = [
    label,
    type,
    activity?.subject,
    due ? t('crm.opportunities.activityDueAt', { date: due }) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type='button'
            variant='ghost'
            size='icon'
            className='size-7 shrink-0 rounded-full'
            aria-label={accessibleName}
            data-activity-health={state.health}
          />
        }
      >
        <span
          aria-hidden='true'
          className={`size-2.5 rounded-full ${DOT_CLASSES[state.health]}`}
        />
      </PopoverTrigger>
      <PopoverContent align='start' className='w-72'>
        <PopoverHeader>
          <PopoverTitle className='flex items-center gap-2'>
            <span
              aria-hidden='true'
              className={`size-2.5 shrink-0 rounded-full ${DOT_CLASSES[state.health]}`}
            />
            {label}
          </PopoverTitle>
        </PopoverHeader>
        {activity ? (
          <dl className='grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm'>
            <dt className='text-muted-foreground'>
              {t('crm.tasks.activityType')}
            </dt>
            <dd>{type}</dd>
            <dt className='text-muted-foreground'>{t('crm.tasks.subject')}</dt>
            <dd className='min-w-0 break-words'>{activity.subject}</dd>
            <dt className='text-muted-foreground'>{t('crm.tasks.dueAt')}</dt>
            <dd>
              {activityDueInstant(activity) === null
                ? t('crm.opportunities.activityNoDueDate')
                : (due ?? t('crm.opportunities.activityNoDueDate'))}
            </dd>
            <dt className='text-muted-foreground'>{t('crm.tasks.status')}</dt>
            <dd>{t(`crm.status.${activity.status}`)}</dd>
          </dl>
        ) : (
          <PopoverDescription>
            {t('crm.opportunities.activityNone')}
          </PopoverDescription>
        )}
        {!activity && canCreate && onAddActivity ? (
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={onAddActivity}
          >
            <Plus aria-hidden='true' />
            {t('crm.opportunities.addActivity')}
          </Button>
        ) : null}
        {activity && state.activeCount > 1 ? (
          <p className='text-xs text-muted-foreground'>
            {t('crm.opportunities.activityMore', {
              count: state.activeCount - 1,
            })}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
