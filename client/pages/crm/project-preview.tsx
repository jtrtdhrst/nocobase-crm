import { ApiClientError, useApiClient, useToaster } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useState, type ReactElement, type ReactNode } from 'react';
import { useLocation, useOutletContext, useParams } from 'react-router';
import { Loading } from '#components/loading';
import { PendingButton } from '#components/pending-button';
import { RouteDrawer } from '#components/route-drawer';
import { StatusBadge } from '#components/status-badge';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { RecordLink } from '#components/record-link';
import { useListData } from '#hooks/use-list-data';
import {
  createCrmRecord,
  CRM_PROJECT_STATUSES,
  updateCrmProject,
  type CrmProjectView,
} from './model.js';
import { formatProjectDateTime, projectClient } from './project-format.js';
import { projectStatusTone, taskStatusTone } from './project-status.js';
import { CrmFormDialog, CrmSelectField, CrmTextField } from './shared.js';
import { useUserName } from './use-user-name.js';

interface ProjectPreviewContext {
  readonly refreshProjects: () => Promise<void>;
}

function DetailRow({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-2'>
      <dt className='text-sm text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 break-words'>{children}</dd>
    </div>
  );
}

export default function CrmProjectPreview(): ReactElement {
  const { t, i18n } = useTranslation();
  const { id = '' } = useParams();
  const location = useLocation();
  const context = useOutletContext<ProjectPreviewContext>();
  const api = useApiClient();
  const toaster = useToaster();
  const request = useListData<{ data: CrmProjectView }>(
    `/crmProjects/${encodeURIComponent(id)}/view`,
    { scopes: [`crmProjects/${id}`] },
  );
  const view = request.error ? undefined : request.data?.data;
  const errorStatus =
    request.error instanceof ApiClientError ? request.error.status : undefined;
  const canEdit = useCan({
    resource: { type: 'composite', id: 'crm.projects' },
    action: 'edit',
  });
  const canCreateTask = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });
  const ownerName = useUserName(view?.project.ownerId);
  const client = view ? projectClient(view) : undefined;
  // Until the selector is touched, the saved status is the shown one; keeping a
  // draft instead of copying it into state from an effect avoids a second render.
  const [statusDraft, setStatusDraft] = useState<string | null>(null);
  const status = statusDraft ?? view?.project.status ?? '';
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskForm, setTaskForm] = useState({ subject: '' });
  const [creatingTask, setCreatingTask] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);

  const saveStatus = async (): Promise<void> => {
    if (!view || !status || status === view.project.status) return;
    setSavingStatus(true);
    setStatusError(null);
    try {
      await updateCrmProject(api, view.project.id, { status });
      setStatusDraft(null);
      request.reload();
      await context.refreshProjects();
      toaster.show({
        type: 'success',
        title: t('crm.projects.statusSaved'),
      });
    } catch {
      setStatusError(t('crm.projects.saveFailed'));
    } finally {
      setSavingStatus(false);
    }
  };

  const addTask = async (): Promise<void> => {
    if (!taskForm.subject.trim() || creatingTask) return;
    setCreatingTask(true);
    setTaskError(null);
    try {
      await createCrmRecord(api, 'crmTasks', {
        subject: taskForm.subject.trim(),
        projectId: id,
      });
      setTaskOpen(false);
      setTaskForm({ subject: '' });
      request.reload();
      toaster.show({ type: 'success', title: t('crm.projects.taskCreated') });
    } catch {
      setTaskError(t('crm.projects.taskCreateFailed'));
    } finally {
      setCreatingTask(false);
    }
  };

  return (
    <RouteDrawer
      title={view?.project.title ?? t('crm.projects.preview')}
      className='sm:max-w-3xl'
    >
      {request.error ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-col items-start gap-2'>
            <p>
              {t(
                [401, 403, 404].includes(errorStatus ?? 0)
                  ? 'crm.projects.denied'
                  : 'crm.projects.loadFailed',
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
        <div className='grid min-w-0 gap-6' data-testid='project-preview'>
          <section className='flex min-w-0 flex-col gap-3'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <h3 className='text-sm font-medium'>
                {t('crm.projects.overview')}
              </h3>
              <RecordLink
                to={{
                  pathname: `/crm/projects/${encodeURIComponent(id)}`,
                  search: location.search,
                }}
              >
                {t('crm.projects.openFullPage')}
              </RecordLink>
            </div>
            <dl className='grid gap-3'>
              <DetailRow label={t('crm.projects.status')}>
                <StatusBadge tone={projectStatusTone(view.project.status)}>
                  {t(`crm.projects.statuses.${view.project.status}`)}
                </StatusBadge>
              </DetailRow>
              <DetailRow label={t('crm.projects.client')}>
                {client ? (
                  <RecordLink to={client.to}>{client.label}</RecordLink>
                ) : (
                  '—'
                )}
              </DetailRow>
              <DetailRow label={t('crm.projects.sourceOpportunity')}>
                {view.opportunity ? (
                  <RecordLink
                    to={`/crm/opportunities/${view.opportunity.id}/drawer`}
                  >
                    {view.opportunity.title}
                  </RecordLink>
                ) : (
                  '—'
                )}
              </DetailRow>
              <DetailRow label={t('crm.projects.owner')}>
                {ownerName ?? '—'}
              </DetailRow>
              <DetailRow label={t('crm.projects.createdAt')}>
                {formatProjectDateTime(view.project.createdAt, i18n.language)}
              </DetailRow>
              <DetailRow label={t('crm.projects.description')}>
                <span className='whitespace-pre-line'>
                  {view.project.description || '—'}
                </span>
              </DetailRow>
            </dl>
            {canEdit.can ? (
              <div className='flex flex-col gap-2'>
                <div className='flex flex-wrap items-end gap-2'>
                  <div className='min-w-48 flex-1'>
                    <CrmSelectField
                      label={t('crm.projects.changeStatus')}
                      name='project-status'
                      value={status}
                      onChange={setStatusDraft}
                      options={CRM_PROJECT_STATUSES.map((option) => ({
                        value: option,
                        label: t(`crm.projects.statuses.${option}`),
                      }))}
                    />
                  </div>
                  <PendingButton
                    type='button'
                    busy={savingStatus}
                    disabled={!status || status === view.project.status}
                    onClick={() => void saveStatus()}
                  >
                    {t('crm.save')}
                  </PendingButton>
                </div>
                {statusError ? (
                  <p className='text-sm text-destructive' role='alert'>
                    {statusError}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className='flex min-w-0 flex-col gap-3 border-t pt-5'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <h3 className='text-sm font-medium'>
                {t('crm.projects.deliveryTasks')}
              </h3>
              {canCreateTask.can ? (
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => {
                    setTaskForm({ subject: '' });
                    setTaskError(null);
                    setTaskOpen(true);
                  }}
                >
                  {t('crm.projects.newTask')}
                </Button>
              ) : null}
            </div>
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
          </section>
        </div>
      ) : (
        <Loading label={t('crm.projects.loading')} className='min-h-24' />
      )}
      <CrmFormDialog
        open={taskOpen}
        onOpenChange={(open) => {
          setTaskOpen(open);
          if (!open) setTaskError(null);
        }}
        title={t('crm.projects.newTask')}
        onSubmit={addTask}
      >
        <CrmTextField
          label={t('crm.tasks.subject')}
          name='project-task-subject'
          required
          error={taskError}
          value={taskForm.subject}
          onChange={(value) => {
            setTaskForm((current) => ({ ...current, subject: value }));
            setTaskError(null);
          }}
        />
      </CrmFormDialog>
    </RouteDrawer>
  );
}
