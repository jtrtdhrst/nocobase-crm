import {
  ApiClientError,
  useSubmission,
  useToaster,
} from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useId, useState, type FormEvent, type ReactElement } from 'react';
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
import { Input } from '#components/ui/input';
import { Textarea } from '#components/ui/textarea';
import { announceDataChange } from '#hooks/use-data-changes';
import type { LeadDetailOutletContext } from './leads-context.js';
import { createCrmLeadTask } from './model.js';

interface LeadTaskDraft {
  readonly subject: string;
  readonly description: string;
}

const EMPTY_DRAFT: LeadTaskDraft = { subject: '', description: '' };

export default function CrmLeadTaskCreatePage(): ReactElement {
  const { t } = useTranslation();
  const context = useOutletContext<LeadDetailOutletContext | null>();
  const leadView = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'view',
  });
  const taskCreate = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });

  if (!context) {
    return (
      <RouteDialog title={t('crm.leads.createTask')}>
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      </RouteDialog>
    );
  }
  if (leadView.isPending || taskCreate.isPending) {
    return (
      <RouteDialog title={t('crm.leads.createTask')}>
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      </RouteDialog>
    );
  }
  if (!leadView.can || !taskCreate.can) {
    return (
      <RouteDialog title={t('crm.leads.createTask')}>
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.leads.forbidden')}
        </p>
      </RouteDialog>
    );
  }
  return <LeadTaskCreateForm context={context} />;
}

function LeadTaskCreateForm({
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
    scope: `${userId || 'signed-in-user'}:crm.leads:create-task:${context.lead.id}`,
  });
  const saved = EMPTY_DRAFT;
  const [draft, setDraft] = useState(saved);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<unknown>();
  const subjectError = attempted
    ? !draft.subject.trim()
      ? t('crm.required')
      : draft.subject.trim().length > 255
        ? t('crm.leads.taskSubjectTooLong')
        : undefined
    : undefined;
  const descriptionError =
    attempted && draft.description.length > 5000
      ? t('crm.leads.taskDescriptionTooLong')
      : undefined;

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(undefined);
    try {
      const result = await submission.run(
        { leadId: context.lead.id, ...draft },
        async (key, signal, input) => {
          if (
            !input.subject.trim() ||
            input.subject.trim().length > 255 ||
            input.description.length > 5000
          ) {
            setAttempted(true);
            return;
          }
          await createCrmLeadTask(
            context.api,
            input.leadId,
            {
              subject: input.subject.trim(),
              ...(input.description.trim()
                ? { description: input.description.trim() }
                : {}),
            },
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
      toaster.show({ type: 'success', title: t('crm.leads.taskCreated') });
      await navigate({ pathname: '..', search: location.search });
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <RouteDialog
      title={t('crm.leads.createTask')}
      className='sm:max-w-lg'
      footer={
        <LeadTaskCreateFooter
          formId={formId}
          submitting={submission.submitting}
        />
      }
    >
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
            <Field data-invalid={Boolean(subjectError)}>
              <FieldLabel htmlFor={`${formId}-subject`}>
                {t('crm.leads.taskSubject')}
                <span aria-hidden='true' className='text-destructive'>
                  *
                </span>
              </FieldLabel>
              <Input
                id={`${formId}-subject`}
                value={draft.subject}
                maxLength={255}
                aria-required='true'
                aria-invalid={Boolean(subjectError)}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    subject: event.target.value,
                  }))
                }
              />
              <FieldError>{subjectError}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-description`}>
                {t('crm.leads.taskDescription')}
              </FieldLabel>
              <Textarea
                id={`${formId}-description`}
                rows={4}
                maxLength={5000}
                value={draft.description}
                aria-invalid={Boolean(descriptionError)}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
              />
              <FieldDescription>
                {t('crm.leads.characterCount', {
                  count: draft.description.length,
                  max: 5000,
                })}
              </FieldDescription>
              <FieldError>{descriptionError}</FieldError>
            </Field>
          </FieldGroup>
        </fieldset>
      </FeedbackForm>
    </RouteDialog>
  );
}

function LeadTaskCreateFooter({
  formId,
  submitting,
}: {
  readonly formId: string;
  readonly submitting: boolean;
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
        pendingLabel={t('status.saving')}
      >
        {t('crm.create')}
      </PendingButton>
    </>
  );
}
