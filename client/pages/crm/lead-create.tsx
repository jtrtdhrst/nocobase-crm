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
import {
  useLocation,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from 'react-router';
import { FeedbackForm } from '#components/feedback-form';
import { PendingButton } from '#components/pending-button';
import { RouteDialog } from '#components/route-dialog';
import { useRouteOverlay } from '#components/use-route-overlay';
import { Button } from '#components/ui/button';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '#components/ui/field';
import { Input } from '#components/ui/input';
import { announceDataChange } from '#hooks/use-data-changes';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Textarea } from '#components/ui/textarea';
import {
  createCrmLead,
  getCrmLeadOptions,
  LEAD_INTAKE_SOURCES,
  type CrmLeadOptions,
  type LeadIntakeSource,
} from './model.js';
import type { LeadsInboxOutletContext } from './leads-context.js';
import { LeadLabelEditor } from './lead-label-editor.js';

const NONE = '__none__';

interface LeadDraft {
  readonly title: string;
  readonly companyId: string;
  readonly contactId: string;
  readonly labels: readonly string[];
  readonly labelInput: string;
  readonly intakeSource: LeadIntakeSource;
  readonly intakeSummary: string;
  readonly requestedOutcome: string;
}

const EMPTY_DRAFT: LeadDraft = {
  title: '',
  companyId: '',
  contactId: '',
  labels: [],
  labelInput: '',
  intakeSource: 'manual',
  intakeSummary: '',
  requestedOutcome: '',
};
const EMPTY_OPTIONS: CrmLeadOptions = { companies: [], contacts: [] };

export default function CrmLeadCreatePage(): ReactElement {
  const { t } = useTranslation();
  const context = useOutletContext<LeadsInboxOutletContext>();
  const permission = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'create',
  });
  if (permission.isPending) {
    return (
      <RouteDialog title={t('crm.leads.newTitle')}>
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      </RouteDialog>
    );
  }
  if (!permission.can) {
    return (
      <RouteDialog title={t('crm.leads.newTitle')}>
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.leads.forbidden')}
        </p>
      </RouteDialog>
    );
  }
  return <LeadCreateForm context={context} />;
}

