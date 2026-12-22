import { ApiClientError, useApiClient } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  useCallback,
  useEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import { Alert, AlertDescription } from '#components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#components/ui/alert-dialog';
import { Loading } from '#components/loading';
import { Button } from '#components/ui/button';
import { announceDataChange } from '#hooks/use-data-changes';
import { RouteDrawer } from '#components/route-drawer';
import { StatusBadge } from '#components/status-badge';
import {
  deleteCustomerAttachment,
  deleteCustomerNote,
  getCustomer360,
  type Customer360,
  type CustomerAttachment,
  type CustomerKind,
  type CustomerMatter,
  type CustomerNote,
} from './customer-model.js';

const dateTime = (value?: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
};

/** A readable file size; the stored value may arrive as a number or a string. */
const fileSize = (value: number | string): string => {
  const bytes = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return String(value);
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'] as const;
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 1,
  }).format(size)} ${units[unit]}`;
};

function Field({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className='grid gap-0.5 sm:grid-cols-[8rem_1fr] sm:gap-2'>
      <dt className='text-sm text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 text-sm break-words'>{children}</dd>
    </div>
  );
}

function ConfirmDelete({
  open,
  busy,
  onOpenChange,
  onConfirm,
}: {
  readonly open: boolean;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirm: () => void;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('crm.customers.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('crm.customers.deleteDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>
            {t('crm.cancel')}
          </AlertDialogCancel>
          <Button variant='destructive' disabled={busy} onClick={onConfirm}>
            {busy ? t('crm.customers.deleting') : t('crm.customers.delete')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface Loaded {
  readonly profile: Customer360;
  readonly note?: CustomerNote;
  readonly matter?: CustomerMatter;
  readonly attachment?: CustomerAttachment;
}

export default function CrmCustomerRecordPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const navigate = useNavigate();
  const params = useParams();
  const customerType: CustomerKind =
    params.customerType === 'contact' ? 'contact' : 'company';
  const customerId = params.customerId ?? '';
  const recordKind = params.recordKind ?? '';
  const recordId = params.recordId ?? '';
  const { can: canDelete } = useCan({
    resource: { type: 'composite', id: 'crm.customers' },
    action: 'delete',
  });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | undefined>();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const profile = await getCustomer360(
          api,
          customerType,
          customerId,
          signal,
        );
        if (signal?.aborted) return;
        setLoaded({
          profile,
          ...(recordKind === 'note'
            ? { note: profile.notes.find((note) => note.id === recordId) }
            : {}),
          ...(recordKind === 'matter'
            ? {
                matter: profile.matters.find(
                  (matter) => matter.id === recordId,
                ),
              }
            : {}),
          ...(recordKind === 'attachment'
            ? {
                attachment: profile.attachments.find(
                  (attachment) => attachment.id === recordId,
                ),
              }
            : {}),
        });
        setError(null);
        setStatus(undefined);
      } catch (cause) {
        if (signal?.aborted) return;
        setError(cause instanceof Error ? cause.message : 'Request failed');
        setStatus(cause instanceof ApiClientError ? cause.status : undefined);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api, customerId, customerType, recordId, recordKind],
  );

  useEffect(() => {
    const controller = new AbortController();
    // oxlint-disable-next-line react/set-state-in-effect -- The first load starts here; reload toggles the loading flag.
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const remove = async (): Promise<void> => {
    setDeleting(true);
    setDeleteError(null);
    try {
      if (recordKind === 'note') {
        await deleteCustomerNote(api, customerType, customerId, recordId);
      } else if (recordKind === 'attachment') {
        await deleteCustomerAttachment(api, customerType, customerId, recordId);
      }
      setConfirming(false);
      // The profile stays mounted behind the drawer; tell it the record is gone
      // so it reads again instead of showing a deleted note or file.
      announceDataChange({
        scopes: [
          recordKind === 'note'
            ? 'crmNotes'
            : recordKind === 'attachment'
              ? 'crmAttachments'
              : 'crmMatters',
        ],
      });
      void navigate('..');
    } catch (cause) {
      setDeleteError(
        cause instanceof ApiClientError && cause.status === 403
          ? t('crm.forbidden')
          : t('crm.customers.deleteFailed'),
      );
    } finally {
      setDeleting(false);
    }
  };

  const note = loaded?.note;
  const matter = loaded?.matter;
  const attachment = loaded?.attachment;
  const title =
    note?.title ??
    matter?.title ??
    attachment?.filename ??
    t('crm.customers.record');

  return (
    <RouteDrawer title={title}>
      {loading && !loaded ? (
        <Loading label={t('crm.customers.loading')} className='min-h-24' />
      ) : error || !loaded ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-col items-start gap-2'>
            <p>
              {t(
                status === 404
                  ? 'crm.customers.notFound'
                  : status === 403
                    ? 'crm.customers.denied'
                    : status === 401
                      ? 'crm.customers.expired'
                      : 'crm.customers.loadFailed',
              )}
            </p>
            <Button variant='outline' onClick={() => void load()}>
              {t('crm.customers.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : !note && !matter && !attachment ? (
        <Alert>
          <AlertDescription>{t('crm.customers.recordGone')}</AlertDescription>
        </Alert>
      ) : (
        <div className='space-y-4'>
          {note ? (
            <dl className='grid gap-3'>
              <Field label={t('crm.customers.form.kind')}>
                <StatusBadge tone='neutral'>
                  {t(`crm.customers.kinds.${note.kind ?? 'note'}`)}
                </StatusBadge>
              </Field>
              <Field label={t('crm.customers.form.title')}>
                {note.title || '—'}
              </Field>
              <Field label={t('crm.customers.form.date')}>
                {dateTime(note.occurredAt)}
              </Field>
              {note.kind === 'email' ? (
                <>
                  <Field label={t('crm.customers.form.address')}>
                    {note.address || '—'}
                  </Field>
                  <Field label={t('crm.customers.form.direction')}>
                    {t(
                      `crm.customers.directions.${note.direction ?? 'inbound'}`,
                    )}
                  </Field>
                </>
              ) : null}
              <Field label={t('crm.customers.form.body')}>
                <span className='whitespace-pre-wrap'>{note.body || '—'}</span>
              </Field>
            </dl>
          ) : null}
          {matter ? (
            <dl className='grid gap-3'>
              <Field label={t('crm.customers.form.status')}>
                <StatusBadge
                  tone={
                    matter.status === 'closed'
                      ? 'success'
                      : matter.status === 'pending'
                        ? 'warning'
                        : 'info'
                  }
                >
                  {t(`crm.customers.matterStatus.${matter.status ?? 'open'}`)}
                </StatusBadge>
              </Field>
              <Field label={t('crm.matters.number')}>
                {matter.matterNumber || '—'}
              </Field>
              <Field label={t('crm.customers.form.openedAt')}>
                {dateTime(matter.openedAt)}
              </Field>
              <Field label={t('crm.customers.form.closedAt')}>
                {dateTime(matter.closedAt)}
              </Field>
              <Field label={t('crm.customers.form.description')}>
                <span className='whitespace-pre-wrap'>
                  {matter.description || '—'}
                </span>
              </Field>
            </dl>
          ) : null}
          {attachment ? (
            <dl className='grid gap-3'>
              <Field label={t('crm.customers.form.filename')}>
                {attachment.filename}
              </Field>
              <Field label={t('crm.customers.form.mimeType')}>
                {attachment.mimeType}
              </Field>
              <Field label={t('crm.customers.form.size')}>
                {fileSize(attachment.size)}
              </Field>
              <Field label={t('crm.customers.form.uploadedAt')}>
                {dateTime(attachment.createdAt)}
              </Field>
              {attachment.contentUrl ? (
                <Button
                  variant='outline'
                  nativeButton={false}
                  render={
                    <a
                      href={attachment.contentUrl}
                      download={attachment.filename}
                    />
                  }
                >
                  {t('crm.customers.download')}
                </Button>
              ) : null}
            </dl>
          ) : null}
          {canDelete && recordKind !== 'matter' ? (
            <div className='flex flex-wrap items-center gap-2 border-t pt-4'>
              <Button variant='destructive' onClick={() => setConfirming(true)}>
                {t('crm.customers.delete')}
              </Button>
              {deleteError ? (
                <p className='text-sm text-destructive' role='alert'>
                  {deleteError}
                </p>
              ) : null}
            </div>
          ) : null}
          <ConfirmDelete
            open={confirming}
            busy={deleting}
            onOpenChange={setConfirming}
            onConfirm={() => void remove()}
          />
        </div>
      )}
    </RouteDrawer>
  );
}
