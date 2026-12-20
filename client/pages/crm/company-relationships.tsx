import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { RecordLink } from '#components/record-link';
import { Button } from '#components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import { Label } from '#components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { createCrmRecord } from './model.js';
import {
  createProjectFromOpportunity,
  getCompanyWonOpportunities,
  type CompanyWonOpportunity,
} from './project-model.js';
import { CrmFormDialog, CrmTextField } from './shared.js';

/** The person fields shared by the CRM contact and Customer 360 contact shapes. */
export interface PersonContact {
  readonly id: string;
  readonly companyId?: string | null;
  readonly firstName?: string | null;
  readonly lastName?: string | null;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly title?: string | null;
}

function personName(person: PersonContact): string {
  return [person.firstName, person.lastName].filter(Boolean).join(' ');
}

export interface ContactPersonsSectionProps {
  readonly companyId: string;
  readonly contacts: readonly PersonContact[];
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly onAddContact: () => void;
  /** Reads the people again after a failed load; omitted when the caller has no retry. */
  readonly onRetry?: () => void;
}

/**
 * The people behind a company, shown in the quick preview and in Customer 360.
 * A failed contacts read stays an error: an empty list would claim the company
 * has no people when the truth is that this role may not see them.
 */
export function ContactPersonsSection({
  companyId,
  contacts,
  loading,
  error,
  onAddContact,
  onRetry,
}: ContactPersonsSectionProps): ReactElement {
  const { t } = useTranslation();
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.contacts' },
    action: 'create',
  });
  return (
    <section className='space-y-2' aria-labelledby={`contacts-${companyId}`}>
      <div className='flex items-center justify-between gap-2'>
        <p id={`contacts-${companyId}`} className='text-sm font-medium'>
          {t('crm.companies.contactPersons')}
        </p>
        {canCreate ? (
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={onAddContact}
          >
            {t('crm.companies.addContact')}
          </Button>
        ) : null}
      </div>
      {loading ? (
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      ) : error ? (
        <div className='flex flex-col items-start gap-1'>
          <p className='text-sm text-destructive' role='alert'>
            {t('crm.companies.contactsLoadFailed')}
          </p>
          {onRetry ? (
            <Button type='button' size='sm' variant='outline' onClick={onRetry}>
              {t('crm.customers.retry')}
            </Button>
          ) : null}
        </div>
      ) : contacts.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.companies.noContacts')}
        </p>
      ) : (
        <ul className='divide-y divide-border'>
          {contacts.map((person) => (
            <li
              key={person.id}
              className='grid gap-1 py-2 first:pt-0 last:pb-0'
            >
              <RecordLink
                to={`/crm/customers/contact/${encodeURIComponent(person.id)}`}
              >
                {personName(person) || person.id}
              </RecordLink>
              <div className='flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground'>
                {person.title ? <span>{person.title}</span> : null}
                {person.email ? (
                  <a
                    className='break-all hover:underline focus-visible:rounded-sm focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
                    href={`mailto:${person.email}`}
                  >
                    {person.email}
                  </a>
                ) : null}
                {person.phone ? (
                  <a
                    className='hover:underline focus-visible:rounded-sm focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
                    href={`tel:${person.phone.replace(/[^\d+]/gu, '')}`}
                  >
                    {person.phone}
                  </a>
                ) : null}
                {!person.title && !person.email && !person.phone ? (
                  <span>—</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const EMPTY_CONTACT = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  title: '',
};

export interface AddContactDialogProps {
  readonly companyId: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreated: () => void | Promise<void>;
}

export function AddContactDialog({
  companyId,
  open,
  onOpenChange,
  onCreated,
}: AddContactDialogProps): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [form, setForm] = useState(EMPTY_CONTACT);
  const [error, setError] = useState<string | null>(null);
  const set =
    (key: keyof typeof EMPTY_CONTACT) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const submit = async (): Promise<void> => {
    setError(null);
    try {
      await createCrmRecord(api, 'crmContacts', {
        ...form,
        companyId,
      });
      setForm(EMPTY_CONTACT);
      onOpenChange(false);
      await onCreated();
    } catch (cause) {
      setError(
        cause instanceof ApiClientError && cause.status === 403
          ? t('crm.forbidden')
          : t('crm.failed'),
      );
    }
  };
  return (
    <CrmFormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setForm(EMPTY_CONTACT);
        onOpenChange(next);
      }}
      title={t('crm.companies.addContact')}
      onSubmit={submit}
    >
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : null}
      <CrmTextField
        label={t('crm.contacts.firstName')}
        name='contact-firstName'
        required
        value={form.firstName}
        onChange={set('firstName')}
      />
      <CrmTextField
        label={t('crm.contacts.lastName')}
        name='contact-lastName'
        required
        value={form.lastName}
        onChange={set('lastName')}
      />
      <CrmTextField
        label={t('crm.contacts.email')}
        name='contact-email'
        type='email'
        value={form.email}
        onChange={set('email')}
      />
      <CrmTextField
        label={t('crm.contacts.phone')}
        name='contact-phone'
        value={form.phone}
        onChange={set('phone')}
      />
      <CrmTextField
        label={t('crm.contacts.jobTitle')}
        name='contact-title'
        value={form.title}
        onChange={set('title')}
      />
    </CrmFormDialog>
  );
}

export interface CompanyRelationshipActionsProps {
  readonly companyId: string;
  readonly companyName: string;
}

/**
 * Relationship and conversion entry points shared by the company quick
 * preview and Customer 360. Won opportunities are read from the server under
 * the caller's scope; the client only renders the answer.
 */
export function CompanyRelationshipActions({
  companyId,
  companyName,
}: CompanyRelationshipActionsProps): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const navigate = useNavigate();
  const { can: canCreateLead } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'create',
  });
  const { can: canCreateProject } = useCan({
    resource: { type: 'composite', id: 'crm.projects' },
    action: 'create',
  });
  const [won, setWon] = useState<readonly CompanyWonOpportunity[]>([]);
  const [wonStatus, setWonStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [wonRevision, setWonRevision] = useState(0);
  const [projectOpen, setProjectOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!canCreateProject) return;
    let active = true;
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; the answer toggles the status.
    setWonStatus('loading');
    getCompanyWonOpportunities(api, companyId).then(
      (rows) => {
        if (!active) return;
        setWon(rows);
        setWonStatus('ready');
      },
      () => {
        if (active) setWonStatus('error');
      },
    );
    return () => {
      active = false;
    };
  }, [api, canCreateProject, companyId, wonRevision]);

  const startLead = (): void => {
    void navigate(`/crm/leads/new?companyId=${encodeURIComponent(companyId)}`);
  };

  const submitProject = async (): Promise<void> => {
    const opportunity = won.find((row) => row.id === selected);
    if (!opportunity) return;
    if (opportunity.projectId) {
      void navigate(
        `/crm/projects/${encodeURIComponent(opportunity.projectId)}`,
      );
      return;
    }
    setSubmitting(true);
    setProjectError(null);
    try {
      const project = await createProjectFromOpportunity(api, opportunity.id);
      setProjectOpen(false);
      void navigate(`/crm/projects/${encodeURIComponent(project.id)}`);
    } catch (cause) {
      setProjectError(
        cause instanceof ApiClientError && cause.status === 403
          ? t('crm.forbidden')
          : t('crm.companies.projectCreateFailed'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const sequenceId = `project-sequence-${companyId}`;

  return (
    <div className='flex flex-wrap items-center gap-2'>
      {canCreateLead ? (
        <Button type='button' variant='outline' onClick={startLead}>
          {t('crm.companies.createLead')}
        </Button>
      ) : null}
      {canCreateProject ? (
        <Button
          type='button'
          variant='outline'
          disabled={wonStatus !== 'ready' || won.length === 0}
          aria-describedby={
            wonStatus === 'ready' && won.length === 0 ? sequenceId : undefined
          }
          title={
            wonStatus === 'loading'
              ? t('crm.companies.checkingWon')
              : wonStatus === 'ready' && won.length === 0
                ? t('crm.companies.projectNeedsWon')
                : undefined
          }
          onClick={() => {
            setSelected(won[0]?.id ?? '');
            setProjectError(null);
            setProjectOpen(true);
          }}
        >
          {t('crm.companies.createProject')}
        </Button>
      ) : null}
      {canCreateProject && wonStatus === 'loading' ? (
        <p className='w-full text-sm text-muted-foreground' role='status'>
          {t('crm.companies.checkingWon')}
        </p>
      ) : null}
      {canCreateProject && wonStatus === 'ready' && won.length === 0 ? (
        <p id={sequenceId} className='w-full text-sm text-muted-foreground'>
          {t('crm.companies.projectNeedsWon')}
        </p>
      ) : null}
      {canCreateProject && wonStatus === 'error' ? (
        <div className='flex w-full flex-wrap items-center gap-2'>
          <p className='text-sm text-destructive' role='alert'>
            {t('crm.companies.wonLoadFailed')}
          </p>
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={() => setWonRevision((revision) => revision + 1)}
          >
            {t('crm.customers.retry')}
          </Button>
        </div>
      ) : null}
      <Dialog open={projectOpen} onOpenChange={setProjectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('crm.companies.createProject')}</DialogTitle>
          </DialogHeader>
          <div className='grid gap-4'>
            <p className='text-sm text-muted-foreground'>
              {t('crm.companies.projectFromCompany', { company: companyName })}
            </p>
            {projectError ? (
              <p className='text-sm text-destructive' role='alert'>
                {projectError}
              </p>
            ) : null}
            <div className='space-y-2'>
              <Label htmlFor={`project-opportunity-${companyId}`}>
                {t('crm.companies.wonOpportunity')}
              </Label>
              <Select
                value={selected}
                onValueChange={(value) => setSelected(value ?? '')}
              >
                <SelectTrigger id={`project-opportunity-${companyId}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {won.map((opportunity) => (
                    <SelectItem key={opportunity.id} value={opportunity.id}>
                      {opportunity.title}
                      {opportunity.projectId
                        ? ` · ${t('crm.companies.projectExists')}`
                        : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => setProjectOpen(false)}
            >
              {t('crm.cancel')}
            </Button>
            <Button
              type='button'
              disabled={!selected || submitting}
              onClick={() => void submitProject()}
            >
              {won.find((row) => row.id === selected)?.projectId
                ? t('crm.companies.openProject')
                : t('crm.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
