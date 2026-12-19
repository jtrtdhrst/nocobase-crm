/** Server-side Google Calendar configuration, read from the environment. */
export interface GoogleCalendarSyncConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Externally reachable HTTPS base URL Google calls for push notifications. */
  webhookBaseUrl: string;
  /** Where the OAuth callback sends the browser back to. */
  settingsPath: string;
  apiBaseUrl?: string;
  tokenUrl?: string;
  revokeUrl?: string;
  scopes: string[];
  stateTtlMs: number;
  /** Periodic reconciliation cadence for a calendar with no pending retry. */
  syncIntervalMs: number;
  /** How long before expiry a watch channel is renewed. */
  watchRenewBeforeMs: number;
  maxRetries: number;
  retryBaseMs: number;
  retryMaxMs: number;
  /** Debounce for duplicate webhook notifications of one calendar. */
  webhookDebounceMs: number;
  /** Requests one client may make to the public webhook in the window. */
  webhookRateLimitMax: number;
  webhookRateLimitWindowMs: number;
}

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

export const GOOGLE_CALENDAR_SETTINGS_PATH = '/me/google-calendar';

const int = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const env = (source: NodeJS.ProcessEnv, key: string, fallback = ''): string =>
  source[key]?.trim() ?? fallback;

/**
 * Missing credentials do not stop the application from booting: the settings
 * page reports the plugin as not configured and every Google call is refused.
 * A deployment supplies them through its environment.
 */
export function loadGoogleCalendarSyncConfig(
  source: NodeJS.ProcessEnv = process.env,
): GoogleCalendarSyncConfig {
  return {
    clientId: env(source, 'GOOGLE_CALENDAR_CLIENT_ID'),
    clientSecret: env(source, 'GOOGLE_CALENDAR_CLIENT_SECRET'),
    redirectUri: env(source, 'GOOGLE_CALENDAR_REDIRECT_URI'),
    webhookBaseUrl: env(source, 'GOOGLE_CALENDAR_WEBHOOK_BASE_URL').replace(
      /\/+$/,
      '',
    ),
    settingsPath: env(
      source,
      'GOOGLE_CALENDAR_SETTINGS_PATH',
      GOOGLE_CALENDAR_SETTINGS_PATH,
    ),
    apiBaseUrl: env(source, 'GOOGLE_CALENDAR_API_BASE_URL') || undefined,
    tokenUrl: env(source, 'GOOGLE_CALENDAR_TOKEN_URL') || undefined,
    revokeUrl: env(source, 'GOOGLE_CALENDAR_REVOKE_URL') || undefined,
    scopes: [...GOOGLE_CALENDAR_SCOPES],
    stateTtlMs: int(source.GOOGLE_CALENDAR_STATE_TTL_MS, 10 * 60_000),
    syncIntervalMs: int(source.GOOGLE_CALENDAR_SYNC_INTERVAL_MS, 5 * 60_000),
    watchRenewBeforeMs: int(
      source.GOOGLE_CALENDAR_WATCH_RENEW_BEFORE_MS,
      6 * 60 * 60_000,
    ),
    maxRetries: int(source.GOOGLE_CALENDAR_MAX_RETRIES, 5),
    retryBaseMs: int(source.GOOGLE_CALENDAR_RETRY_BASE_MS, 30_000),
    retryMaxMs: int(source.GOOGLE_CALENDAR_RETRY_MAX_MS, 30 * 60_000),
    webhookDebounceMs: int(source.GOOGLE_CALENDAR_WEBHOOK_DEBOUNCE_MS, 5_000),
    webhookRateLimitMax: int(
      source.GOOGLE_CALENDAR_WEBHOOK_RATE_LIMIT_MAX,
      120,
    ),
    webhookRateLimitWindowMs: int(
      source.GOOGLE_CALENDAR_WEBHOOK_RATE_LIMIT_WINDOW_MS,
      60_000,
    ),
  };
}

export function isGoogleCalendarConfigured(
  config: GoogleCalendarSyncConfig,
): boolean {
  return Boolean(config.clientId && config.clientSecret && config.redirectUri);
}
