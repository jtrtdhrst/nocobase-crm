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
  useCallback,
  useEffect,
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
import { Field, FieldLabel, FieldSet } from '#components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { announceDataChange } from '#hooks/use-data-changes';
import { LeadLabelEditor } from './lead-label-editor.js';
import { leadLabels } from './lead-utils.js';
import { Textarea } from '#components/ui/textarea';
import {
  getCrmLeadOptions,
  LEAD_INTAKE_SOURCES,
  updateCrmLead,
  type CrmLeadOptions,
  type LeadIntakeSource,
  type LeadProspectStatus,
} from './model.js';
import type { LeadDetailOutletContext } from './leads-context.js';

const NONE = '__none__';
const EMPTY_OPTIONS: CrmLeadOptions = { companies: [], contacts: [] };

interface LeadDraft {
  readonly companyId: string;
  readonly contactId: string;
  readonly labels: readonly string[];
  readonly labelInput: string;
  readonly intakeSource: LeadIntakeSource;
  readonly intakeSummary: string;
  readonly requestedOutcome: string;
  readonly prospectStatus: Exclude<LeadProspectStatus, 'converted'>;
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
  const saved = useMemo<LeadDraft>(
    () => ({
      companyId: context.lead.companyId ?? '',
      contactId: context.lead.contactId ?? '',
      labels: leadLabels(context.lead),
      labelInput: '',
      intakeSource: (LEAD_INTAKE_SOURCES.includes(
        context.lead.intakeSource as LeadIntakeSource,
      )
        ? context.lead.intakeSource
        : 'manual') as LeadIntakeSource,
      intakeSummary: context.lead.intakeSummary ?? '',
      requestedOutcome: context.lead.requestedOutcome ?? '',
      prospectStatus:
        context.lead.prospectStatus === 'contacted' ||
        context.lead.prospectStatus === 'qualified' ||
        context.lead.prospectStatus === 'disqualified'
          ? context.lead.prospectStatus
          : 'new',
    }),
    [context.lead],
  );
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<unknown>();
  const [relatedOptions, setRelatedOptions] = useState(EMPTY_OPTIONS);
  const [optionsStatus, setOptionsStatus] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const loadOptions = useCallback(async (): Promise<void> => {
    try {
      setRelatedOptions(await getCrmLeadOptions(context.api, 'edit'));
      setOptionsStatus('ready');
    } catch {
      setOptionsStatus('error');
    }
  }, [context.api]);
  useEffect(() => {
    let active = true;
    void getCrmLeadOptions(context.api, 'edit').then(
      (options) => {
        if (!active) return;
        setRelatedOptions(options);
        setOptionsStatus('ready');
      },
      () => {
        if (active) setOptionsStatus('error');
      },
    );
    return () => {
      active = false;
    };
  }, [context.api]);
  const contactOptions = relatedOptions.contacts.filter(
    (contact) => !draft.companyId || contact.companyId === draft.companyId,
  );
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
            {
              labels: input.labels,
              ...(input.companyId !== saved.companyId
                ? { companyId: input.companyId || null }
                : {}),
              ...(input.contactId !== saved.contactId
                ? { contactId: input.contactId || null }
                : {}),
              ...(input.intakeSource !== saved.intakeSource
                ? { intakeSource: input.intakeSource }
                : {}),
              ...(input.intakeSummary !== saved.intakeSummary
                ? { intakeSummary: input.intakeSummary.trim() || null }
                : {}),
              ...(input.requestedOutcome !== saved.requestedOutcome
                ? { requestedOutcome: input.requestedOutcome.trim() || null }
                : {}),
              ...(input.prospectStatus !== saved.prospectStatus
                ? { prospectStatus: input.prospectStatus }
                : {}),
            },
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
            {optionsStatus === 'loading' ? (
              <p className='text-sm text-muted-foreground' role='status'>
                {t('status.loading')}
              </p>
            ) : optionsStatus === 'error' ? (
              <div className='grid gap-3'>
                <p className='text-sm text-destructive' role='alert'>
                  {t('crm.leads.relatedLoadFailed')}
                </p>
                <Button
                  type='button'
                  variant='outline'
                  onClick={() => {
                    setOptionsStatus('loading');
                    void loadOptions();
                  }}
                >
                  {t('crm.leads.retry')}
                </Button>
              </div>
            ) : null}
            <Field>
              <FieldLabel htmlFor={`${formId}-company`}>
                {t('crm.leads.company')}
              </FieldLabel>
              <Select
                disabled={optionsStatus !== 'ready'}
                value={draft.companyId || NONE}
                onValueChange={(value) => {
                  const companyId = value === NONE ? '' : String(value);
                  setDraft((current) => ({
                    ...current,
                    companyId,
                    contactId: companyId
                      ? relatedOptions.contacts.some(
                          (contact) =>
                            contact.id === current.contactId &&
                            contact.companyId === companyId,
                        )
                        ? current.contactId
                        : ''
                      : '',
                  }));
                }}
              >
                <SelectTrigger id={`${formId}-company`}>
                  <SelectValue>
                    {(value: unknown) =>
                      value === NONE
                        ? t('crm.leads.noOrganization')
                        : typeof value === 'string'
                          ? (relatedOptions.companies.find(
                              (company) => company.id === value,
                            )?.name ?? '')
                          : ''
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>
                    {t('crm.leads.noOrganization')}
                  </SelectItem>
                  {relatedOptions.companies.map((company) => (
                    <SelectItem key={company.id} value={company.id}>
                      {company.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-contact`}>
                {t('crm.leads.contact')}
              </FieldLabel>
              <Select
                disabled={optionsStatus !== 'ready'}
                value={draft.contactId || NONE}
                onValueChange={(value) => {
                  const contactId = value === NONE ? '' : String(value);
                  const contact = relatedOptions.contacts.find(
                    (item) => item.id === contactId,
                  );
                  setDraft((current) => ({
                    ...current,
                    contactId,
                    ...(contact ? { companyId: contact.companyId ?? '' } : {}),
                  }));
                }}
              >
                <SelectTrigger id={`${formId}-contact`}>
                  <SelectValue>
                    {(value: unknown) => {
                      if (value === NONE) return t('crm.leads.noContact');
                      if (typeof value !== 'string') return '';
                      const contact = relatedOptions.contacts.find(
                        (item) => item.id === value,
                      );
                      return contact
                        ? `${contact.firstName} ${contact.lastName}`.trim()
                        : '';
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>
                    {t('crm.leads.noContact')}
                  </SelectItem>
                  {contactOptions.map((contact) => (
                    <SelectItem key={contact.id} value={contact.id}>
                      {`${contact.firstName} ${contact.lastName}`.trim()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-intake-source`}>
                {t('crm.leads.intakeSource')}
              </FieldLabel>
              <Select
                disabled={optionsStatus !== 'ready'}
                value={draft.intakeSource}
                onValueChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    intakeSource: String(value) as LeadIntakeSource,
                  }))
                }
              >
                <SelectTrigger id={`${formId}-intake-source`}>
                  <SelectValue>
                    {(value: unknown) =>
                      typeof value === 'string'
                        ? t(`crm.leads.intakeSources.${value}`)
                        : ''
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {LEAD_INTAKE_SOURCES.map((source) => (
                    <SelectItem key={source} value={source}>
                      {t(`crm.leads.intakeSources.${source}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-intake-summary`}>
                {t('crm.leads.intakeSummary')}
              </FieldLabel>
              <Textarea
                id={`${formId}-intake-summary`}
                value={draft.intakeSummary}
                maxLength={1000}
                rows={3}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    intakeSummary: event.target.value,
                  }))
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-requested-outcome`}>
                {t('crm.leads.requestedOutcome')}
              </FieldLabel>
              <Textarea
                id={`${formId}-requested-outcome`}
                value={draft.requestedOutcome}
                maxLength={1000}
                rows={3}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    requestedOutcome: event.target.value,
                  }))
                }
              />
            </Field>
            {!context.lead.convertedOpportunityId ? (
              <Field>
                <FieldLabel htmlFor={`${formId}-prospect-status`}>
                  {t('crm.leads.prospectStatus')}
                </FieldLabel>
                <Select
                  value={draft.prospectStatus}
                  onValueChange={(value) =>
                    setDraft((current) => ({
                      ...current,
                      prospectStatus: String(value) as Exclude<
                        LeadProspectStatus,
                        'converted'
                      >,
                    }))
                  }
                >
                  <SelectTrigger id={`${formId}-prospect-status`}>
                    <SelectValue>
                      {(value: unknown) =>
                        typeof value === 'string'
                          ? t(`crm.prospectStatus.${value}`)
                          : ''
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      ['new', 'contacted', 'qualified', 'disqualified'] as const
                    ).map((status) => (
                      <SelectItem key={status} value={status}>
                        {t(`crm.prospectStatus.${status}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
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
