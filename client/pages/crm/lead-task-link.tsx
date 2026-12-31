import {
  ApiClientError,
  useSubmission,
  useToaster,
} from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  useCallback,
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';
import { useLocation, useNavigate, useOutletContext } from 'react-router';
import { FeedbackForm } from '#components/feedback-form';
import { PendingButton } from '#components/pending-button';
import { RouteDialog } from '#components/route-dialog';
import { useRouteOverlay } from '#components/use-route-overlay';
import { Button } from '#components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '#components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { announceDataChange } from '#hooks/use-data-changes';
import type { LeadDetailOutletContext } from './leads-context.js';
import {
  getCrmLinkableTasks,
  linkCrmTaskToLead,
  type CrmTask,
} from './model.js';

const NONE = '__none__';
const EMPTY_DRAFT = { taskId: '' };

export default function CrmLeadTaskLinkPage(): ReactElement {
  const { t } = useTranslation();
  const context = useOutletContext<LeadDetailOutletContext | null>();
  const linkPermission = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'linkTask',
  });
  const taskPermission = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'edit',
  });

  if (!context) {
    return (
      <RouteDialog title={t('crm.leads.linkTask')}>
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      </RouteDialog>
    );
  }
  if (linkPermission.isPending || taskPermission.isPending) {
    return (
      <RouteDialog title={t('crm.leads.linkTask')}>
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      </RouteDialog>
    );
  }
  if (!linkPermission.can || !taskPermission.can) {
    return (
      <RouteDialog title={t('crm.leads.linkTask')}>
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.leads.forbidden')}
        </p>
      </RouteDialog>
    );
  }
  return <LeadTaskLinkForm context={context} />;
}

function LeadTaskLinkForm({
  context,
}: {
  readonly context: LeadDetailOutletContext;
}): ReactElement {
  const { t } = useTranslation();
  const { session } = useAuthentication();
  const navigate = useNavigate();
  const location = useLocation();
  const toaster = useToaster();
  const formId = useId();
  const userId = session?.user.id ? String(session.user.id) : '';
  const submission = useSubmission({
    scope: `${userId || 'signed-in-user'}:crm.leads:link-task:${context.lead.id}`,
  });
  const [tasks, setTasks] = useState<readonly CrmTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const saved = EMPTY_DRAFT;
  const [draft, setDraft] = useState(saved);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<unknown>();
  const taskError = attempted && !draft.taskId ? t('crm.required') : undefined;
  const compatibleTasks = tasks.filter(
    (task) =>
      (!context.lead.companyId ||
        !task.companyId ||
        task.companyId === context.lead.companyId) &&
      (!context.lead.convertedOpportunityId ||
        !task.opportunityId ||
        task.opportunityId === context.lead.convertedOpportunityId),
  );

  const loadTasks = useCallback(async (): Promise<void> => {
    try {
      setTasks(await getCrmLinkableTasks(context.api));
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [context.api]);

  useEffect(() => {
    let active = true;
    void getCrmLinkableTasks(context.api).then(
      (result) => {
        if (!active) return;
        setTasks(result);
        setLoadError(false);
        setLoading(false);
      },
      () => {
        if (!active) return;
        setLoadError(true);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [context.api]);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(undefined);
    if (!draft.taskId) {
      setAttempted(true);
      return;
    }
    try {
      const result = await submission.run(
        { leadId: context.lead.id, taskId: draft.taskId },
        async (key, signal, input) => {
          await linkCrmTaskToLead(
            context.api,
            input.leadId,
            input.taskId,
            key,
            signal,
          );
          return { saved: true };
        },
      );
      if (!result) return;
      announceDataChange({
        scopes: ['crmTasks', `crmLeads/${context.lead.id}/tasks`],
      });
      await context.refreshTasks();
      toaster.show({ type: 'success', title: t('crm.leads.taskLinked') });
      await navigate({ pathname: '..', search: location.search });
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <RouteDialog
      title={t('crm.leads.linkTask')}
      className='sm:max-w-lg'
      footer={
        <LeadTaskLinkFooter
          formId={formId}
          submitting={submission.submitting}
          disabled={loading || loadError || compatibleTasks.length === 0}
        />
      }
    >
      {loadError ? (
        <div className='grid gap-3'>
          <p className='text-sm text-destructive' role='alert'>
            {t('crm.leads.tasksFailed')}
          </p>
          <Button
            type='button'
            variant='outline'
            onClick={() => {
              setLoading(true);
              setLoadError(false);
              void loadTasks();
            }}
          >
            {t('crm.leads.retry')}
          </Button>
        </div>
      ) : loading ? (
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      ) : compatibleTasks.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.leads.noLinkableTasks')}
        </p>
      ) : (
        <FeedbackForm
          id={formId}
          noValidate
          className='grid gap-4'
          values={() => draft}
          savedValues={saved}
          error={error}
          errorContent={
            submission.pending
              ? t('crm.leads.saveUncertain')
              : error instanceof ApiClientError && error.status === 403
                ? t('crm.leads.forbidden')
                : t('crm.leads.taskFailed')
          }
          submitting={submission.submitting}
          onSubmit={submit}
        >
          <fieldset disabled={submission.submitting}>
            <FieldGroup>
              <Field data-invalid={Boolean(taskError)}>
                <FieldLabel htmlFor={`${formId}-task`}>
                  {t('crm.leads.taskSubject')}
                  <span aria-hidden='true' className='text-destructive'>
                    *
                  </span>
                </FieldLabel>
                <Select
                  value={draft.taskId || NONE}
                  onValueChange={(value) =>
                    setDraft({ taskId: value === NONE ? '' : String(value) })
                  }
                >
                  <SelectTrigger
                    id={`${formId}-task`}
                    aria-label={t('crm.leads.taskSubject')}
                    aria-required='true'
                    aria-invalid={Boolean(taskError)}
                  >
                    <SelectValue>
                      {(value: unknown) => {
                        if (value === NONE) return t('crm.leads.selectTask');
                        if (typeof value !== 'string') return '';
                        return (
                          compatibleTasks.find((task) => task.id === value)
                            ?.subject ?? ''
                        );
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>
                      {t('crm.leads.selectTask')}
                    </SelectItem>
                    {compatibleTasks.map((task) => (
                      <SelectItem key={task.id} value={task.id}>
                        {task.subject}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  {t('crm.leads.linkTaskHint')}
                </FieldDescription>
                <FieldError>{taskError}</FieldError>
              </Field>
            </FieldGroup>
          </fieldset>
        </FeedbackForm>
      )}
    </RouteDialog>
  );
}

function LeadTaskLinkFooter({
  formId,
  submitting,
  disabled,
}: {
  readonly formId: string;
  readonly submitting: boolean;
  readonly disabled: boolean;
}): ReactElement {
  const { t } = useTranslation();
  const { close, isClosing } = useRouteOverlay();
  return (
    <>
      <Button
        type='button'
        variant='outline'
        disabled={submitting || isClosing}
        onClick={() => void close()}
      >
        {t('crm.cancel')}
      </Button>
      <PendingButton
        type='submit'
        form={formId}
        busy={submitting}
        disabled={disabled}
        pendingLabel={t('status.saving')}
      >
        {t('crm.leads.linkTask')}
      </PendingButton>
    </>
  );
}
