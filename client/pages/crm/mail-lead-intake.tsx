// oxlint-disable
import {
  createUuid,
  useApiClient,
  useRealtimeRefresh,
  useToaster,
} from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import {
  MAIL_REALTIME_TOPIC,
  MAIL_VIRTUAL_FOLDER_IDS,
  useMailClient,
  type MailMessageSummary,
} from '@nocobase/app-plugin-mail/client';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { Link } from 'react-router';
import { useTranslation } from '@nocobase/i18n/client';
import { Button, buttonVariants } from '#components/ui/button';
import type { CrmLead } from './model.js';

interface Props {
  readonly leads: readonly CrmLead[];
  readonly onCaptured: () => Promise<void>;
}

/**
 * A view over native synchronized Mail, not an IMAP poller or duplicate message
 * store. Only the human-reviewed message becomes a CRM lead.
 */
export function MailLeadIntake({ leads, onCaptured }: Props): ReactElement {
  const mail = useMailClient();
  const api = useApiClient();
  const toaster = useToaster();
  const { t } = useTranslation();
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.leads' },
    action: 'create',
  });
  const [accounts, setAccounts] = useState(0);
  const [nextCursor, setNextCursor] = useState<string>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [messages, setMessages] = useState<readonly MailMessageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [captured, setCaptured] = useState<ReadonlySet<string>>(new Set());

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadMoreError(null);
    try {
      const [connected, page] = await Promise.all([
        mail.listAccounts(),
        mail.listMessages({
          folderId: MAIL_VIRTUAL_FOLDER_IDS.inbox,
          pageSize: 50,
        }),
      ]);
      setAccounts(connected.length);
      setMessages(
        page.items.filter(
          (message) =>
            !message.draft &&
            Boolean(message.from?.address) &&
            !message.folderIds.includes(MAIL_VIRTUAL_FOLDER_IDS.junk),
        ),
      );
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t('crm.mailIntake.loadFailed', {
              defaultValue: 'Unable to load synchronized inbox mail.',
            }),
      );
    } finally {
      setLoading(false);
    }
  }, [mail, t]);

  /* oxlint-disable react/set-state-in-effect */
  useEffect(() => {
    void refresh();
  }, [refresh]);
  /* oxlint-enable react/set-state-in-effect */

  // Use Mail's own user-scoped synchronization events and reconnect recovery.
  // No application poller or duplicate message storage.
  useRealtimeRefresh(MAIL_REALTIME_TOPIC, refresh, { delayMs: 200 });

  const loadMore = async (): Promise<void> => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await mail.listMessages({
        folderId: MAIL_VIRTUAL_FOLDER_IDS.inbox,
        pageSize: 50,
        pageToken: nextCursor,
      });
      setMessages((old) => {
        const seen = new Set(
          old.map((message) => `${message.accountId}:${message.id}`),
        );
        return [
          ...old,
          ...page.items.filter((message) => {
            const key = `${message.accountId}:${message.id}`;
            return (
              !message.draft &&
              Boolean(message.from?.address) &&
              !message.folderIds.includes(MAIL_VIRTUAL_FOLDER_IDS.junk) &&
              !seen.has(key)
            );
          }),
        ];
      });
      setNextCursor(page.nextCursor);
      setLoadMoreError(null);
    } catch (cause) {
      // Keep the messages already shown when another page cannot be loaded.
      setLoadMoreError(cause instanceof Error ? cause.message : '');
    } finally {
      setLoadingMore(false);
    }
  };

  const pending = useMemo(() => {
    const linked = new Set(
      leads
        .filter((lead) => lead.sourceMailAccountId && lead.sourceMailMessageId)
        .map(
          (lead) => `${lead.sourceMailAccountId}:${lead.sourceMailMessageId}`,
        ),
    );
    return messages.filter((message) => {
      const key = `${message.accountId}:${message.id}`;
      return !linked.has(key) && !captured.has(key);
    });
  }, [captured, leads, messages]);

  const capture = useCallback(
    async (message: MailMessageSummary): Promise<boolean> => {
      if (busy) return false;
      const key = `${message.accountId}:${message.id}`;
      setBusy(key);
      try {
        await api.request({
          path: '/crmLeads/captureMail',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': `${Date.now()}.${createUuid()}`,
          },
          body: JSON.stringify({
            accountId: message.accountId,
            messageId: message.id,
          }),
        });
        setCaptured((old) => new Set([...old, key]));
        await onCaptured();
        toaster.show({
          type: 'success',
          title: t('crm.mailIntake.captured', {
            defaultValue:
              'Email captured as a lead. Review it before conversion.',
          }),
        });
        return true;
      } catch (cause) {
        toaster.show({
          type: 'error',
          title:
            cause instanceof Error
              ? cause.message
              : t('crm.mailIntake.captureFailed', {
                  defaultValue: 'Failed to capture message.',
                }),
        });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [api, busy, onCaptured, toaster, t],
  );

  const autoCapturedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!canCreate || loading || error !== null || pending.length === 0) return;
    const candidates = pending.filter((message) => {
      const key = `${message.accountId}:${message.id}`;
      return !autoCapturedRef.current.has(key);
    });
    if (candidates.length === 0) return;
    let cancelled = false;
    void (async () => {
      for (const message of candidates) {
        if (cancelled) break;
        const capturedNow = await capture(message);
        if (cancelled) break;
        // A message is marked auto-captured only when its capture
        // succeeded, so a transient failure is retried later.
        if (capturedNow) {
          autoCapturedRef.current.add(`${message.accountId}:${message.id}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canCreate, capture, error, loading, pending]);

  return (
    <section
      className='space-y-3 rounded-lg border p-4'
      aria-label={t('crm.mailIntake.regionLabel', {
        defaultValue: 'Incoming email leads',
      })}
    >
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h3 className='font-semibold'>
            {t('crm.mailIntake.title', { defaultValue: 'Incoming email' })}
          </h3>
          <p className='text-sm text-muted-foreground'>
            {t('crm.mailIntake.description', {
              defaultValue:
                'Synchronized through NocoBase Mail. Capture a message to qualify and convert it.',
            })}
          </p>
        </div>
        <div className='flex flex-wrap gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => void refresh()}
          >
            {t('crm.mailIntake.refresh', { defaultValue: 'Refresh' })}
          </Button>
          <Link
            to='/mail'
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('crm.mailIntake.openMail', { defaultValue: 'Open Mail' })}
          </Link>
        </div>
      </div>
      {loading ? (
        <p role='status' className='text-sm text-muted-foreground'>
          {t('crm.mailIntake.loading', { defaultValue: 'Loading Mail inbox…' })}
        </p>
      ) : null}
      {error !== null ? (
        <p
          role='alert'
          title={error || undefined}
          className='text-sm text-destructive'
        >
          {t('crm.mailIntake.loadFailed', {
            defaultValue: 'Unable to load synchronized inbox mail.',
          })}
        </p>
      ) : null}
      {!loading && error === null && accounts === 0 ? (
        <p className='text-sm'>
          {t('crm.mailIntake.noAccount', {
            defaultValue: 'No Mail account connected.',
          })}{' '}
          <Link className='underline' to='/me/mail'>
            {t('crm.mailIntake.connectAccount', {
              defaultValue: 'Connect an account',
            })}
          </Link>{' '}
          {t('crm.mailIntake.noAccountHint', {
            defaultValue:
              'in personal settings to enable native synchronization.',
          })}
        </p>
      ) : null}
      {!loading && error === null && accounts > 0 && pending.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.mailIntake.noPending', {
            defaultValue: 'No new incoming emails to qualify.',
          })}
        </p>
      ) : null}
      {pending.length > 0 ? (
        <ul
          className='divide-y'
          aria-label={t('crm.mailIntake.pendingLabel', {
            defaultValue: 'Uncaptured incoming messages',
          })}
        >
          {pending.map((message) => {
            const key = `${message.accountId}:${message.id}`;
            return (
              <li
                key={key}
                className='flex flex-wrap items-start justify-between gap-3 py-3'
              >
                <div className='min-w-0 flex-1'>
                  <p className='break-words font-medium'>
                    {message.subject ||
                      t('crm.mailIntake.noSubject', {
                        defaultValue: '(no subject)',
                      })}
                  </p>
                  <p className='break-words text-sm text-muted-foreground'>
                    {message.from?.name ? `${message.from.name} · ` : ''}
                    {message.from?.address}
                  </p>
                  {message.preview ? (
                    <p className='line-clamp-2 text-sm text-muted-foreground'>
                      {message.preview}
                    </p>
                  ) : null}
                </div>
                {canCreate ? (
                  <Button
                    type='button'
                    size='sm'
                    disabled={busy !== null}
                    onClick={() => void capture(message)}
                  >
                    {busy === key
                      ? t('crm.mailIntake.capturing', {
                          defaultValue: 'Capturing…',
                        })
                      : t('crm.mailIntake.capture', {
                          defaultValue: 'Capture lead',
                        })}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {nextCursor ? (
        <div className='space-y-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={loadingMore}
            onClick={() => void loadMore()}
          >
            {loadingMore
              ? t('crm.mailIntake.loadingMore', { defaultValue: 'Loading…' })
              : t('crm.mailIntake.loadMore', {
                  defaultValue: 'Load more emails',
                })}
          </Button>
          {loadMoreError !== null ? (
            <p role='alert' className='break-words text-sm text-destructive'>
              {t('crm.mailIntake.loadMoreFailed', {
                defaultValue: 'Unable to load additional messages.',
              })}
              {loadMoreError ? ` ${loadMoreError}` : ''}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
