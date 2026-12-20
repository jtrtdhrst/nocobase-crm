import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CircleAlertIcon,
  ClockAlertIcon,
  ClockIcon,
  ListChecksIcon,
  OctagonAlertIcon,
  ShieldCheckIcon,
  ShieldQuestionIcon,
  TriangleAlertIcon,
  UserXIcon,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Alert, AlertDescription, AlertTitle } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { Empty, EmptyHeader, EmptyTitle } from '#components/ui/empty';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#components/ui/card';
import { Skeleton } from '#components/ui/skeleton';
import type {
  CrmLegalDeadline,
  CrmLegalDeadlineRisk,
  CrmLegalRiskFlag,
  CrmLegalRiskLevel,
} from './model.js';
import {
  atRiskDeadlines,
  dueDistanceLabel,
  formatDueAt,
  FULFILLMENT_TONES,
  LEGAL_FULFILLMENT_STATUSES,
  RISK_FLAG_TONES,
  RISK_LEVEL_TONES,
  summarizeDeadlineRisk,
  VERIFICATION_TONES,
} from './legal-deadline-utils.js';

/**
 * One icon per risk level, so the level reads without its colour: the badge
 * always keeps its text, the icon and tone only reinforce it.
 */
const RISK_LEVEL_ICONS: Readonly<Record<CrmLegalRiskLevel, LucideIcon>> = {
  none: ShieldCheckIcon,
  attention: CircleAlertIcon,
  warning: TriangleAlertIcon,
  critical: OctagonAlertIcon,
};

/** One icon per risk condition, paired with the condition's text. */
const RISK_FLAG_ICONS: Readonly<Record<CrmLegalRiskFlag, LucideIcon>> = {
  overdue: ClockAlertIcon,
  approaching: ClockIcon,
  unfulfilled: ListChecksIcon,
  missingVerification: ShieldQuestionIcon,
  missingResponsible: UserXIcon,
};

/** A risk level as a badge carrying its icon and its text. */
export function RiskLevelBadge({
  level,
}: {
  readonly level: CrmLegalRiskLevel;
}): ReactElement {
  const { t } = useTranslation();
  const Icon = RISK_LEVEL_ICONS[level];
  return (
    <StatusBadge tone={RISK_LEVEL_TONES[level]}>
      <Icon aria-hidden='true' data-risk-icon={level} />
      {t(`crm.legalRiskLevel.${level}`)}
    </StatusBadge>
  );
}

/** The risk conditions of one deadline as badges, or nothing when it is safe. */
export function RiskFlags({
  risk,
}: {
  readonly risk?: CrmLegalDeadlineRisk;
}): ReactElement | null {
  const { t } = useTranslation();
  if (!risk || risk.flags.length === 0) return null;
  return (
    <span className='flex flex-wrap gap-1'>
      {risk.flags.map((flag) => {
        const Icon = RISK_FLAG_ICONS[flag] ?? CircleAlertIcon;
        return (
          <StatusBadge key={flag} tone={RISK_FLAG_TONES[flag] ?? 'neutral'}>
            <Icon aria-hidden='true' data-risk-icon={flag} />
            {t(`crm.legalRisk.${flag}`)}
          </StatusBadge>
        );
      })}
    </span>
  );
}

export interface DeadlineRiskViewProps {
  /** The register rows after the page's filters. */
  readonly deadlines: readonly CrmLegalDeadline[];
  readonly caseLabel: (caseId: string) => string;
  readonly responsibleName: (userId: string) => string;
  readonly locale: string;
  readonly canEdit: boolean;
  readonly busyId: string | null;
  /** The register is being read or refreshed. */
  readonly loading?: boolean;
  /** Why the last read failed, kept beside whatever rows are still shown. */
  readonly error?: string | null;
  /** Reads the register again after a failure. */
  readonly onRetry?: () => void;
  /** A search or filter is applied, so an empty table is "no results". */
  readonly filtered?: boolean;
  readonly onOpen: (deadline: CrmLegalDeadline) => void;
  readonly onSetStatus: (deadline: CrmLegalDeadline, status: string) => void;
}

/**
 * The "At risk" tab: register indicators, the fulfillment and severity
 * breakdown, and the flagged deadlines with their conditions. A deadline
 * leaves this view as soon as it is completed or corrected, because the
 * server derives the flags from its current values on every read.
 */
