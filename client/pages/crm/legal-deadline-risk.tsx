import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { ShieldCheckIcon } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Empty, EmptyHeader, EmptyTitle } from '#components/ui/empty';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#components/ui/card';
import type { CrmLegalDeadline, CrmLegalDeadlineRisk } from './model.js';
import {
  atRiskDeadlines,
  dueDistanceLabel,
  formatDueAt,
  LEGAL_FULFILLMENT_STATUSES,
  RISK_FLAG_TONES,
  RISK_LEVEL_TONES,
  summarizeDeadlineRisk,
} from './legal-deadline-utils.js';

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
      {risk.flags.map((flag) => (
        <StatusBadge key={flag} tone={RISK_FLAG_TONES[flag] ?? 'neutral'}>
          {t(`crm.legalRisk.${flag}`)}
        </StatusBadge>
      ))}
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
            <StatusBadge
              tone={RISK_LEVEL_TONES[row.original.risk?.level ?? 'none']}
            >
              {t(`crm.legalRiskLevel.${row.original.risk?.level ?? 'none'}`)}
            </StatusBadge>
            <RiskFlags risk={row.original.risk} />
          </span>
        ),
      },
      {
        accessorKey: 'fulfillmentStatus',
        header: t('crm.legalDeadlines.fulfillmentStatus'),
        cell: ({ row }) => (
          <StatusBadge
            tone={
              row.original.fulfillmentStatus === 'fulfilled'
                ? 'success'
                : row.original.fulfillmentStatus === 'cancelled'
                  ? 'neutral'
                  : 'info'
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

  return (
    <div className='flex flex-col gap-6'>
      <div className='grid grid-cols-2 gap-4 xl:grid-cols-6'>
        {metrics.map((metric) => (
          <Card key={metric.key}>
            <CardHeader>
              <CardDescription>{metric.label}</CardDescription>
              <CardTitle className='text-2xl tabular-nums sm:text-3xl'>
                {metric.value}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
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
          entries={(['critical', 'warning', 'attention', 'none'] as const).map(
            (level) => ({
              key: level,
              label: t(`crm.legalRiskLevel.${level}`),
              count: summary.byLevel[level] ?? 0,
            }),
          )}
        />
      </div>
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        summary={t('crm.legalDeadlines.atRiskCount', { count: rows.length })}
        emptyMessage={
          <Empty>
            <EmptyHeader>
              <ShieldCheckIcon />
              <EmptyTitle>{t('crm.legalDeadlines.noRisk')}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        }
        renderCard={(row, card) => {
          const deadline = row.original;
          return (
            <div className='grid gap-2 rounded-lg border p-3'>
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
                <StatusBadge
                  tone={RISK_LEVEL_TONES[deadline.risk?.level ?? 'none']}
                >
                  {t(`crm.legalRiskLevel.${deadline.risk?.level ?? 'none'}`)}
                </StatusBadge>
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
