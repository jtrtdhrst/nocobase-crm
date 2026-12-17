import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect, useState, type ReactElement } from 'react';

type CompanyOption = { readonly id: string; readonly name: string };
type BusinessContext = {
  celeBiznesowe: string;
  problemyBiznesowe: string;
  potrzebyZakupowe: string;
  obecneRozwiazania: string;
  konkurencja: string;
  zakresBudzetu: string;
  kryteriaZakupu: string;
  strukturaDecyzyjna: string;
  obiekcje: string;
  historiaNegocjacji: string;
  warunkiHandlowe: string;
  warunkiUmowy: string;
  historiaRelacji: string;
  nastepnyKrok: string;
  dataNastepnegoKontaktu: string;
};

const EMPTY: BusinessContext = {
  celeBiznesowe: '',
  problemyBiznesowe: '',
  potrzebyZakupowe: '',
  obecneRozwiazania: '',
  konkurencja: '',
  zakresBudzetu: '',
  kryteriaZakupu: '',
  strukturaDecyzyjna: '',
  obiekcje: '',
  historiaNegocjacji: '',
  warunkiHandlowe: '',
  warunkiUmowy: '',
  historiaRelacji: '',
  nastepnyKrok: '',
  dataNastepnegoKontaktu: '',
};

const FIELDS: readonly { key: keyof BusinessContext; label: string }[] = [
  { key: 'celeBiznesowe', label: 'crm.companyBusinessContext.businessGoals' },
  { key: 'problemyBiznesowe', label: 'crm.companyBusinessContext.businessProblems' },
  { key: 'potrzebyZakupowe', label: 'crm.companyBusinessContext.purchasingNeeds' },
  { key: 'obecneRozwiazania', label: 'crm.companyBusinessContext.currentSolutions' },
  { key: 'konkurencja', label: 'crm.companyBusinessContext.competitors' },
  { key: 'zakresBudzetu', label: 'crm.companyBusinessContext.budgetRange' },
  { key: 'kryteriaZakupu', label: 'crm.companyBusinessContext.purchaseCriteria' },
  { key: 'strukturaDecyzyjna', label: 'crm.companyBusinessContext.decisionStructure' },
  { key: 'obiekcje', label: 'crm.companyBusinessContext.objections' },
  { key: 'historiaNegocjacji', label: 'crm.companyBusinessContext.negotiationHistory' },
  { key: 'warunkiHandlowe', label: 'crm.companyBusinessContext.commercialTerms' },
  { key: 'warunkiUmowy', label: 'crm.companyBusinessContext.contractTerms' },
  { key: 'historiaRelacji', label: 'crm.companyBusinessContext.relationshipHistory' },
  { key: 'nastepnyKrok', label: 'crm.companyBusinessContext.nextStep' },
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
    const value = row as Record<string, unknown>;
    if (typeof value.id !== 'string' || typeof value.name !== 'string') return [];
    return [{ id: value.id, name: value.name }];
  });
}