export function DeadlineRiskView({
  deadlines,
  caseLabel,
  responsibleName,
  locale,
  canEdit,
  busyId,
  loading = false,
  error = null,
  onRetry,
  filtered = false,
  onOpen,
  onSetStatus,
}: DeadlineRiskViewProps): ReactElement {
  const { t } = useTranslation();
  const rows = useMemo(() => atRiskDeadlines(deadlines), [deadlines]);
  // Counted from the same filtered rows as the table, so a filter never leaves
  // the indicators describing a different set of deadlines.
  const summary = useMemo(() => summarizeDeadlineRisk(deadlines), [deadlines]);
  const metrics = [
    {
      key: 'atRisk',
      label: t('crm.legalDeadlines.riskAtRisk'),
      value: summary.atRisk ?? 0,
    },
    {
      key: 'overdue',
      label: t('crm.legalRisk.overdue'),
      value: summary.flags.overdue ?? 0,
    },
    {
      key: 'approaching',
      label: t('crm.legalRisk.approaching'),
      value: summary.flags.approaching ?? 0,
    },
    {
      key: 'unfulfilled',
      label: t('crm.legalRisk.unfulfilled'),
      value: summary.flags.unfulfilled ?? 0,
    },
    {
      key: 'missingVerification',
      label: t('crm.legalRisk.missingVerification'),
      value: summary.flags.missingVerification ?? 0,
    },
    {
      key: 'missingResponsible',
      label: t('crm.legalRisk.missingResponsible'),
      value: summary.flags.missingResponsible ?? 0,
    },
  ];
  const columns = useMemo<ColumnDef<CrmLegalDeadline>[]>(
    () => [
      {
        accessorKey: 'title',
        header: t('crm.legalDeadlines.titleField'),
        cell: ({ row }) => (
          <span className='block max-w-64 truncate' title={row.original.title}>
            {row.original.title}
          </span>
        ),
      },
      {
        accessorKey: 'dueAt',
        header: t('crm.legalDeadlines.dueAt'),
        cell: ({ row }) => (
          <span className='flex flex-col gap-0.5 whitespace-nowrap tabular-nums'>
            <span>{formatDueAt(row.original.dueAt, locale)}</span>
            <span className='text-xs text-muted-foreground'>
              {dueDistanceLabel(row.original.dueAt, new Date(), locale)}
            </span>
          </span>
        ),
      },
      {
        accessorKey: 'caseId',
        header: t('crm.legalDeadlines.case'),
        cell: ({ row }) => (
          <span
            className='block max-w-48 truncate'
            title={caseLabel(row.original.caseId)}
          >
            {caseLabel(row.original.caseId)}
          </span>
        ),
      },
      {
        accessorKey: 'responsibleId',
        header: t('crm.legalDeadlines.responsible'),
        cell: ({ row }) => responsibleName(row.original.responsibleId),
      },
      {
        id: 'risk',
        header: t('crm.legalDeadlines.risk'),
        cell: ({ row }) => (
          <span className='flex flex-wrap gap-1'>
            <RiskLevelBadge level={row.original.risk?.level ?? 'none'} />
            <RiskFlags risk={row.original.risk} />
          </span>
        ),
      },
      {
        accessorKey: 'verificationStatus',
        header: t('crm.legalDeadlines.verificationStatus'),
        cell: ({ row }) => (
          <StatusBadge
            tone={
              VERIFICATION_TONES[row.original.verificationStatus] ?? 'neutral'
            }
          >
            {t(`crm.verificationStatus.${row.original.verificationStatus}`, {
              defaultValue: row.original.verificationStatus,
            })}
          </StatusBadge>
        ),
      },
      {
        accessorKey: 'fulfillmentStatus',
        header: t('crm.legalDeadlines.fulfillmentStatus'),
        cell: ({ row }) => (
          <StatusBadge
            tone={
              FULFILLMENT_TONES[row.original.fulfillmentStatus] ?? 'neutral'
            }
          >
            {t(`crm.fulfillmentStatus.${row.original.fulfillmentStatus}`, {
              defaultValue: row.original.fulfillmentStatus,
            })}
          </StatusBadge>
        ),
      },
      {
        id: 'actions',
        header: () => <span className='sr-only'>{t('crm.actions')}</span>,
        cell: ({ row }) => {
          const deadline = row.original;
          const busy = busyId === deadline.id;
          return (
            <RowActions
              label={t('crm.actionsFor', { subject: deadline.title })}
              actions={[
                {
                  key: 'view',
                  label: t('crm.view'),
                  onClick: () => onOpen(deadline),
                },
                canEdit &&
                  deadline.fulfillmentStatus !== 'in_progress' && {
                    key: 'in-progress',
                    label: t('crm.legalDeadlines.markInProgress'),
                    disabled: busy,
                    onClick: () => onSetStatus(deadline, 'in_progress'),
                  },
                canEdit &&
                  deadline.fulfillmentStatus !== 'fulfilled' && {
                    key: 'fulfilled',
                    label: t('crm.legalDeadlines.markFulfilled'),
                    disabled: busy,
                    onClick: () => onSetStatus(deadline, 'fulfilled'),
                  },
                canEdit &&
                  (deadline.fulfillmentStatus === 'fulfilled' ||
                    deadline.fulfillmentStatus === 'cancelled') && {
                    key: 'reopen',
                    label: t('crm.legalDeadlines.reopen'),
                    disabled: busy,
                    onClick: () => onSetStatus(deadline, 'open'),
                  },
              ]}
            />
          );
        },
      },
    ],
    [
      t,
      locale,
      caseLabel,
      responsibleName,
      canEdit,
      busyId,
      onOpen,
      onSetStatus,
    ],
  );

  // The table owns the same read states as the rest of the page: a failure
  // keeps the rows it already has and offers a retry, an empty register shows
  // its own empty state.
  const listState = error
    ? deadlines.length > 0
      ? 'refresh-failed'
      : 'failed'
    : undefined;
  const showBreakdowns = !loading || deadlines.length > 0;

  return (
    <div className='flex min-w-0 flex-col gap-6'>
      {error ? (
        <Alert variant='destructive'>
          <CircleAlertIcon />
          <AlertTitle>{t('crm.legalDeadlines.loadFailedTitle')}</AlertTitle>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            <span className='min-w-0 break-words'>{error}</span>
            {onRetry ? (
              <Button variant='outline' size='sm' onClick={onRetry}>
                {t('crm.legalDeadlines.retry')}
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className='grid grid-cols-2 gap-4 xl:grid-cols-6'>
        {metrics.map((metric) => (
          <Card key={metric.key} aria-busy={loading || undefined}>
            <CardHeader>
              <CardDescription>{metric.label}</CardDescription>
              <CardTitle className='text-2xl tabular-nums sm:text-3xl'>
                {loading ? (
                  <Skeleton aria-hidden='true' className='h-8 w-10' />
                ) : (
                  metric.value
                )}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      {showBreakdowns ? (
        <div className='grid gap-4 lg:grid-cols-2'>
          <BreakdownCard
            title={t('crm.legalDeadlines.statusBreakdown')}
            description={t('crm.legalDeadlines.statusBreakdownHint')}
            total={summary.total ?? 0}
            entries={LEGAL_FULFILLMENT_STATUSES.map((status) => ({
              key: status,
              label: t(`crm.fulfillmentStatus.${status}`),
              count: summary.byFulfillmentStatus[status] ?? 0,
            }))}
          />
          <BreakdownCard
            title={t('crm.legalDeadlines.severityBreakdown')}
            description={t('crm.legalDeadlines.severityBreakdownHint')}
            total={summary.total ?? 0}
            entries={(
              ['critical', 'warning', 'attention', 'none'] as const
            ).map((level) => ({
              key: level,
              label: t(`crm.legalRiskLevel.${level}`),
              count: summary.byLevel[level] ?? 0,
            }))}
          />
        </div>
      ) : null}
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={loading}
        listState={listState}
        onRetry={onRetry}
        summary={t('crm.legalDeadlines.atRiskCount', { count: rows.length })}
        emptyMessage={
          <Empty>
            <EmptyHeader>
              <ShieldCheckIcon />
              <EmptyTitle>
                {filtered
                  ? t('crm.legalDeadlines.noResults')
                  : t('crm.legalDeadlines.noRisk')}
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        }
        renderCard={(row, card) => {
          const deadline = row.original;
          return (
            <div className='grid min-w-0 gap-2 rounded-lg border p-3'>
              <div className='flex items-start justify-between gap-2'>
                <div className='min-w-0'>
                  <p className='truncate font-medium' title={deadline.title}>
                    {deadline.title}
                  </p>
                  <p className='text-sm text-muted-foreground'>
                    {formatDueAt(deadline.dueAt, locale)} ·{' '}
                    {dueDistanceLabel(deadline.dueAt, new Date(), locale)}
                  </p>
                </div>
                {card.actions}
              </div>
              <div className='flex flex-wrap gap-1.5'>
                <RiskLevelBadge level={deadline.risk?.level ?? 'none'} />
                <RiskFlags risk={deadline.risk} />
              </div>
              <p className='truncate text-sm text-muted-foreground'>
                {caseLabel(deadline.caseId)} ·{' '}
                {responsibleName(deadline.responsibleId)}
              </p>
            </div>
          );
        }}
      />
    </div>
  );
}

function BreakdownCard({
  title,
  description,
  total,
  entries,
}: {
  readonly title: string;
  readonly description: string;
  readonly total: number;
  readonly entries: readonly {
    readonly key: string;
    readonly label: string;
    readonly count: number;
  }[];
}): ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className='grid gap-2'>
          {entries.map((entry) => {
            const percent = total > 0 ? (entry.count / total) * 100 : 0;
            return (
              <li
                key={entry.key}
                className='grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-sm'
              >
                <span className='truncate' title={entry.label}>
                  {entry.label}
                </span>
                <span
                  aria-hidden='true'
                  className='h-2 overflow-hidden rounded-full bg-muted'
                >
                  <span
                    className='block h-full rounded-full bg-primary'
                    style={{ width: `${percent}%` }}
                  />
                </span>
                <span className='tabular-nums text-muted-foreground'>
                  {entry.count}
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