function LeadCreateForm({
  context,
}: {
  readonly context: LeadsInboxOutletContext;
}): ReactElement {
  const { t } = useTranslation();
  const { api, refreshLeads } = context;
  const { session } = useAuthentication();
  const navigate = useNavigate();
  const location = useLocation();
  const toaster = useToaster();
  const formId = useId();
  const userId = session?.user.id ? String(session.user.id) : '';
  const submission = useSubmission({
    scope: `${userId || 'signed-in-user'}:crm.leads:create:new`,
  });
  // The company preview opens this form with the company already chosen; the
  // contact stays optional and is picked from that company's people.
  const [searchParams] = useSearchParams();
  const saved = EMPTY_DRAFT;
  const [draft, setDraft] = useState(() => ({
    ...EMPTY_DRAFT,
    companyId: searchParams.get('companyId') ?? '',
    contactId: searchParams.get('contactId') ?? '',
  }));
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<unknown>();
  const [relatedOptions, setRelatedOptions] = useState(EMPTY_OPTIONS);
  const [optionsStatus, setOptionsStatus] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const loadOptions = useCallback(async (): Promise<void> => {
    try {
      setRelatedOptions(await getCrmLeadOptions(api, 'create'));
      setOptionsStatus('ready');
    } catch {
      setOptionsStatus('error');
    }
  }, [api]);
  useEffect(() => {
    let active = true;
    void getCrmLeadOptions(api, 'create').then(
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
  }, [api]);
  const titleError = attempted
    ? !draft.title.trim()
      ? t('crm.required')
      : draft.title.trim().length > 255
        ? t('crm.leads.titleTooLong')
        : undefined
    : undefined;
  const contactOptions = relatedOptions.contacts.filter(
    (contact) => !draft.companyId || contact.companyId === draft.companyId,
  );

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(undefined);
    try {
      const result = await submission.run(draft, async (key, signal, input) => {
        if (
          optionsStatus !== 'ready' ||
          !input.title.trim() ||
          input.title.trim().length > 255
        ) {
          setAttempted(true);
          return;
        }
        await createCrmLead(
          api,
          {
            title: input.title.trim(),
            ...(input.companyId ? { companyId: input.companyId } : {}),
            ...(input.contactId ? { contactId: input.contactId } : {}),
            labels: input.labels,
            intakeSource: input.intakeSource,
            ...(input.intakeSummary.trim()
              ? { intakeSummary: input.intakeSummary.trim() }
              : {}),
            ...(input.requestedOutcome.trim()
              ? { requestedOutcome: input.requestedOutcome.trim() }
              : {}),
          },
          key,
          signal,
        );
        return { saved: true };
      });
      if (!result) return;
      announceDataChange({ scopes: ['crmLeads'] });
      await refreshLeads();
      toaster.show({ type: 'success', title: t('crm.leads.created') });
      await navigate({ pathname: '..', search: location.search });
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <RouteDialog
      title={t('crm.leads.newTitle')}
      className='sm:max-w-lg'
      footer={
        <LeadCreateFooter
          formId={formId}
          submitting={submission.submitting}
          disabled={optionsStatus !== 'ready'}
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
              : t('crm.leads.saveFailed')
        }
        submitting={submission.submitting}
        onSubmit={submit}
      >
        <fieldset
          disabled={submission.submitting || optionsStatus !== 'ready'}
          className='grid gap-4'
        >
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
          ) : (
            <div className='grid gap-6'>
              <FieldSet>
                <FieldLegend>{t('crm.leads.sectionDetails')}</FieldLegend>
                <FieldGroup>
                  <Field data-invalid={Boolean(titleError)}>
                    <FieldLabel htmlFor={`${formId}-title`}>
                      {t('crm.leads.name')}
                      <span aria-hidden='true' className='text-destructive'>
                        *
                      </span>
                    </FieldLabel>
                    <Input
                      id={`${formId}-title`}
                      value={draft.title}
                      maxLength={255}
                      aria-required='true'
                      aria-invalid={Boolean(titleError)}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          title: event.target.value,
                        }))
                      }
                    />
                    <FieldError>{titleError}</FieldError>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${formId}-company`}>
                      {t('crm.leads.company')}
                    </FieldLabel>
                    <Select
                      value={draft.companyId || NONE}
                      onValueChange={(value) => {
                        const companyId = value === NONE ? '' : String(value);
                        setDraft((current) => ({
                          ...current,
                          companyId,
                          contactId:
                            current.contactId &&
                            relatedOptions.contacts.some(
                              (contact) =>
                                contact.id === current.contactId &&
                                (!companyId || contact.companyId === companyId),
                            )
                              ? current.contactId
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
                      value={draft.contactId || NONE}
                      onValueChange={(value) => {
                        const contactId = value === NONE ? '' : String(value);
                        const contact = relatedOptions.contacts.find(
                          (item) => item.id === contactId,
                        );
                        setDraft((current) => ({
                          ...current,
                          contactId,
                          companyId:
                            current.companyId || contact?.companyId || '',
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
                </FieldGroup>
              </FieldSet>
              <FieldSet>
                <FieldLegend>{t('crm.leads.sectionIntake')}</FieldLegend>
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor={`${formId}-intake-source`}>
                      {t('crm.leads.intakeSource')}
                    </FieldLabel>
                    <Select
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
                    <p className='text-sm text-muted-foreground'>
                      {t('crm.leads.intakeSummaryHint')}
                    </p>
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
                </FieldGroup>
              </FieldSet>
              <FieldSet>
                <FieldLegend>{t('crm.leads.sectionLabels')}</FieldLegend>
                <LeadLabelEditor
                  labels={[...draft.labels]}
                  hideLabel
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
            </div>
          )}
        </fieldset>
      </FeedbackForm>
    </RouteDialog>
  );
}

function LeadCreateFooter({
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
        {t('crm.create')}
      </PendingButton>
    </>
  );
}
