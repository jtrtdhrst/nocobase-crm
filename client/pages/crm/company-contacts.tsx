import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { RecordLink } from '#components/record-link';
import { Button } from '#components/ui/button';
import { createCrmRecord, useCrmRows, type CrmContact } from './model.js';
import { CrmFormDialog, CrmTextField } from './shared.js';

const EMPTY_CONTACT = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  title: '',
};

type ContactDraft = typeof EMPTY_CONTACT;

/** What a company's people section needs; both CRM contact shapes fit. */
export interface CompanyContactSummary {
  readonly id: string;
  readonly firstName?: string | null;
  readonly lastName?: string | null;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly title?: string | null;
}

export interface CompanyContactsProps {
  readonly companyId: string;
  /** Contacts the page already read; omit to let this section load them. */
  readonly contacts?: readonly CompanyContactSummary[];
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly onChanged?: () => void | Promise<void>;
}

/**
 * The people of one organization, shown in the company quick preview and in
 * Customer 360. E-mail belongs to a person, never to the company, so this is
 * the place where an organization's addresses are read and edited.
 */
export function CompanyContacts({
  companyId,
  contacts,
  loading,
  error,
  onChanged,
}: CompanyContactsProps): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const navigate = useNavigate();
  const canCreateContact = useCan({
    resource: { type: 'composite', id: 'crm.contacts' },
    action: 'create',
  }).can;
  const canCreateLead = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'create',
  }).can;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ContactDraft>(EMPTY_CONTACT);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const set =
    (key: keyof ContactDraft) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));

  const submit = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      await createCrmRecord(api, 'crmContacts', { companyId, ...form });
      setOpen(false);
      setForm(EMPTY_CONTACT);
      await onChanged?.();
    } catch (cause) {
      setSaveError(
        cause instanceof ApiClientError && cause.status === 403
          ? t('crm.contacts.forbidden')
          : t('crm.failed'),
      );
    } finally {
      setSaving(false);
    }
  };

  const list = contacts ?? [];

  return (
    <section className='space-y-2'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p className='text-sm font-medium'>{t('crm.contacts.title')}</p>
        <div className='flex flex-wrap gap-2'>
          {canCreateContact ? (
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={() => {
                setSaveError(null);
                setOpen(true);
              }}
            >
              {t('crm.companies.addContact')}
            </Button>
          ) : null}
          {canCreateLead ? (
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={() => {
                void navigate(
                  `/crm/leads/new?companyId=${encodeURIComponent(companyId)}`,
                );
              }}
            >
              {t('crm.companies.createLead')}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : loading ? (
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      ) : list.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.customers.noContacts')}
        </p>
      ) : (
        <ul className='divide-y divide-border'>
          {list.map((person) => (
            <li key={person.id} className='py-2 first:pt-0 last:pb-0'>
              <RecordLink
                to={`/crm/customers/contact/${encodeURIComponent(person.id)}`}
              >
                {[person.firstName, person.lastName].filter(Boolean).join(' ')}
              </RecordLink>
              <p className='text-xs text-muted-foreground'>
                {[person.title, person.email, person.phone]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </p>
            </li>
          ))}
        </ul>
      )}
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.contacts.new')}
        onSubmit={submit}
      >
        <CrmTextField
          label={t('crm.contacts.firstName')}
          name='company-contact-firstName'
          required
          value={form.firstName}
          onChange={set('firstName')}
        />
        <CrmTextField
          label={t('crm.contacts.lastName')}
          name='company-contact-lastName'
          required
          value={form.lastName}
          onChange={set('lastName')}
        />
        <CrmTextField
          label={t('crm.contacts.email')}
          name='company-contact-email'
          type='email'
          value={form.email}
          onChange={set('email')}
        />
        <CrmTextField
          label={t('crm.contacts.phone')}
          name='company-contact-phone'
          value={form.phone}
          onChange={set('phone')}
        />
        <CrmTextField
          label={t('crm.contacts.jobTitle')}
          name='company-contact-title'
          value={form.title}
          onChange={set('title')}
        />
        {saveError ? (
          <p className='text-sm text-destructive' role='alert'>
            {saveError}
          </p>
        ) : null}
        {saving ? <span className='sr-only'>{t('status.loading')}</span> : null}
      </CrmFormDialog>
    </section>
  );
}

/**
 * The same section for a page that has only a company id: it reads the
 * organization's contacts through the scoped contact endpoint and shows a
 * refused read as an error, never as an empty list.
 */
export function LoadedCompanyContacts({
  companyId,
  onChanged,
}: {
  readonly companyId: string;
  readonly onChanged?: () => void | Promise<void>;
}): ReactElement {
  const { rows, loading, error, reload } = useCrmRows<CrmContact>(
    'crmContacts',
    { filter: { companyId }, limit: 100 },
  );
  return (
    <CompanyContacts
      companyId={companyId}
      contacts={rows}
      loading={loading}
      error={error}
      onChanged={async () => {
        await reload();
        await onChanged?.();
      }}
    />
  );
}
