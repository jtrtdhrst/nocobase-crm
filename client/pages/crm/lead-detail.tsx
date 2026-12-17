import { createUuid, useSubmission, useToaster } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from 'react-router';
import { RouteDrawer } from '#components/route-drawer';
import { useRouteOverlay } from '#components/use-route-overlay';
import { PendingButton } from '#components/pending-button';
import { Button } from '#components/ui/button';
import { Link } from 'react-router';
import { StatusBadge } from '#components/status-badge';
import { announceDataChange } from '#hooks/use-data-changes';
import {
  getCrmLeadTasks,
  convertCrmLead,
  rejectCrmLead,
  type CrmLead,
  type CrmTask,
} from './model.js';
import type {
  LeadDetailOutletContext,
  LeadsInboxOutletContext,
} from './leads-context.js';
import { leadLabelTone, leadLabels } from './lead-utils.js';

export default function CrmLeadDetailPage(): ReactElement {
  const { t } = useTranslation();
  const { leadId } = useParams();
  const context = useOutletContext<LeadsInboxOutletContext>();
  const { session } = useAuthentication();
  const navigate = useNavigate();
  const location = useLocation();
  const toaster = useToaster();
  const lead = context.leads.find((item) => item.id === leadId);
  const [tasks, setTasks] = useState<readonly CrmTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const viewRelatedPermission = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'viewRelated',
  });
  const { can: canEditLead } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'edit',
  });
  const { can: canLinkTask } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'linkTask',
  });
  const { can: canCreateTask } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });
  const { can: canEditTask } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'edit',
  });
  const { can: canConvertLead } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'convert',
  });
  const { can: canCreateOpportunity } = useCan({
    resource: { type: 'composite', id: 'crm.opportunities' },
    action: 'create',
  });
  const userId = session?.user.id ? String(session.user.id) : '';
  const conversion = useSubmission({
    scope: `${userId || 'signed-in-user'}:crm.leads:convert:${leadId ?? 'missing'}`,
  });

  const refreshTasks = useCallback(async (): Promise<void> => {
    if (!leadId) return;
    try {
      setTasks(await getCrmLeadTasks(context.api, leadId));
      setTasksError(false);
    } catch {
      setTasksError(true);
    } finally {
      setTasksLoading(false);
    }
  }, [context.api, leadId]);

  useEffect(() => {
    if (!viewRelatedPermission.can || !leadId) return;
    let active = true;
    void getCrmLeadTasks(context.api, leadId).then(
      (result) => {
        if (!active) return;
        setTasks(result);
        setTasksError(false);
        setTasksLoading(false);
      },
      () => {
        if (!active) return;
        setTasksError(true);
        setTasksLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [context.api, leadId, viewRelatedPermission.can]);

  const convert = async (): Promise<void> => {
    if (!lead) return;
    try {
      const saved = await conversion.run(
        { leadId: lead.id },
        async (key, signal, input) => {
          await convertCrmLead(context.api, input.leadId, key, signal);
          return { saved: true };
        },
      );
      if (!saved) return;
      announceDataChange({
        scopes: ['crmLeads', 'crmOpportunities'],
      });
      await Promise.all([
        context.refreshLeads(),
        context.refreshOpportunities(),
      ]);
      toaster.show({
        type: 'success',
        title: t('crm.leads.conversionCreated'),
      });
    } catch {
      toaster.show({ type: 'error', title: t('crm.leads.conversionFailed') });
    }
  };

  const reject = async (): Promise<void> => {
    if (!lead) return;
    setRejecting(true);
    try {
      await rejectCrmLead(
        context.api,
        lead.id,
        `${Date.now()}.${createUuid()}`,
        new AbortController().signal,
      );
      announceDataChange({ scopes: ['crmLeads'] });
      await context.refreshLeads();
      toaster.show({ type: 'success', title: t('crm.leads.rejected') });
    } catch {
      toaster.show({ type: 'error', title: t('crm.leads.rejectionFailed') });
    } finally {
      setRejecting(false);
    }
  };

  const companyName = lead?.companyId
    ? context.companies.find((company) => company.id === lead.companyId)?.name
    : undefined;
  const contactName = lead?.contactId
    ? context.contacts
        .map((contact) => ({
          id: contact.id,
          name: `${contact.firstName} ${contact.lastName}`.trim(),
        }))
        .find((contact) => contact.id === lead.contactId)?.name
    : undefined;
  const canCreateOrLinkTask = Boolean(
    lead &&
    (viewRelatedPermission.can ||
      viewRelatedPermission.isPending ||
      canCreateTask ||
      (canLinkTask && canEditTask)),
  );
  const detailContext: LeadDetailOutletContext | null = lead
    ? {
        ...context,
        lead,
        tasks: viewRelatedPermission.can ? tasks : [],
        tasksLoading: viewRelatedPermission.can && tasksLoading,
        tasksError: viewRelatedPermission.can && tasksError,
        refreshTasks,
      }
    : null;

  return (
    <RouteDrawer
      title={lead?.title ?? t('crm.leads.title')}
      className='data-[side=right]:sm:max-w-xl'
      footer={
        lead ? (
          <LeadDetailFooter
            lead={lead}
            mayConvert={canConvertLead && canCreateOpportunity}
            canRejectLead={canEditLead}
            rejecting={rejecting}
            busy={conversion.submitting}
            onConvert={() => void convert()}
            onReject={() => void reject()}
          />
        ) : null
      }
    >
      {context.loading ? (
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      ) : context.errorStatus ? (
        <p className='text-sm text-destructive' role='alert'>
          {context.errorStatus === 403
            ? t('crm.leads.forbidden')
            : t('crm.leads.failed')}
        </p>
      ) : !lead ? (
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.leads.notFound')}
        </p>
      ) : (
        <div className='grid gap-5'>
          <dl className='grid gap-3'>
            <LeadDetailValue
              label={t('crm.leads.contact')}
              value={contactName}
            />
            <LeadDetailValue
              label={t('crm.leads.company')}
              value={companyName}
            />
            {lead?.sourceMailSender ? (
              <LeadDetailValue
                label={t('crm.leads.sourceSender')}
                value={lead.sourceMailSender}
              />
            ) : null}
            {lead?.sourceMailReceivedAt ? (
              <LeadDetailValue
                label={t('crm.leads.sourceReceivedAt')}
                value={new Date(lead.sourceMailReceivedAt).toLocaleString()}
              />
            ) : null}
            {lead?.sourceMailMessageId ? (
              <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.leads.sourceMessage')}
                </dt>
                <dd>
                  <Link to='/mail' className='underline'>
                    {t('crm.leads.openOriginalMail')}
                  </Link>
                </dd>
              </div>
            ) : null}
            <LeadDetailValue
              label={t('crm.leads.prospectStatus')}
              value={t(`crm.prospectStatus.${lead.prospectStatus ?? 'new'}`)}
            />
            {lead.intakeSource ? (
              <LeadDetailValue
                label={t('crm.leads.intakeSource')}
                value={t(`crm.leads.intakeSources.${lead.intakeSource}`)}
              />
            ) : null}
            {lead.intakeSummary ? (
              <div className='grid gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.leads.intakeSummary')}
                </dt>
                <dd className='min-w-0 break-words text-sm'>
                  {lead.intakeSummary}
                </dd>
              </div>
            ) : null}
            {lead.requestedOutcome ? (
              <div className='grid gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.leads.requestedOutcome')}
                </dt>
                <dd className='min-w-0 break-words text-sm'>
                  {lead.requestedOutcome}
                </dd>
              </div>
            ) : null}
            <div className='grid gap-2'>
              <dt className='text-sm text-muted-foreground'>
                {t('crm.leads.labels')}
              </dt>
              <dd className='flex flex-wrap items-center gap-2'>
                {leadLabels(lead).length > 0 ? (
                  leadLabels(lead).map((label) => (
                    <StatusBadge
                      key={label}
                      tone={leadLabelTone(label)}
                      title={label}
                    >
                      {label}
                    </StatusBadge>
                  ))
                ) : (
                  <span className='text-muted-foreground'>—</span>
                )}
                {canEditLead ? (
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    onClick={() =>
                      void navigate({
                        pathname: 'edit-labels',
                        search: location.search,
                      })
                    }
                  >
                    {t('crm.leads.editDetails')}
                  </Button>
                ) : null}
              </dd>
            </div>
            {lead.rejectedAt ? (
              <div className='grid gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.leads.status')}
                </dt>
                <dd>
                  <StatusBadge tone='warning'>
                    {t('crm.leads.rejectedState')}
                  </StatusBadge>
                </dd>
              </div>
            ) : lead.convertedOpportunityId ? (
              <div className='grid gap-2'>
                <dt className='text-sm text-muted-foreground'>
                  {t('crm.leads.status')}
                </dt>
                <dd>
                  <StatusBadge tone='success'>
                    {t('crm.leads.converted')}
                  </StatusBadge>
                </dd>
              </div>
            ) : null}
          </dl>

          {canCreateOrLinkTask ? (
            <section
              aria-labelledby='lead-tasks-heading'
              className='grid gap-3'
            >
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <h3 id='lead-tasks-heading' className='font-medium'>
                  {t('crm.leads.taskTitle')}
                </h3>
                <div className='flex flex-wrap gap-2'>
                  {canCreateTask ? (
                    <Button
                      type='button'
                      variant='outline'
                      onClick={() =>
                        void navigate({
                          pathname: 'create-task',
                          search: location.search,
                        })
                      }
                    >
                      {t('crm.leads.createTask')}
                    </Button>
                  ) : null}
                  {canLinkTask && canEditTask ? (
                    <Button
                      type='button'
                      variant='outline'
                      onClick={() =>
                        void navigate({
                          pathname: 'link-task',
                          search: location.search,
                        })
                      }
                    >
                      {t('crm.leads.linkTask')}
                    </Button>
                  ) : null}
                </div>
              </div>
              {viewRelatedPermission.isPending ? (
                <p className='text-sm text-muted-foreground' role='status'>
                  {t('status.loading')}
                </p>
              ) : viewRelatedPermission.error ? (
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <p className='text-sm text-destructive' role='alert'>
                    {t('crm.leads.relatedLoadFailed')}
                  </p>
                  <Button
                    type='button'
                    variant='outline'
                    onClick={() => void viewRelatedPermission.retry()}
                  >
                    {t('crm.leads.retry')}
                  </Button>
                </div>
              ) : !viewRelatedPermission.can ? (
                <p className='text-sm text-muted-foreground'>
                  {t('crm.leads.relatedUnavailable')}
                </p>
              ) : tasksLoading ? (
                <p className='text-sm text-muted-foreground' role='status'>
                  {t('status.loading')}
                </p>
              ) : tasksError ? (
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <p className='text-sm text-destructive' role='alert'>
                    {t('crm.leads.tasksFailed')}
                  </p>
                  <Button
                    type='button'
                    variant='outline'
                    onClick={() => void refreshTasks()}
                  >
                    {t('crm.leads.retry')}
                  </Button>
                </div>
              ) : tasks.length === 0 ? (
                <p className='text-sm text-muted-foreground'>
                  {t('crm.leads.noTasks')}
                </p>
              ) : (
                <ul className='grid gap-2'>
                  {tasks.map((task) => (
                    <li
                      key={task.id}
                      className='flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border p-3'
                    >
                      <span
                        className='min-w-0 flex-1 truncate'
                        title={task.subject}
                      >
                        {task.subject}
                      </span>
                      <StatusBadge
                        tone={
                          task.status === 'done'
                            ? 'success'
                            : task.status === 'in_progress'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {t(`crm.status.${task.status}`)}
                      </StatusBadge>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
          {lead.convertedOpportunityId ? (
            <p className='text-sm text-muted-foreground'>
              {t('crm.leads.convertedDescription')}
            </p>
          ) : !lead.companyId && !lead.contactId ? (
            <p className='text-sm text-muted-foreground'>
              {t('crm.leads.convertDisabled')}
            </p>
          ) : null}
        </div>
      )}
      {detailContext ? <Outlet context={detailContext} /> : null}
    </RouteDrawer>
  );
}

function LeadDetailFooter({
  lead,
  mayConvert,
  canRejectLead,
  rejecting,
  busy,
  onConvert,
  onReject,
}: {
  readonly lead: CrmLead;
  readonly mayConvert: boolean;
  readonly canRejectLead: boolean;
  readonly rejecting: boolean;
  readonly busy: boolean;
  readonly onConvert: () => void;
  readonly onReject: () => void;
}): ReactElement {
  const { t } = useTranslation();
  const { close, isClosing } = useRouteOverlay();
  return (
    <>
      <Button
        type='button'
        variant='outline'
        disabled={busy || isClosing}
        onClick={() => void close()}
      >
        {t('crm.leads.close')}
      </Button>
      {mayConvert && !lead.convertedOpportunityId && !lead.rejectedAt ? (
        <PendingButton
          type='button'
          busy={busy}
          disabled={!lead.companyId && !lead.contactId}
          onClick={onConvert}
        >
          {t('crm.leads.convert')}
        </PendingButton>
      ) : null}
      {canRejectLead && !lead.convertedOpportunityId && !lead.rejectedAt ? (
        <Button
          type='button'
          variant='outline'
          disabled={rejecting}
          onClick={() => void onReject()}
        >
          {rejecting ? t('crm.leads.rejecting') : t('crm.leads.reject')}
        </Button>
      ) : null}
    </>
  );
}

function LeadDetailValue({
  label,
  value,
}: {
  readonly label: string;
  readonly value?: string;
}): ReactElement {
  return (
    <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-2'>
      <dt className='text-sm text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 truncate' title={value || undefined}>
        {value || '—'}
      </dd>
    </div>
  );
}
