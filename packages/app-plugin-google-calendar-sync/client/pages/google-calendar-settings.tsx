import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router';

import { Button } from '../components/ui/button.js';
import {
  disconnectAccount,
  loadAccounts,
  loadCalendars,
  loadStatus,
  patchCalendar,
  startOAuth,
  syncCalendar,
  type AccountView,
  type CalendarView,
  type StatusView,
} from '../lib/model.js';

interface SettingsData {
  accounts: AccountView[];
  calendars: CalendarView[];
  status: StatusView;
}

const formatDate = (value: string | null): string | null =>
  value ? new Date(value).toLocaleString() : null;

/**
 * The signed-in person's Google connection: accounts, calendar selection,
 * default writable calendar and per-calendar synchronization state. No token
 * or token fragment is ever part of an API view, so none can be shown here.
 */
export default function GoogleCalendarSettingsPage(): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [params] = useSearchParams();
  const [data, setData] = useState<SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [accounts, calendars, status] = await Promise.all([
        loadAccounts(api),
        loadCalendars(api),
        loadStatus(api),
      ]);
      setData({ accounts, calendars, status });
      setError(null);
    } catch {
      setError(t('googleCalendar.loadFailed'));
    }
  }, [api, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // The OAuth callback's outcome is derived from the URL, not stored again.
  const oauthResult = params.get('googleCalendar');
  const oauthNotice =
    oauthResult === 'connected'
      ? t('googleCalendar.connectedNotice')
      : oauthResult === 'error'
        ? t('googleCalendar.connectFailed', {
            reason: params.get('reason') ?? 'unknown',
          })
        : null;
  const displayedNotice = notice ?? oauthNotice;

  const run = useCallback(
    async (key: string, action: () => Promise<void>) => {
      if (busy) return;
      setBusy(key);
      setError(null);
      try {
        await action();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  const connect = (accountId?: string): void => {
    void run(`connect:${accountId ?? 'new'}`, async () => {
      const url = await startOAuth(api, accountId);
      window.location.assign(url);
    });
  };

  if (!data) {
    return (
      <section className='flex flex-col gap-4'>
        <h1 className='text-lg font-semibold'>
          {t('googleCalendar.settings.title')}
        </h1>
        {error ? (
          <p role='alert' className='text-sm text-destructive'>
            {error}
          </p>
        ) : (
          <p className='text-sm text-muted-foreground'>
            {t('googleCalendar.busy')}
          </p>
        )}
      </section>
    );
  }

  return (
    <section className='flex flex-col gap-6'>
      <header className='flex flex-col gap-1'>
        <h1 className='text-lg font-semibold'>
          {t('googleCalendar.settings.title')}
        </h1>
        <p className='text-sm text-muted-foreground'>
          {t('googleCalendar.settings.description')}
        </p>
      </header>

      {displayedNotice ? (
        <p className='rounded-lg border bg-muted px-3 py-2 text-sm'>
          {displayedNotice}
        </p>
      ) : null}
      {error ? (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      ) : null}
      {!data.status.configured ? (
        <p className='rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground'>
          {t('googleCalendar.notConfigured')}
        </p>
      ) : null}

      <section className='flex flex-col gap-3'>
        <div className='flex items-center justify-between gap-3'>
          <h2 className='text-sm font-semibold'>
            {t('googleCalendar.accounts')}
          </h2>
          <Button
            size='sm'
            disabled={!data.status.configured || busy !== null}
            onClick={() => connect()}
          >
            {t('googleCalendar.connect')}
          </Button>
        </div>
        {data.accounts.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {t('googleCalendar.noAccounts')}
          </p>
        ) : (
          <ul className='flex flex-col divide-y rounded-lg border'>
            {data.accounts.map((account) => (
              <li
                key={account.id}
                className='flex flex-wrap items-center justify-between gap-3 px-3 py-2'
              >
                <div className='flex flex-col'>
                  <span className='text-sm font-medium'>{account.email}</span>
                  <span className='text-xs text-muted-foreground'>
                    {t('googleCalendar.accountStatus')}: {account.status}
                    {account.lastErrorCode ? ` · ${account.lastErrorCode}` : ''}
                  </span>
                  <span className='text-xs text-muted-foreground'>
                    {t('googleCalendar.scopes')}:{' '}
                    {account.grantedScopes.join(', ') || '—'}
                  </span>
                </div>
                <div className='flex gap-2'>
                  <Button
                    variant='outline'
                    size='sm'
                    disabled={busy !== null}
                    onClick={() => connect(account.id)}
                  >
                    {t('googleCalendar.reconnect')}
                  </Button>
                  <Button
                    variant='destructive'
                    size='sm'
                    disabled={busy !== null}
                    onClick={() => {
                      if (
                        !window.confirm(t('googleCalendar.disconnectConfirm'))
                      )
                        return;
                      void run(`disconnect:${account.id}`, async () => {
                        await disconnectAccount(api, account.id);
                        await load();
                      });
                    }}
                  >
                    {t('googleCalendar.disconnect')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className='flex flex-col gap-3'>
        <h2 className='text-sm font-semibold'>
          {t('googleCalendar.calendars')}
        </h2>
        {data.calendars.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {t('googleCalendar.noCalendars')}
          </p>
        ) : (
          <ul className='flex flex-col divide-y rounded-lg border'>
            {data.calendars.map((calendar) => {
              const writable =
                calendar.accessRole === 'owner' ||
                calendar.accessRole === 'writer';
              return (
                <li key={calendar.id} className='flex flex-col gap-2 px-3 py-3'>
                  <div className='flex flex-wrap items-center justify-between gap-3'>
                    <div className='flex flex-col'>
                      <span className='text-sm font-medium'>
                        {calendar.summary ?? calendar.id}
                      </span>
                      <span className='text-xs text-muted-foreground'>
                        {calendar.accountEmail} · {calendar.accessRole} ·{' '}
                        {writable
                          ? t('googleCalendar.writable')
                          : t('googleCalendar.readOnly')}
                      </span>
                    </div>
                    <label className='flex items-center gap-2 text-sm'>
                      <input
                        type='checkbox'
                        checked={calendar.enabled}
                        disabled={busy !== null}
                        onChange={(event) => {
                          const enabled = event.currentTarget.checked;
                          void run(`calendar:${calendar.id}`, async () => {
                            await patchCalendar(api, calendar.id, {
                              enabled,
                              selected: enabled,
                            });
                            await load();
                          });
                        }}
                      />
                      {t('googleCalendar.showInPlanner')}
                    </label>
                  </div>
                  <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
                    <span>
                      {t('googleCalendar.status')}: {calendar.syncStatus}
                    </span>
                    <span>
                      {t('googleCalendar.lastSync')}:{' '}
                      {formatDate(calendar.lastSyncAt) ??
                        t('googleCalendar.never')}
                    </span>
                    {calendar.watchExpiresAt ? (
                      <span>
                        {t('googleCalendar.watchUntil')}:{' '}
                        {formatDate(calendar.watchExpiresAt)}
                      </span>
                    ) : null}
                    {calendar.nextRetryAt ? (
                      <span>
                        {t('googleCalendar.retryAt')}:{' '}
                        {formatDate(calendar.nextRetryAt)}
                      </span>
                    ) : null}
                    {calendar.lastError ? (
                      <span className='text-destructive'>
                        {calendar.lastError}
                      </span>
                    ) : null}
                  </div>
                  <div className='flex flex-wrap gap-2'>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={busy !== null || !calendar.enabled}
                      onClick={() => {
                        void run(`sync:${calendar.id}`, async () => {
                          const result = await syncCalendar(api, calendar.id);
                          setNotice(
                            t('googleCalendar.syncStarted', {
                              count: result.applied,
                            }),
                          );
                          await load();
                        });
                      }}
                    >
                      {t('googleCalendar.syncNow')}
                    </Button>
                    {writable ? (
                      <label className='flex items-center gap-2 text-sm'>
                        <input
                          type='radio'
                          name='default-writable'
                          checked={calendar.defaultWritable}
                          disabled={busy !== null}
                          onChange={() => {
                            void run(`default:${calendar.id}`, async () => {
                              await patchCalendar(api, calendar.id, {
                                defaultWritable: true,
                              });
                              await load();
                            });
                          }}
                        />
                        {t('googleCalendar.defaultWritable')}
                      </label>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </section>
  );
}
