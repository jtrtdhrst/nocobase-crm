import {
  ApiClientError,
  useSubmission,
  useToaster,
} from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  useId,
  useMemo,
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
import { FieldSet } from '#components/ui/field';
import { announceDataChange } from '#hooks/use-data-changes';
import { LeadLabelEditor } from './lead-label-editor.js';
import { leadLabels } from './lead-utils.js';
import { updateCrmLead } from './model.js';
import type { LeadDetailOutletContext } from './leads-context.js';

interface LabelDraft {
  readonly labels: readonly string[];
  readonly labelInput: string;
}

export default function CrmLeadLabelsPage(): ReactElement {
  const { t } = useTranslation();
  const context = useOutletContext<LeadDetailOutletContext | null>();
  const { can } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'edit',
  });
  if (!context) {
    return (
      <RouteDialog title={t('crm.leads.editTitle')}>
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      </RouteDialog>
    );
  }
  if (!can) {
    return (
      <RouteDialog title={t('crm.leads.editTitle')}>
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.leads.forbidden')}
        </p>
      </RouteDialog>
    );
  }
  return <LeadLabelForm key={context.lead.id} context={context} />;
}

function LeadLabelForm({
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
    scope: `${userId || 'signed-in-user'}:crm.leads:edit-labels:${context.lead.id}`,
  });
  const saved = useMemo<LabelDraft>(
    () => ({ labels: leadLabels(context.lead), labelInput: '' }),
    [context.lead],
  );
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<unknown>();
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(undefined);
    try {
      const result = await submission.run(
        { leadId: context.lead.id, ...draft },
        async (key, signal, input) => {
          await updateCrmLead(
            context.api,
            input.leadId,
            { labels: input.labels },
            key,
            signal,
          );
          return { saved: true };
        },
      );
      if (!result) return;
      announceDataChange({ scopes: ['crmLeads'] });
      await context.refreshLeads();
      toaster.show({ type: 'success', title: t('crm.leads.saved') });
      await navigate({ pathname: '..', search: location.search });
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <RouteDialog
      title={t('crm.leads.editTitle')}
      className='sm:max-w-lg'
      footer={
        <LeadLabelsFooter formId={formId} submitting={submission.submitting} />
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
              : t('crm.leads.saveFailed')
        }
        submitting={submission.submitting}
        onSubmit={submit}
      >
        <fieldset disabled={submission.submitting}>
          <FieldSet>
            <LeadLabelEditor
              labels={[...draft.labels]}
              onChange={(labels) =>
                setDraft((current) => ({ ...current, labels }))
              }
              draftValue={draft.labelInput}
              onDraftValueChange={(labelInput) =>
                setDraft((current) => ({ ...current, labelInput }))
              }
              disabled={submission.submitting}
            />
          </FieldSet>
        </fieldset>
      </FeedbackForm>
    </RouteDialog>
  );
}

function LeadLabelsFooter({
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
        {t('crm.save')}
      </PendingButton>
    </>
  );
}
