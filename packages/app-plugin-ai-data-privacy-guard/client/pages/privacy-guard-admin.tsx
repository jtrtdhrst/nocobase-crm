import { useApiClient } from '@nocobase/app-client';
import { Button } from '../components/ui/button.js';
import { Input } from '../components/ui/input.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select.js';
import { Textarea } from '../components/ui/textarea.js';
import { useTranslation } from '@nocobase/i18n/client';
import { useCallback, useEffect, useState, type ReactElement } from 'react';

const NS = '@nocobase/app-plugin-ai-data-privacy-guard';

interface Policy {
  readonly id: number;
  readonly collection: string;
  readonly field: string;
  readonly action: string;
  readonly agentId: string | null;
  readonly toolId: string | null;
  readonly enabled: boolean;
}

interface AuditEvent {
  readonly id: number;
  readonly actorUserId: string;
  readonly collection: string;
  readonly decision: string;
  readonly correlationId: string;
  readonly createdAt?: string;
}

const ACTIONS = ['ALLOW', 'OMIT', 'REDACT', 'PARTIAL_MASK'] as const;

export default function PrivacyGuardAdminPage(): ReactElement {
  const { t } = useTranslation(NS);
  const api = useApiClient();
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [error, setError] = useState('');
  const [collection, setCollection] = useState('crmCompanies');
  const [field, setField] = useState('');
  const [action, setAction] = useState<(typeof ACTIONS)[number]>('REDACT');
  const [testJson, setTestJson] = useState(
    '{"name":"Jan Kowalski","email":"jan@example.test","industry":"IT"}',
  );
  const [testResult, setTestResult] = useState('');

  const load = useCallback(async () => {
    try {
      const [policyResponse, auditResponse] = await Promise.all([
        api.request<{ data: Policy[] }>({ path: 'aiPrivacyGuard/policies' }),
        api.request<{ data: AuditEvent[] }>({
          path: 'aiPrivacyGuard/auditEvents',
          query: { limit: 50 },
        }),
      ]);
      setPolicies(policyResponse.data);
      setAudit(auditResponse.data);
      setError('');
    } catch {
      setError(t('admin.loadFailed'));
    }
  }, [api, t]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [policyResponse, auditResponse] = await Promise.all([
          api.request<{ data: Policy[] }>({ path: 'aiPrivacyGuard/policies' }),
          api.request<{ data: AuditEvent[] }>({
            path: 'aiPrivacyGuard/auditEvents',
            query: { limit: 50 },
          }),
        ]);
        if (cancelled) return;
        setPolicies(policyResponse.data);
        setAudit(auditResponse.data);
      } catch {
        if (!cancelled) setError(t('admin.loadFailed'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, t]);

  const create = async () => {
    try {
      await api.request({
        path: 'aiPrivacyGuard/policies',
        method: 'POST',
        json: { collection, field, action, enabled: true },
      });
      setField('');
      await load();
    } catch {
      setError(t('admin.saveFailed'));
    }
  };

  const remove = async (id: number) => {
    try {
      await api.request({
        path: `aiPrivacyGuard/policies/${id}`,
        method: 'DELETE',
      });
      await load();
    } catch {
      setError(t('admin.saveFailed'));
    }
  };

  const test = async () => {
    try {
      const records = JSON.parse(testJson) as Record<string, unknown>;
      const response = await api.request<{ data: unknown }>({
        path: 'aiPrivacyGuard/testSanitize',
        method: 'POST',
        json: { collection, records: [records] },
      });
      setTestResult(JSON.stringify(response.data, null, 2));
    } catch {
      setTestResult(t('admin.testFailed'));
    }
  };

  return (
    <section className='space-y-6 p-6 text-foreground'>
      <header>
        <h1 className='text-xl font-semibold'>{t('admin.title')}</h1>
        <p className='text-sm text-muted-foreground'>
          {t('admin.description')}
        </p>
      </header>
      {error ? (
        <p
          role='alert'
          className='rounded border border-destructive p-3 text-sm'
        >
          {error}
        </p>
      ) : null}

      <section>
        <h2 className='mb-2 font-medium'>{t('admin.policiesTitle')}</h2>
        <table className='w-full text-sm'>
          <thead>
            <tr className='border-b text-left'>
              <th className='py-1'>{t('admin.collection')}</th>
              <th>{t('admin.field')}</th>
              <th>{t('admin.action')}</th>
              <th>{t('admin.agentTool')}</th>
              <th>{t('admin.enabled')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {policies.map((policy) => (
              <tr key={policy.id} className='border-b'>
                <td className='py-1'>{policy.collection}</td>
                <td>{policy.field}</td>
                <td>{policy.action}</td>
                <td>{policy.agentId ?? policy.toolId ?? '—'}</td>
                <td>{policy.enabled ? t('admin.yes') : t('admin.no')}</td>
                <td>
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    onClick={() => void remove(policy.id)}
                  >
                    {t('admin.delete')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className='space-y-2'>
        <h2 className='font-medium'>{t('admin.addTitle')}</h2>
        <div className='flex flex-wrap gap-2'>
          <Input
            aria-label={t('admin.collection')}
            className='w-44'
            value={collection}
            onChange={(event) => setCollection(event.target.value)}
          />
          <Input
            aria-label={t('admin.field')}
            className='w-44'
            value={field}
            onChange={(event) => setField(event.target.value)}
          />
          <Select
            value={action}
            onValueChange={(value) => {
              if (value) setAction(value);
            }}
          >
            <SelectTrigger aria-label={t('admin.action')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACTIONS.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type='button' variant='outline' onClick={() => void create()}>
            {t('admin.add')}
          </Button>
        </div>
      </section>

      <section className='space-y-2'>
        <h2 className='font-medium'>{t('admin.testTitle')}</h2>
        <Textarea
          aria-label={t('admin.testTitle')}
          className='min-h-24 font-mono'
          value={testJson}
          onChange={(event) => setTestJson(event.target.value)}
        />
        <Button type='button' variant='outline' onClick={() => void test()}>
          {t('admin.test')}
        </Button>
        {testResult ? (
          <pre className='whitespace-pre-wrap rounded border p-3 text-sm'>
            {testResult}
          </pre>
        ) : null}
      </section>

      <section>
        <h2 className='mb-2 font-medium'>{t('admin.auditTitle')}</h2>
        <table className='w-full text-sm'>
          <thead>
            <tr className='border-b text-left'>
              <th className='py-1'>{t('admin.actor')}</th>
              <th>{t('admin.collection')}</th>
              <th>{t('admin.decision')}</th>
              <th>{t('admin.correlation')}</th>
            </tr>
          </thead>
          <tbody>
            {audit.map((event) => (
              <tr key={event.id} className='border-b'>
                <td className='py-1'>{event.actorUserId}</td>
                <td>{event.collection}</td>
                <td>{event.decision}</td>
                <td>{event.correlationId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </section>
  );
}
