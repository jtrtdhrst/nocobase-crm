import { ApiClientError, createUuid, useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Button } from '#components/ui/button';
import { Label } from '#components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { CrmFormDialog } from './shared.js';

interface ProjectOption {
  readonly id: string;
  readonly title?: string | null;
  readonly amountCents?: number | null;
  readonly currency?: string | null;
  readonly project: {
    readonly id: string;
    readonly title?: string | null;
    readonly status?: string | null;
  } | null;
}

/**
 * The Project entry of a company preview or Customer 360 profile. A Project
 * starts only from a won Opportunity of this company, so with no won
 * opportunity the section explains the order instead of offering a shortcut.
 */
export function CompanyProjects({
  companyId,
}: {
  readonly companyId: string;
}): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const canCreate = useCan({
    resource: { type: 'composite', id: 'crm.projects' },
    action: 'create',
  }).can;
  const [options, setOptions] = useState<ProjectOption[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; title?: string } | null>(
    null,
  );

  const load = useCallback(async (): Promise<void> => {
    setStatus('loading');
    try {
      const body = await api.request<{ data?: ProjectOption[] }>({
        path: `/crmProjects/options/${encodeURIComponent(companyId)}`,
        method: 'GET',
      });
      setOptions(body?.data ?? []);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [api, companyId]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; load toggles the status.
    void load();
  }, [load]);

  const selectedOption = options.find((option) => option.id === selected);
  const existingProjects = options.filter(
    (
      option,
    ): option is ProjectOption & {
      project: NonNullable<ProjectOption['project']>;
    } => option.project !== null,
  );

  const start = (): void => {
    setError(null);
    setSelected(options.find((option) => !option.project)?.id ?? '');
    setOpen(true);
  };

  const submit = async (): Promise<void> => {
    if (!selectedOption) return;
    if (selectedOption.project) {
      setOpen(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body = await api.request<{
        data?: { id?: string; title?: string };
      }>({
        path: '/crmProjects/createFromOpportunity',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `${Date.now()}.${createUuid()}`,
        },
        body: JSON.stringify({ opportunityId: selectedOption.id }),
      });
      const project = body?.data;
      setCreated(project?.id ? { id: project.id, title: project.title } : null);
      setOpen(false);
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiClientError && cause.status === 403
          ? t('crm.projects.forbidden')
          : t('crm.failed'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className='space-y-2'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p className='text-sm font-medium'>{t('crm.projects.title')}</p>
        <Button
          type='button'
          size='sm'
          variant='outline'
          disabled={!canCreate || status !== 'ready' || options.length === 0}
          title={
            status === 'ready' && options.length === 0
              ? t('crm.projects.needsWonOpportunity')
              : undefined
          }
          onClick={start}
        >
          {t('crm.projects.create')}
        </Button>
      </div>
      {status === 'loading' ? (
        <p className='text-sm text-muted-foreground' role='status'>
          {t('status.loading')}
        </p>
      ) : status === 'error' ? (
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.projects.loadFailed')}
        </p>
      ) : options.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.projects.needsWonOpportunity')}
        </p>
      ) : (
        <ul className='divide-y divide-border'>
          {existingProjects.map((option) => (
            <li key={option.id} className='py-2 first:pt-0 last:pb-0'>
              <Link
                to={`/crm/projects?projectId=${encodeURIComponent(option.project.id)}`}
              >
                {option.project.title || t('crm.projects.title')}
              </Link>
              <p className='text-xs text-muted-foreground'>
                {option.title ?? ''}
              </p>
            </li>
          ))}
        </ul>
      )}
      {created ? (
        <p className='text-sm'>
          <Link
            to={`/crm/projects?projectId=${encodeURIComponent(created.id)}`}
          >
            {t('crm.projects.openCreated')}
            {created.title ? `: ${created.title}` : ''}
          </Link>
        </p>
      ) : null}
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.projects.create')}
        submitLabel={t('crm.projects.create')}
        onSubmit={submit}
      >
        <div className='space-y-2'>
          <Label htmlFor='project-source-opportunity'>
            {t('crm.projects.sourceOpportunity')}
          </Label>
          <Select
            value={selected}
            onValueChange={(value) => setSelected(String(value))}
          >
            <SelectTrigger id='project-source-opportunity'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.title ?? option.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {selectedOption?.project ? (
          <p className='text-sm'>
            <Link
              to={`/crm/projects?projectId=${encodeURIComponent(selectedOption.project.id)}`}
            >
              {t('crm.projects.alreadyExists')}
            </Link>
          </p>
        ) : null}
        {error ? (
          <p className='text-sm text-destructive' role='alert'>
            {error}
          </p>
        ) : null}
        {saving ? (
          <span className='sr-only' role='status'>
            {t('status.loading')}
          </span>
        ) : null}
      </CrmFormDialog>
    </section>
  );
}
