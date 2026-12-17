import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect, useState, type ReactElement } from 'react';

type ContactOption = { readonly id: string; readonly name: string };
type PrivateData = {
  pesel: string;
  dataUrodzenia: string;
  typDokumentuTozsamosci: string;
  numerDokumentuTozsamosci: string;
  numerPaszportu: string;
  adresPrywatny: string;
  telefonPrywatny: string;
  emailPrywatny: string;
  numerRachunkuBankowego: string;
  pozostaleIdentyfikatory: string;
};

const EMPTY: PrivateData = {
  pesel: '',
  dataUrodzenia: '',
  typDokumentuTozsamosci: '',
  numerDokumentuTozsamosci: '',
  numerPaszportu: '',
  adresPrywatny: '',
  telefonPrywatny: '',
  emailPrywatny: '',
  numerRachunkuBankowego: '',
  pozostaleIdentyfikatory: '',
};

function unwrapContacts(body: unknown): ContactOption[] {
  const outer = body as { data?: unknown } | null;
  const data = outer?.data;
  const rows = Array.isArray(data)
    ? data
    : Array.isArray((data as { data?: unknown } | null)?.data)
      ? (data as { data: unknown[] }).data
      : Array.isArray(body)
        ? body
        : [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const value = row as Record<string, unknown>;
    if (typeof value.id !== 'string') return [];
    const first = typeof value.firstName === 'string' ? value.firstName : '';
    const last = typeof value.lastName === 'string' ? value.lastName : '';
    return [{ id: value.id, name: [first, last].filter(Boolean).join(' ') || value.id }];
  });
}

