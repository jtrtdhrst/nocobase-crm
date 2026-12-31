import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import { Button } from '#components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '#components/ui/card';
import { Input } from '#components/ui/input';
import { Label } from '#components/ui/label';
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
  readonly createdAt?: string | null;
}

type ReviewStatusFilter = 'all' | 'pending' | 'resolved';

const REVIEW_PAGE_SIZE = 100;
const STATUS_FILTERS: readonly ReviewStatusFilter[] = [
  'all',
  'pending',
  'resolved',
];

async function listReviews(
  api: ReturnType<typeof useApiClient>,
): Promise<CompanyEmailReview[]> {
  const rows: CompanyEmailReview[] = [];
  for (let offset = 0; ; offset += REVIEW_PAGE_SIZE) {
    const body = await api.request<unknown>({
      path: `/crmCompanyEmailMigrationReview/list?limit=${REVIEW_PAGE_SIZE}&offset=${offset}`,
      method: 'GET',
    });
    const data = (body as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) {
      throw new Error('The legacy company email review response was invalid.');
    }
    rows.push(...(data as CompanyEmailReview[]));
    if (data.length < REVIEW_PAGE_SIZE) return rows;
  }
}

async function resolveReview(
  api: ReturnType<typeof useApiClient>,
  id: string,
  values: { action: 'assign' | 'outdated'; contactId?: string; note?: string },
): Promise<void> {
  await api.request({
    path: `/crmCompanyEmailMigrationReview/${encodeURIComponent(id)}/resolve`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
}

function formatDateTime(
  value: string | null | undefined,
  locale: string,
): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function personName(
  contact: Pick<CrmContact, 'firstName' | 'lastName'> | undefined,
): string {
  return contact
    ? [contact.firstName, contact.lastName].filter(Boolean).join(' ')
    : '';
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
  const { t, i18n } = useTranslation();
  const api = useApiClient();
  const [contactId, setContactId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const companyContacts = contacts.filter(
    (contact) => contact.companyId === review.companyId,
  );
  const resolutionContact = contacts.find(
    (contact) => contact.id === review.resolutionContactId,
  );
  const decidedAt = formatDateTime(review.resolvedAt, i18n.language);
  const pending = review.status === 'pending';
  const run = async (values: {
    action: 'assign' | 'outdated';
    contactId?: string;
  }): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await resolveReview(api, review.id, {
        ...values,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setNote('');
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
    <li
      className='grid gap-2 py-3 first:pt-0 last:pb-0'
      data-review-id={review.id}
    >
      <div className='flex flex-wrap items-center gap-2'>
        <span className='font-medium'>{review.companyName || '—'}</span>
        <span className='text-sm break-all text-muted-foreground'>
          {review.legacyEmail}
        </span>
        <StatusBadge
          tone={
            pending
              ? 'warning'
              : review.status === 'outdated'
                ? 'neutral'
                : 'success'
          }
        >
          {t(`crm.companyEmailMigration.statuses.${review.status}`)}
        </StatusBadge>
      </div>
      {!pending ? (
        <dl className='grid gap-1 text-xs text-muted-foreground'>
          {review.status === 'assigned' ? (
            <div className='flex flex-wrap gap-1'>
              <dt className='font-medium'>
                {t('crm.companyEmailMigration.assignedTo')}:
              </dt>
              <dd>
                {personName(resolutionContact) ||
                  review.resolutionContactId ||
                  '—'}
              </dd>
            </div>
          ) : null}
          {decidedAt ? (
            <div className='flex flex-wrap gap-1'>
              <dt className='font-medium'>
                {t('crm.companyEmailMigration.decidedAt')}:
              </dt>
              <dd>{decidedAt}</dd>
            </div>
          ) : null}
          {review.decisionNote ? (
            <div className='flex flex-wrap gap-1'>
              <dt className='font-medium'>
                {t('crm.companyEmailMigration.decisionNote')}:
              </dt>
              <dd>{review.decisionNote}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {pending && canResolve ? (
        <div className='grid gap-2'>
          {companyContacts.length ? (
            <div className='flex flex-wrap items-end gap-2'>
              <div className='grid gap-1'>
                <Label htmlFor={`review-contact-${review.id}`}>
                  {t('crm.companyEmailMigration.contact')}
                </Label>
                <Select
                  value={contactId}
                  onValueChange={(value) => setContactId(value ?? '')}
                >
                  <SelectTrigger
                    id={`review-contact-${review.id}`}
                    className='w-64 max-w-full'
                    aria-label={t('crm.companyEmailMigration.contact')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {companyContacts.map((contact) => (
                      <SelectItem key={contact.id} value={contact.id}>
                        {[personName(contact), contact.email]
                          .filter(Boolean)
                          .join(' · ')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type='button'
                size='sm'
                disabled={!contactId || busy}
                onClick={() => void run({ action: 'assign', contactId })}
              >
                {t('crm.companyEmailMigration.assign')}
              </Button>
            </div>
          ) : (
            <p className='text-sm text-muted-foreground'>
              {t('crm.companyEmailMigration.noContacts')}
            </p>
          )}
          <div className='grid gap-1'>
            <Label htmlFor={`review-note-${review.id}`}>
              {t('crm.companyEmailMigration.note')}
            </Label>
            <Input
              id={`review-note-${review.id}`}
              value={note}
              maxLength={1000}
              placeholder={t('crm.companyEmailMigration.notePlaceholder')}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <div>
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
 * and never appears on the company record itself. A resolved address keeps its
 * decision trail: the person it went to, when it was decided and the note.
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
  const [filter, setFilter] = useState<ReviewStatusFilter>('all');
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

  const pendingCount = reviews.filter(
    (review) => review.status === 'pending',
  ).length;
  const visible = useMemo(() => {
    const rows = reviews.filter((review) =>
      filter === 'all'
        ? true
        : filter === 'pending'
          ? review.status === 'pending'
          : review.status !== 'pending',
    );
    // Waiting decisions lead; server order stays intact inside each group.
    return [...rows].sort(
      (left, right) =>
        Number(right.status === 'pending') - Number(left.status === 'pending'),
    );
  }, [filter, reviews]);

  if (!canView) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className='text-base'>
          {t('crm.companyEmailMigration.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className='grid gap-3'>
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
        ) : (
          <>
            <div className='flex flex-wrap items-center gap-2'>
              <Select
                value={filter}
                onValueChange={(value) =>
                  setFilter(
                    STATUS_FILTERS.includes(value as ReviewStatusFilter)
                      ? (value as ReviewStatusFilter)
                      : 'all',
                  )
                }
              >
                <SelectTrigger
                  className='w-56'
                  aria-label={t('crm.companyEmailMigration.statusFilter')}
                >
                  <SelectValue>
                    {(value: unknown) =>
                      t(`crm.companyEmailMigration.filters.${String(value)}`)
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTERS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`crm.companyEmailMigration.filters.${value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className='text-sm text-muted-foreground'>
                {t('crm.companyEmailMigration.waitingCount', {
                  count: pendingCount,
                })}
              </span>
            </div>
            {visible.length === 0 ? (
              <p className='text-sm text-muted-foreground'>
                {reviews.length === 0
                  ? t('crm.companyEmailMigration.empty')
                  : t('crm.companyEmailMigration.emptyFiltered')}
              </p>
            ) : (
              <ul className='divide-y divide-border'>
                {visible.map((review) => (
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
          </>
        )}
      </CardContent>
    </Card>
  );
}
