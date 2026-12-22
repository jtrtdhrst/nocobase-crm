import { ApiClientError, usePageBreadcrumb } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ReactElement, ReactNode } from 'react';
import { useParams } from 'react-router';
import { Loading } from '#components/loading';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RouteChildPage } from '#components/route-child-page';
import { StatusBadge } from '#components/status-badge';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '#components/ui/card';
import { useListData } from '#hooks/use-list-data';
import { useAncestorSearch } from '../../routing/route-context.js';
import type { CrmProjectView } from './model.js';
import { formatProjectDateTime, projectClient } from './project-format.js';
import { projectStatusTone, taskStatusTone } from './project-status.js';
import { useUserName } from './use-user-name.js';

function FieldRow({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-2'>
      <dt className='text-sm text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 text-sm break-words'>{children}</dd>
    </div>
  );
}

/**
 * One delivery project as a full page. It is opened from the projects list and
 * from a customer's won opportunities, so it shows the same status and client
 * as those views and keeps the projects list one breadcrumb away.
 */
export default function CrmProjectDetailPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { projectId = '' } = useParams();
  const request = useListData<{ data: CrmProjectView }>(
    `/crmProjects/${encodeURIComponent(projectId)}/view`,
    { scopes: [`crmProjects/${projectId}`] },
  );
  const view = request.error ? undefined : request.data?.data;
  const errorStatus =
    request.error instanceof ApiClientError ? request.error.status : undefined;
  const ownerName = useUserName(view?.project.ownerId);
  const client = view ? projectClient(view) : undefined;
  const listSearch = useAncestorSearch('/crm/projects', ['q', 'status']);
  usePageBreadcrumb([
    {
      label: t('crm.projects.title'),
      to: { pathname: '/crm/projects', search: listSearch },
    },
    { label: view?.project.title ?? t('crm.projects.details') },
  ]);

  return (
    <RouteChildPage>
      <PageContainer>
        <PageHeader
          eyebrow={t('crm.projects.title')}
          title={view?.project.title ?? t('crm.projects.details')}
          description={t('crm.projects.detailDescription')}
          actions={
            view ? (
              <StatusBadge tone={projectStatusTone(view.project.status)}>
                {t(`crm.projects.statuses.${view.project.status}`)}
              </StatusBadge>
            ) : undefined
          }
        />
        {request.error ? (
          <Alert variant='destructive'>
            <AlertDescription className='flex flex-col items-start gap-2'>
              <p>
                {t(
                  [401, 403, 404].includes(errorStatus ?? 0)
                    ? 'crm.projects.denied'
                    : 'crm.projects.detailLoadFailed',
                )}
              </p>
              {[401, 403, 404].includes(errorStatus ?? 0) ? null : (
                <Button variant='outline' onClick={request.reload}>
                  {t('crm.projects.retry')}
                </Button>
              )}
            </AlertDescription>
          </Alert>
        ) : view ? (
          <div className='grid gap-4 lg:grid-cols-2'>
            <Card>
              <CardHeader>
                <CardTitle className='text-base'>
                  {t('crm.projects.details')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <dl className='grid gap-3'>
                  <FieldRow label={t('crm.projects.status')}>
                    <StatusBadge tone={projectStatusTone(view.project.status)}>
                      {t(`crm.projects.statuses.${view.project.status}`)}
                    </StatusBadge>
                  </FieldRow>
                  <FieldRow label={t('crm.projects.client')}>
                    {client ? (
                      <RecordLink to={client.to}>{client.label}</RecordLink>
                    ) : (
                      '—'
                    )}
                  </FieldRow>
                  <FieldRow label={t('crm.projects.sourceOpportunity')}>
                    {view.opportunity ? (
                      <RecordLink
                        to={`/crm/opportunities/${encodeURIComponent(view.opportunity.id)}/drawer`}
                      >
                        {view.opportunity.title}
                      </RecordLink>
                    ) : (
                      '—'
                    )}
                  </FieldRow>
                  <FieldRow label={t('crm.projects.owner')}>
                    {ownerName ?? '—'}
                  </FieldRow>
                  <FieldRow label={t('crm.projects.createdAt')}>
                    {formatProjectDateTime(
                      view.project.createdAt,
                      i18n.language,
                    )}
                  </FieldRow>
                  <FieldRow label={t('crm.projects.description')}>
                    <span className='whitespace-pre-line'>
                      {view.project.description || '—'}
                    </span>
                  </FieldRow>
                </dl>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className='text-base'>
                  {t('crm.projects.deliveryTasks')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {view.tasks.length ? (
                  <ul className='divide-y divide-border'>
                    {view.tasks.map((task) => (
                      <li
                        key={task.id}
                        className='flex min-w-0 flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0'
                      >
                        <span
                          className='min-w-0 flex-1 truncate'
                          title={task.subject}
                        >
                          {task.subject}
                        </span>
                        <StatusBadge tone={taskStatusTone(task.status)}>
                          {t(`crm.status.${task.status}`)}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className='text-sm text-muted-foreground'>
                    {t('crm.projects.noTasks')}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        ) : (
          <Loading label={t('crm.projects.loading')} className='min-h-32' />
        )}
      </PageContainer>
    </RouteChildPage>
  );
}
