import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Button } from '#components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '#components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { StatusBadge } from '#components/status-badge';
import type { CrmContact } from './model.js';

export interface CompanyEmailReview {
  readonly id: string;
  readonly companyId?: string | null;
  readonly companyName?: string | null;
  readonly legacyEmail: string;
  readonly status: string;
  readonly resolutionContactId?: string | null;
  readonly resolvedAt?: string | null;
  readonly resolvedBy?: string | null;
  readonly decisionNote?: string | null;
}

async function listReviews(
  api: ReturnType<typeof useApiClient>,
): Promise<CompanyEmailReview[]> {
  const body = await api.request<unknown>({
    path: '/crmCompanyEmailMigrationReview/list',
    method: 'GET',
  });
  const data = (body as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data as CompanyEmailReview[]) : [];
}

async function resolveReview(
  api: ReturnType<typeof useApiClient>,
  id: string,
  values: { action: 'assign' | 'outdated'; contactId?: string },
): Promise<void> {
  await api.request({
    path: `/crmCompanyEmailMigrationReview/${encodeURIComponent(id)}/resolve`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
}

function ReviewRow({
  review,
  contacts,
  canResolve,
  onResolved,
}: {
  readonly review: CompanyEmailReview;
  readonly contacts: readonly CrmContact[];
  readonly canResolve: boolean;
  readonly onResolved: () => void | Promise<void>;
}): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [contactId, setContactId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const companyContacts = contacts.filter(
    (contact) => contact.companyId === review.companyId,
  );
  const run = async (values: {
    action: 'assign' | 'outdated';
    contactId?: string;
  }): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await resolveReview(api, review.id, values);
      await onResolved();
    } catch (cause) {
      setError(
        cause instanceof ApiClientError && cause.status === 409
          ? t('crm.companyEmailMigration.contactHasEmail')
          : cause instanceof ApiClientError && cause.status === 403
            ? t('crm.forbidden')
            : t('crm.failed'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className='grid gap-2 py-3 first:pt-0 last:pb-0'>
      <div className='flex flex-wrap items-center gap-2'>
        <span className='font-medium'>{review.companyName || '—'}</span>
        <span className='text-sm text-muted-foreground'>
          {review.legacyEmail}
        </span>
        <StatusBadge tone={review.status === 'pending' ? 'warning' : 'success'}>
          {t(`crm.companyEmailMigration.statuses.${review.status}`)}
        </StatusBadge>
      </div>
      {review.decisionNote ? (
        <p className='text-xs text-muted-foreground'>{review.decisionNote}</p>
      ) : null}
      {review.status === 'pending' && canResolve ? (
        <div className='flex flex-wrap items-center gap-2'>
          <Select
            value={contactId}
            onValueChange={(value) => setContactId(value ?? '')}
          >
            <SelectTrigger
              className='w-64'
              aria-label={t('crm.companyEmailMigration.contact')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {companyContacts.map((contact) => (
                <SelectItem key={contact.id} value={contact.id}>
                  {[contact.firstName, contact.lastName]
                    .filter(Boolean)
                    .join(' ')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type='button'
            size='sm'
            disabled={!contactId || busy}
            onClick={() => void run({ action: 'assign', contactId })}
          >
            {t('crm.companyEmailMigration.assign')}
          </Button>
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={busy}
            onClick={() => void run({ action: 'outdated' })}
          >
            {t('crm.companyEmailMigration.outdated')}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : null}
    </li>
  );
}

/**
 * The administrative queue of company addresses the migration could not move
 * to one person. It is hidden from roles without the explicit migration grant
 * and never appears on the company record itself.
 */
export function CompanyEmailReviewPanel({
  contacts,
}: {
  readonly contacts: readonly CrmContact[];
}): ReactElement | null {
  const { t } = useTranslation();
  const api = useApiClient();
  const { can: canView } = useCan({
    resource: { type: 'composite', id: 'crm.companyEmailMigration' },
    action: 'view',
  });
  const { can: canResolve } = useCan({
    resource: { type: 'composite', id: 'crm.companyEmailMigration' },
    action: 'resolve',
  });
  const [reviews, setReviews] = useState<CompanyEmailReview[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      setReviews(await listReviews(api));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    if (!canView) return;
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here.
    void reload();
  }, [canView, reload]);

  if (!canView) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className='text-base'>
          {t('crm.companyEmailMigration.title')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className='text-sm text-muted-foreground' role='status'>
            {t('status.loading')}
          </p>
        ) : error ? (
          <div className='flex items-center gap-2'>
            <p className='text-sm text-destructive' role='alert'>
              {t('crm.companyEmailMigration.loadFailed')}
            </p>
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={() => void reload()}
            >
              {t('crm.customers.retry')}
            </Button>
          </div>
        ) : reviews.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {t('crm.companyEmailMigration.empty')}
          </p>
        ) : (
          <ul className='divide-y divide-border'>
            {reviews.map((review) => (
              <ReviewRow
                key={review.id}
                review={review}
                contacts={contacts}
                canResolve={canResolve}
                onResolved={reload}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
