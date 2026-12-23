import {
  ApiClientError,
  useApiClient,
  usePageBreadcrumb,
} from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect, useState, type ReactElement } from 'react';
import { useParams } from 'react-router';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '#components/ui/card';
import { Loading } from '#components/loading';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { StatusBadge } from '#components/status-badge';
import { useAncestorSearch } from '../../routing/route-context.js';
import { getCrmProject, type CrmProject } from './project-model.js';

/** The public filters of the projects list (`projects.tsx`), so this page's breadcrumb returns to the same view. */
const PROJECT_LIST_KEYS = ['q', 'status'] as const;

export default function CrmProjectDetailPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const { projectId = '' } = useParams();
  const [project, setProject] = useState<CrmProject | null>(null);
  const [error, setError] = useState<number | undefined>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getCrmProject(api, projectId).then(
      (next) => {
        if (!active) return;
        setProject(next);
        setError(undefined);
        setLoading(false);
      },
      (cause: unknown) => {
        if (!active) return;
        setError(cause instanceof ApiClientError ? cause.status : undefined);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [api, attempt, projectId]);

  // This page is a detail outside the list's route tree, so it declares the whole trail itself: the
  // list with its public filters, then the record (its kind's title until the record loads).
  const projectListSearch = useAncestorSearch(
    '/crm/projects',
    PROJECT_LIST_KEYS,
  );
  usePageBreadcrumb([
    {
      label: t('crm.projects.title'),
      to: { pathname: '/crm/projects', search: projectListSearch },
    },
    { label: project?.title ?? t('crm.projects.projectTitle') },
  ]);

  if (loading && !project) {
    return (
      <PageContainer>
        <Loading label={t('crm.projects.loading')} className='min-h-32' />
      </PageContainer>
    );
  }
  if (!project) {
    return (
      <PageContainer>
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-col items-start gap-2'>
            <p>
              {t(
                error === 404 || error === 403
                  ? 'crm.projects.denied'
                  : 'crm.projects.detailLoadFailed',
              )}
            </p>
            <Button
              variant='outline'
              onClick={() => {
                setLoading(true);
                setAttempt((n) => n + 1);
              }}
            >
              {t('crm.customers.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('crm.projects.title')}
        title={project.title}
        description={t('crm.projects.detailDescription')}
      />
      <div className='grid gap-4 lg:grid-cols-2'>
        <Card>
          <CardHeader>
            <CardTitle className='text-base'>
              {t('crm.projects.details')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className='grid gap-3'>
              <div className='grid grid-cols-[10rem_1fr] gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.projects.status')}
                </dt>
                <dd>
                  <StatusBadge tone='info'>
                    {t(`crm.projects.statuses.${project.status}`)}
                  </StatusBadge>
                </dd>
              </div>
              <div className='grid grid-cols-[10rem_1fr] gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.projects.sourceOpportunity')}
                </dt>
                <dd className='text-sm'>
                  <RecordLink
                    to={`/crm/opportunities/${encodeURIComponent(project.sourceOpportunityId)}/drawer`}
                  >
                    {project.sourceOpportunityId}
                  </RecordLink>
                </dd>
              </div>
              <div className='grid grid-cols-[10rem_1fr] gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.projects.company')}
                </dt>
                <dd className='text-sm'>
                  {project.companyId ? (
                    <RecordLink
                      to={`/crm/customers/company/${encodeURIComponent(project.companyId)}`}
                    >
                      {project.companyId}
                    </RecordLink>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div className='grid grid-cols-[10rem_1fr] gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.projects.contact')}
                </dt>
                <dd className='text-sm'>
                  {project.contactId ? (
                    <RecordLink
                      to={`/crm/customers/contact/${encodeURIComponent(project.contactId)}`}
                    >
                      {project.contactId}
                    </RecordLink>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div className='grid grid-cols-[10rem_1fr] gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.projects.createdAt')}
                </dt>
                <dd className='text-sm'>{project.createdAt}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
