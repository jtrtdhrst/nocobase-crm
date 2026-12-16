import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Users,
  ListTodo,
  RefreshCw,
  Target,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';

import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '#components/ui/card';

import {
  OPPORTUNITY_STAGES,
  useCrmRows,
  type CrmCompany,
  type CrmContact,
  type CrmLead,
  type CrmOpportunity,
  type CrmTask,
} from '../crm/model.js';

interface MetricCardProps {
  readonly title: string;
  readonly value: string | number;
  readonly description: string;
  readonly icon: LucideIcon;
  readonly href?: string;
  readonly openLabel: string;
}

const STAGE_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  new: 'info',
  qualified: 'info',
  proposal: 'warning',
  negotiation: 'warning',
  won: 'success',
  lost: 'neutral',
};

const OPEN_TASK_STATUSES = new Set(['open', 'in_progress']);
const FINAL_OPPORTUNITY_STAGES = new Set(['won', 'lost']);

export default function HomePage(): ReactElement {
  const { t } = useTranslation();

  // The home page is reachable by every signed-in user. Query only the records
  // their CRM view grants allow; the server still applies the corresponding
  // row scopes to every repository request.
  const canViewOpportunities = useCan({
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'view',
  }).can;
  const canViewLeads = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'view',
  }).can;
  const canViewTasks = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'view',
  }).can;
  const canViewCompanies = useCan({
    resource: { type: 'composite', id: 'crm.companies' },
    action: 'view',
  }).can;
  const canViewContacts = useCan({
    resource: { type: 'composite', id: 'crm.contacts' },
    action: 'view',
  }).can;

  const opportunities = useCrmRows<CrmOpportunity>('crmOpportunities', {
    limit: 100,
    enabled: canViewOpportunities,
  });
  const leads = useCrmRows<CrmLead>('crmLeads', {
    limit: 100,
    enabled: canViewLeads,
  });
  const tasks = useCrmRows<CrmTask>('crmTasks', {
    limit: 100,
    enabled: canViewTasks,
  });
  const companies = useCrmRows<CrmCompany>('crmCompanies', {
    limit: 100,
    enabled: canViewCompanies,
  });
  const contacts = useCrmRows<CrmContact>('crmContacts', {
    limit: 100,
    enabled: canViewContacts,
  });

  const sources = [
    { enabled: canViewOpportunities, query: opportunities },
    { enabled: canViewLeads, query: leads },
    { enabled: canViewTasks, query: tasks },
    { enabled: canViewCompanies, query: companies },
    { enabled: canViewContacts, query: contacts },
  ];
  const loading = sources.some(({ enabled, query }) => enabled && query.loading);
  const hasErrors = sources.some(({ enabled, query }) => enabled && query.error);
  const hasVisibleData = sources.some(({ enabled }) => enabled);

  const activeOpportunities = opportunities.rows.filter(
    (opportunity) => !FINAL_OPPORTUNITY_STAGES.has(opportunity.stage),
  );
  const pendingLeads = leads.rows.filter(
    (lead) =>
      !lead.convertedOpportunityId &&
      !lead.convertedAt &&
      !lead.rejectedAt,
  );
  const openTasks = tasks.rows.filter((task) =>
    OPEN_TASK_STATUSES.has(task.status),
  );
  const today = new Date();
  const overdueTasks = openTasks.filter(
    (task) => task.dueAt && new Date(task.dueAt).getTime() < today.getTime(),
  );

  const companyNames = new Map(
    companies.rows.map((company) => [company.id, company.name]),
  );
  const stageCounts = OPPORTUNITY_STAGES.map((stage) => ({
    stage,
    count: opportunities.rows.filter((item) => item.stage === stage).length,
  }));
  const nextOpportunities = [...activeOpportunities]
    .sort((left, right) =>
      dateSortValue(left.expectedCloseDate).localeCompare(
        dateSortValue(right.expectedCloseDate),
      ),
    )
    .slice(0, 5);
  const upcomingTasks = [...openTasks]
    .sort((left, right) => taskSortValue(left.dueAt) - taskSortValue(right.dueAt))
    .slice(0, 5);

  const refresh = (): void => {
    void Promise.all(sources.map(({ enabled, query }) =>
      enabled ? query.reload() : Promise.resolve(),
    ));
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('home.dashboardTitle')}
        description={t('home.dashboardDescription')}
        actions={
          <Button
            variant='outline'
            onClick={refresh}
            disabled={loading || !hasVisibleData}
          >
            <RefreshCw data-icon='inline-start' aria-hidden='true' />
            {t('home.refresh')}
          </Button>
        }
      />

      {hasErrors ? (
        <p className='text-sm text-destructive' role='alert'>
          {t('home.loadFailed')}
        </p>
      ) : null}

      {!hasVisibleData ? (
        <Card>
          <CardContent className='py-8 text-sm text-muted-foreground'>
            {t('home.noAccess')}
          </CardContent>
        </Card>
      ) : null}

      <section
        aria-label={t('home.keyMetrics')}
        className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'
      >
        <MetricCard
          title={t('home.openOpportunities')}
          value={metricValue(canViewOpportunities, opportunities.loading, opportunities.error, activeOpportunities.length)}
          description={t('home.openOpportunitiesDescription')}
          icon={Target}
          openLabel={t('home.open')}
          href={canViewOpportunities ? '/crm/opportunities' : undefined}
        />
        <MetricCard
          title={t('home.leadsToReview')}
          value={metricValue(canViewLeads, leads.loading, leads.error, pendingLeads.length)}
          description={t('home.leadsToReviewDescription')}
          icon={Users}
          openLabel={t('home.open')}
          href={canViewLeads ? '/crm/opportunities/leads' : undefined}
        />
        <MetricCard
          title={t('home.openTasks')}
          value={metricValue(canViewTasks, tasks.loading, tasks.error, openTasks.length)}
          description={t('home.overdueTasksDescription', { count: overdueTasks.length })}
          icon={ListTodo}
          openLabel={t('home.open')}
          href={canViewTasks ? '/crm/tasks' : undefined}
        />
        <MetricCard
          title={t('home.companies')}
          value={metricValue(canViewCompanies, companies.loading, companies.error, companies.rows.length)}
          description={t('home.companiesDescription', { contacts: canViewContacts ? contacts.rows.length : '—' })}
          icon={Building2}
          openLabel={t('home.open')}
          href={canViewCompanies ? '/crm/companies' : undefined}
        />
      </section>

      <section className='grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]'>
        <Card>
          <CardHeader>
            <CardTitle>{t('home.pipelineTitle')}</CardTitle>
            <CardDescription>{t('home.pipelineDescription')}</CardDescription>
            <CardAction>
              {canViewOpportunities ? (
                <Button
                  variant='ghost'
                  size='sm'
                  nativeButton={false}
                  render={<Link to='/crm/opportunities' />}
                >
                  {t('home.viewAll')}
                  <ArrowRight data-icon='inline-end' aria-hidden='true' />
                </Button>
              ) : null}
            </CardAction>
          </CardHeader>
          <CardContent className='space-y-4'>
            {!canViewOpportunities ? (
              <p className='text-sm text-muted-foreground'>{t('home.notAvailable')}</p>
            ) : loading && opportunities.loading ? (
              <p className='text-sm text-muted-foreground' role='status'>{t('home.loading')}</p>
            ) : opportunities.error ? (
              <p className='text-sm text-muted-foreground'>{t('home.sectionUnavailable')}</p>
            ) : opportunities.rows.length === 0 ? (
              <p className='text-sm text-muted-foreground'>{t('home.noOpportunities')}</p>
            ) : (
              stageCounts.map(({ stage, count }) => {
                const percent = opportunities.rows.length
                  ? Math.round((count / opportunities.rows.length) * 100)
                  : 0;
                return (
                  <div key={stage} className='space-y-1.5'>
                    <div className='flex items-center justify-between gap-3 text-sm'>
                      <span className='font-medium'>{t(`crm.stage.${stage}`)}</span>
                      <span className='tabular-nums text-muted-foreground'>{count}</span>
                    </div>
                    <div
                      className='h-2 overflow-hidden rounded-full bg-muted'
                      role='img'
                      aria-label={t('home.stageProgress', {
                        stage: t(`crm.stage.${stage}`),
                        count,
                        percent,
                      })}
                    >
                      <div
                        className='h-full rounded-full bg-primary transition-[width]'
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('home.tasksTitle')}</CardTitle>
            <CardDescription>{t('home.tasksDescription')}</CardDescription>
            <CardAction>
              {canViewTasks ? (
                <Button
                  variant='ghost'
                  size='sm'
                  nativeButton={false}
                  render={<Link to='/crm/tasks' />}
                >
                  {t('home.viewAll')}
                  <ArrowRight data-icon='inline-end' aria-hidden='true' />
                </Button>
              ) : null}
            </CardAction>
          </CardHeader>
          <CardContent>
            {!canViewTasks ? (
              <p className='text-sm text-muted-foreground'>{t('home.notAvailable')}</p>
            ) : tasks.loading ? (
              <p className='text-sm text-muted-foreground' role='status'>{t('home.loading')}</p>
            ) : tasks.error ? (
              <p className='text-sm text-muted-foreground'>{t('home.sectionUnavailable')}</p>
            ) : upcomingTasks.length === 0 ? (
              <p className='text-sm text-muted-foreground'>{t('home.noTasks')}</p>
            ) : (
              <ul className='divide-y divide-border'>
                {upcomingTasks.map((task) => (
                  <li key={task.id} className='flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0'>
                    <div className='min-w-0'>
                      <p className='truncate text-sm font-medium'>{task.subject}</p>
                      <p className='mt-1 truncate text-xs text-muted-foreground'>
                        {task.companyId ? companyNames.get(task.companyId) ?? t('home.companyUnavailable') : t('home.noCompany')}
                      </p>
                    </div>
                    <div className='flex shrink-0 flex-col items-end gap-1'>
                      <StatusBadge tone={task.status === 'in_progress' ? 'warning' : 'info'}>
                        {t(`crm.status.${task.status}`)}
                      </StatusBadge>
                      <span className='text-xs tabular-nums text-muted-foreground'>
                        {task.dueAt ? formatDate(task.dueAt) : t('home.noDueDate')}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>{t('home.opportunitiesTitle')}</CardTitle>
          <CardDescription>{t('home.opportunitiesDescription')}</CardDescription>
          <CardAction>
            {canViewOpportunities ? (
              <Button
                variant='ghost'
                size='sm'
                nativeButton={false}
                render={<Link to='/crm/opportunities' />}
              >
                {t('home.viewAll')}
                <ArrowRight data-icon='inline-end' aria-hidden='true' />
              </Button>
            ) : null}
          </CardAction>
        </CardHeader>
        <CardContent>
          {!canViewOpportunities ? (
            <p className='text-sm text-muted-foreground'>{t('home.notAvailable')}</p>
          ) : opportunities.loading ? (
            <p className='text-sm text-muted-foreground' role='status'>{t('home.loading')}</p>
          ) : opportunities.error ? (
            <p className='text-sm text-muted-foreground'>{t('home.sectionUnavailable')}</p>
          ) : nextOpportunities.length === 0 ? (
            <p className='text-sm text-muted-foreground'>{t('home.noOpportunities')}</p>
          ) : (
            <ul className='divide-y divide-border'>
              {nextOpportunities.map((opportunity) => (
                <li key={opportunity.id} className='flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0'>
                  <div className='min-w-0'>
                    <p className='truncate text-sm font-medium'>{opportunity.title}</p>
                    <p className='mt-1 truncate text-xs text-muted-foreground'>
                      {companyNames.get(opportunity.companyId) ?? t('home.companyUnavailable')}
                    </p>
                  </div>
                  <div className='flex shrink-0 flex-col items-end gap-1'>
                    <StatusBadge tone={STAGE_TONES[opportunity.stage] ?? 'neutral'}>
                      {t(`crm.stage.${opportunity.stage}`, { defaultValue: opportunity.stage })}
                    </StatusBadge>
                    <span className='text-xs tabular-nums text-muted-foreground'>
                      {opportunity.expectedCloseDate
                        ? formatDate(opportunity.expectedCloseDate)
                        : t('home.noTargetDate')}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
        <CardFooter className='justify-between gap-3'>
          <div className='flex items-center gap-2 text-xs text-muted-foreground'>
            <CalendarDays aria-hidden='true' className='size-4' />
            {t('home.footerNote')}
          </div>
          {canViewLeads ? (
            <Button
              size='sm'
              nativeButton={false}
              render={<Link to='/crm/opportunities/leads' />}
            >
              {t('home.reviewLeads')}
            </Button>
          ) : null}
        </CardFooter>
      </Card>
    </PageContainer>
  );
}

function MetricCard({
  title,
  value,
  description,
  icon: Icon,
  href,
  openLabel,
}: MetricCardProps): ReactElement {
  return (
    <Card className='min-w-0 transition-[box-shadow,background-color] hover:bg-hover hover:shadow-sm'>
      <CardHeader className='grid-cols-[minmax(0,1fr)_auto]'>
        <CardDescription>{title}</CardDescription>
        <span className='row-span-2 grid size-10 place-items-center rounded-lg bg-primary/8 text-primary'>
          <Icon aria-hidden='true' className='size-5' />
        </span>
        <CardTitle className='text-3xl font-semibold tabular-nums'>
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className='min-h-10 text-xs leading-5 text-muted-foreground'>
          {description}
        </p>
      </CardContent>
      {href ? (
        <CardFooter className='mt-auto justify-end'>
          <Link
            to={href}
            className='inline-flex items-center gap-1 text-xs font-medium text-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring'
          >
            <span>{openLabel}</span>
            <ArrowRight aria-hidden='true' className='size-3.5' />
          </Link>
        </CardFooter>
      ) : null}
    </Card>
  );
}

function metricValue(
  allowed: boolean,
  loading: boolean,
  error: string | null,
  value: number,
): string | number {
  if (!allowed || error) return '—';
  return loading ? '…' : value;
}

function dateSortValue(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : '9999-12-31';
}

function taskSortValue(value: string | null | undefined): number {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
}

function formatDate(value: string): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`)
    : new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed);
}