export default function ContactPrivateDataPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [contactId, setContactId] = useState('');
  const [values, setValues] = useState<PrivateData>(EMPTY);
  const [loadingContacts, setLoadingContacts] = useState(true);
  const [loadingValues, setLoadingValues] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    void api.request<unknown>({
      path: '/crmContacts/findMany',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 100 }),
    }).then((body) => {
      if (active) setContacts(unwrapContacts(body));
    }).catch(() => {
      if (active) setError(t('crm.privateData.contactsLoadFailed'));
    }).finally(() => {
      if (active) setLoadingContacts(false);
    });
    return () => { active = false; };
  }, [api, t]);

  useEffect(() => {
    let active = true;
    if (!contactId) {
      setValues(EMPTY);
      setError('');
      setMessage('');
      return () => { active = false; };
    }
    setLoadingValues(true);
    setError('');
    setMessage('');
    void api.request<{ data?: { values?: Partial<PrivateData> } }>({
      path: `/crmContactPrivateData/contacts/${encodeURIComponent(contactId)}`,
      method: 'GET',
    }).then((response) => {
      if (active) setValues({ ...EMPTY, ...response.data?.values });
    }).catch(() => {
      if (active) {
        setValues(EMPTY);
        setError(t('crm.privateData.readFailed'));
      }
    }).finally(() => {
      if (active) setLoadingValues(false);
    });
    return () => { active = false; };
  }, [api, contactId, t]);

  const set = (key: keyof PrivateData) =>
    (value: string): void => setValues((current) => ({ ...current, [key]: value }));

  const save = async (): Promise<void> => {
    if (!contactId) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await api.request({
        path: `/crmContactPrivateData/contacts/${encodeURIComponent(contactId)}`,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      setMessage(t('crm.privateData.saved'));
    } catch {
      setError(t('crm.privateData.writeFailed'));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof PrivateData, label: string, type = 'text') => (
    <div key={key} className='space-y-2'>
      <label htmlFor={key} className='text-sm font-medium'>{label}</label>
      <input
        id={key}
        type={type}
        value={values[key]}
        onChange={(event) => set(key)(event.target.value)}
        className='h-10 w-full rounded-md border border-input bg-background px-3 text-sm'
        autoComplete='off'
      />
    </div>
  );

  return (
    <main className='mx-auto w-full max-w-5xl space-y-6 p-6 text-foreground'>
      <header className='space-y-2'>
        <h1 className='text-2xl font-semibold'>{t('crm.privateData.title')}</h1>
        <p className='text-sm text-muted-foreground'>{t('crm.privateData.description')}</p>
        <div className='rounded-md border p-3 text-sm'>
          <strong>{t('crm.privateData.protectionTitle')}</strong>
          <p className='mt-1'>{t('crm.privateData.protectionDescription')}</p>
        </div>
      </header>

      <div className='space-y-2'>
        <label htmlFor='private-contact' className='text-sm font-medium'>
          {t('crm.privateData.contact')}
        </label>
        <select
          id='private-contact'
          value={contactId}
          onChange={(event) => setContactId(event.target.value)}
          disabled={loadingContacts}
          className='h-10 w-full rounded-md border border-input bg-background px-3 text-sm'
        >
          <option value=''>{loadingContacts ? t('crm.privateData.loading') : t('crm.privateData.chooseContact')}</option>
          {contacts.map((contact) => (
            <option key={contact.id} value={contact.id}>{contact.name}</option>
          ))}
        </select>
      </div>

      {error ? <p role='alert' className='rounded-md border border-destructive p-3 text-sm text-destructive'>{error}</p> : null}
      {message ? <p role='status' className='rounded-md border p-3 text-sm'>{message}</p> : null}

      {contactId ? (
        <>
          {loadingValues ? (
            <p className='text-sm text-muted-foreground'>{t('crm.privateData.loading')}</p>
          ) : (
            <section className='grid gap-4 md:grid-cols-2'>
              {field('pesel', t('crm.privateData.pesel'))}
              {field('dataUrodzenia', t('crm.privateData.birthDate'), 'date')}
              <div className='space-y-2'>
                <label htmlFor='typDokumentuTozsamosci' className='text-sm font-medium'>{t('crm.privateData.documentType')}</label>
                <select
                  id='typDokumentuTozsamosci'
                  value={values.typDokumentuTozsamosci}
                  onChange={(event) => set('typDokumentuTozsamosci')(event.target.value)}
                  className='h-10 w-full rounded-md border border-input bg-background px-3 text-sm'
                >
                  <option value=''>{t('crm.privateData.notProvided')}</option>
                  <option value='dowod_osobisty'>{t('crm.privateData.idCard')}</option>
                  <option value='paszport'>{t('crm.privateData.passport')}</option>
                  <option value='karta_pobytu'>{t('crm.privateData.residenceCard')}</option>
                  <option value='inny'>{t('crm.privateData.other')}</option>
                </select>
              </div>
              {field('numerDokumentuTozsamosci', t('crm.privateData.documentNumber'))}
              {field('numerPaszportu', t('crm.privateData.passportNumber'))}
              {field('adresPrywatny', t('crm.privateData.privateAddress'))}
              {field('telefonPrywatny', t('crm.privateData.privatePhone'), 'tel')}
              {field('emailPrywatny', t('crm.privateData.privateEmail'), 'email')}
              {field('numerRachunkuBankowego', t('crm.privateData.bankAccount'))}
              <div className='space-y-2 md:col-span-2'>
                <label htmlFor='pozostaleIdentyfikatory' className='text-sm font-medium'>{t('crm.privateData.otherIdentifiers')}</label>
                <textarea
                  id='pozostaleIdentyfikatory'
                  value={values.pozostaleIdentyfikatory}
                  onChange={(event) => set('pozostaleIdentyfikatory')(event.target.value)}
                  className='min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm'
                  maxLength={2000}
                  autoComplete='off'
                />
              </div>
            </section>
          )}
          <div className='flex justify-end'>
            <button
              type='button'
              onClick={() => void save()}
              disabled={saving || loadingValues}
              className='inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50'
            >
              {saving ? t('crm.privateData.saving') : t('crm.privateData.save')}
            </button>
          </div>
        </>
      ) : (
        <p className='text-sm text-muted-foreground'>{t('crm.privateData.selectHint')}</p>
      )}
    </main>
  );
}