export default function CompanyBusinessContextPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [values, setValues] = useState<BusinessContext>(EMPTY);
  const [loadingCompanies, setLoadingCompanies] = useState(true);
  const [loadingValues, setLoadingValues] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    void api.request<unknown>({
      path: '/crmCompanies/findMany',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 100 }),
    }).then((body) => {
      if (active) setCompanies(unwrapCompanies(body));
    }).catch(() => {
      if (active) setError(t('crm.companyBusinessContext.companiesLoadFailed'));
    }).finally(() => {
      if (active) setLoadingCompanies(false);
    });
    return () => { active = false; };
  }, [api, t]);

  useEffect(() => {
    let active = true;
    if (!companyId) {
      setValues(EMPTY);
      setError('');
      setMessage('');
      return () => { active = false; };
    }
    setLoadingValues(true);
    setError('');
    setMessage('');
    void api.request<{ data?: { values?: Partial<BusinessContext> } }>({
      path: `/crmCompanies/${encodeURIComponent(companyId)}/businessContext`,
      method: 'GET',
    }).then((response) => {
      if (active) setValues({ ...EMPTY, ...response.data?.values });
    }).catch(() => {
      if (active) {
        setValues(EMPTY);
        setError(t('crm.companyBusinessContext.readFailed'));
      }
    }).finally(() => {
      if (active) setLoadingValues(false);
    });
    return () => { active = false; };
  }, [api, companyId, t]);

  const set = (key: keyof BusinessContext) =>
    (value: string): void => setValues((current) => ({ ...current, [key]: value }));

  const save = async (): Promise<void> => {
    if (!companyId) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await api.request({
        path: `/crmCompanies/${encodeURIComponent(companyId)}/businessContext`,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      setMessage(t('crm.companyBusinessContext.saved'));
    } catch {
      setError(t('crm.companyBusinessContext.writeFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className='mx-auto w-full max-w-5xl space-y-6 p-6 text-foreground'>
      <header className='space-y-2'>
        <h1 className='text-2xl font-semibold'>{t('crm.companyBusinessContext.title')}</h1>
        <p className='text-sm text-muted-foreground'>{t('crm.companyBusinessContext.description')}</p>
        <div className='rounded-md border p-3 text-sm'>
          <strong>{t('crm.companyBusinessContext.aiTitle')}</strong>
          <p className='mt-1'>{t('crm.companyBusinessContext.aiDescription')}</p>
        </div>
      </header>

      <div className='space-y-2'>
        <label htmlFor='context-company' className='text-sm font-medium'>
          {t('crm.companyBusinessContext.company')}
        </label>
        <select
          id='context-company'
          value={companyId}
          onChange={(event) => setCompanyId(event.target.value)}
          disabled={loadingCompanies}
          className='h-10 w-full rounded-md border border-input bg-background px-3 text-sm'
        >
          <option value=''>{loadingCompanies ? t('crm.companyBusinessContext.loading') : t('crm.companyBusinessContext.chooseCompany')}</option>
          {companies.map((company) => (
            <option key={company.id} value={company.id}>{company.name}</option>
          ))}
        </select>
      </div>

      {error ? <p role='alert' className='rounded-md border border-destructive p-3 text-sm text-destructive'>{error}</p> : null}
      {message ? <p role='status' className='rounded-md border p-3 text-sm'>{message}</p> : null}

      {companyId ? (
        <>
          {loadingValues ? (
            <p className='text-sm text-muted-foreground'>{t('crm.companyBusinessContext.loading')}</p>
          ) : (
            <section className='grid gap-4 md:grid-cols-2'>
              {FIELDS.map((field) => (
                <div key={field.key} className='space-y-2'>
                  <label htmlFor={field.key} className='text-sm font-medium'>{t(field.label)}</label>
                  <textarea
                    id={field.key}
                    value={values[field.key]}
                    onChange={(event) => set(field.key)(event.target.value)}
                    className='min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm'
                    maxLength={field.key === 'nastepnyKrok' ? 2000 : 8000}
                  />
                </div>
              ))}
              <div className='space-y-2'>
                <label htmlFor='dataNastepnegoKontaktu' className='text-sm font-medium'>
                  {t('crm.companyBusinessContext.nextContactDate')}
                </label>
                <input
                  id='dataNastepnegoKontaktu'
                  type='date'
                  value={values.dataNastepnegoKontaktu}
                  onChange={(event) => set('dataNastepnegoKontaktu')(event.target.value)}
                  className='h-10 w-full rounded-md border border-input bg-background px-3 text-sm'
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
              {saving ? t('crm.companyBusinessContext.saving') : t('crm.companyBusinessContext.save')}
            </button>
          </div>
        </>
      ) : (
        <p className='text-sm text-muted-foreground'>{t('crm.companyBusinessContext.selectHint')}</p>
      )}
    </main>
  );
}
