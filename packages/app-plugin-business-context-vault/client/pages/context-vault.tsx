import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect, useState, type ReactElement } from 'react';

const NS = '@nocobase/app-plugin-business-context-vault';

const EMPTY_CONTEXT = {
  celeBiznesowe: '',
  problemyBiznesowe: '',
  potrzebyZakupowe: '',
  obecneRozwiazania: '',
  konkurencyjniDostawcy: '',
  zakresBudzetu: '',
  kryteriaZakupu: '',
  procesDecyzyjny: '',
  osobyDecyzyjne: '',
  obiekcje: '',
  historiaNegocjacji: '',
  warunkiHandlowe: '',
  warunkiUmowy: '',
  notatkiWewnetrzne: '',
  historiaRelacji: '',
  nastepnyKrok: '',
  dataNastepnegoKontaktu: '',
};

type ContextForm = typeof EMPTY_CONTEXT;

type CompanyOption = {
  readonly id: string;
  readonly name: string;
};

const FIELDS: readonly {
  readonly key: keyof ContextForm;
  readonly label: string;
  readonly hint?: string;
}[] = [
  { key: 'celeBiznesowe', label: 'fields.celeBiznesowe' },
  { key: 'problemyBiznesowe', label: 'fields.problemyBiznesowe' },
  { key: 'potrzebyZakupowe', label: 'fields.potrzebyZakupowe' },
  { key: 'obecneRozwiazania', label: 'fields.obecneRozwiazania' },
  { key: 'konkurencyjniDostawcy', label: 'fields.konkurencyjniDostawcy' },
  { key: 'zakresBudzetu', label: 'fields.zakresBudzetu' },
  { key: 'kryteriaZakupu', label: 'fields.kryteriaZakupu' },
  { key: 'procesDecyzyjny', label: 'fields.procesDecyzyjny' },
  { key: 'osobyDecyzyjne', label: 'fields.osobyDecyzyjne' },
  { key: 'obiekcje', label: 'fields.obiekcje' },
  { key: 'historiaNegocjacji', label: 'fields.historiaNegocjacji' },
  { key: 'warunkiHandlowe', label: 'fields.warunkiHandlowe' },
  { key: 'warunkiUmowy', label: 'fields.warunkiUmowy' },
  { key: 'notatkiWewnetrzne', label: 'fields.notatkiWewnetrzne' },
  { key: 'historiaRelacji', label: 'fields.historiaRelacji' },
  { key: 'nastepnyKrok', label: 'fields.nastepnyKrok' },
  { key: 'dataNastepnegoKontaktu', label: 'fields.dataNastepnegoKontaktu' },
];

function unwrapCompanies(body: unknown): CompanyOption[] {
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
    const record = row as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.name !== 'string') {
      return [];
    }
    return [{ id: record.id, name: record.name }];
  });
}

export default function BusinessContextVaultPage(): ReactElement {
  const { t } = useTranslation(NS);
  const api = useApiClient();
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [form, setForm] = useState<ContextForm>(EMPTY_CONTEXT);
  const [loadingCompanies, setLoadingCompanies] = useState(true);
  const [loadingContext, setLoadingContext] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    void api
      .request<unknown>({
        path: '/crmCompanies/findMany',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 100 }),
      })
      .then((body) => {
        if (active) setCompanies(unwrapCompanies(body));
      })
      .catch(() => {
        if (active) setError(t('page.companiesLoadFailed'));
      })
      .finally(() => {
        if (active) setLoadingCompanies(false);
      });
    return () => {
      active = false;
    };
  }, [api, t]);

  useEffect(() => {
    let active = true;
    if (!companyId) {
      setForm(EMPTY_CONTEXT);
      setError('');
      setNotice('');
      return () => {
        active = false;
      };
    }
    setLoadingContext(true);
    setError('');
    setNotice('');
    void api
      .request<{ data?: { context?: Partial<ContextForm> } }>({
        path: `/businessContextVault/companies/${encodeURIComponent(companyId)}`,
        method: 'GET',
      })
      .then((response) => {
        if (active) setForm({ ...EMPTY_CONTEXT, ...response.data?.context });
      })
      .catch(() => {
        if (active) {
          setForm(EMPTY_CONTEXT);
          setError(t('page.readFailed'));
        }
      })
      .finally(() => {
        if (active) setLoadingContext(false);
      });
    return () => {
      active = false;
    };
  }, [api, companyId, t]);

  const save = async (): Promise<void> => {
    if (!companyId) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.request({
        path: `/businessContextVault/companies/${encodeURIComponent(companyId)}`,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      setNotice(t('page.saved'));
    } catch {
      setError(t('page.writeFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className='mx-auto w-full max-w-5xl space-y-6 p-6 text-foreground'>
      <header className='space-y-1'>
        <h1 className='text-2xl font-semibold'>{t('page.title')}</h1>
        <p className='text-sm text-muted-foreground'>{t('page.description')}</p>
      </header>

      <section className='space-y-2'>
        <label htmlFor='vault-company' className='text-sm font-medium'>
          {t('page.company')}
        </label>
        <select
          id='vault-company'
          className='h-10 w-full rounded-md border border-input bg-background px-3 text-sm'
          value={companyId}
          onChange={(event) => setCompanyId(event.target.value)}
          disabled={loadingCompanies}
        >
          <option value=''>{loadingCompanies ? t('page.loading') : t('page.chooseCompany')}</option>
          {companies.map((company) => (
            <option key={company.id} value={company.id}>
              {company.name}
            </option>
          ))}
        </select>
      </section>

      {error ? (
        <p role='alert' className='rounded-md border border-destructive p-3 text-sm text-destructive'>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role='status' className='rounded-md border p-3 text-sm'>
          {notice}
        </p>
      ) : null}

      {companyId ? (
        <>
          {loadingContext ? (
            <p className='text-sm text-muted-foreground'>{t('page.loading')}</p>
          ) : (
            <section className='grid gap-4 md:grid-cols-2'>
              {FIELDS.map((field) => (
                <div key={field.key} className='space-y-2'>
                  <label htmlFor={field.key} className='text-sm font-medium'>
                    {t(field.label)}
                  </label>
                  <textarea
                    id={field.key}
                    className='min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm'
                    maxLength={field.key === 'nastepnyKrok' ? 2000 : 8000}
                    value={form[field.key]}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        [field.key]: event.target.value,
                      }))
                    }
                  />
                </div>
              ))}
            </section>
          )}
          <div className='flex justify-end'>
            <button
              type='button'
              className='inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50'
              onClick={() => void save()}
              disabled={saving || loadingContext}
            >
              {saving ? t('page.saving') : t('page.save')}
            </button>
          </div>
        </>
      ) : (
        <p className='text-sm text-muted-foreground'>{t('page.selectCompanyHint')}</p>
      )}
    </main>
  );
}
