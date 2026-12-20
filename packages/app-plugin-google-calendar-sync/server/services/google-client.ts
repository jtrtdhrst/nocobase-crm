/**
 * Minimal Google Calendar v3 client. Every method takes the access token it
 * should use; token custody and refresh live in GoogleTokenService so this
 * module never sees a stored credential.
 */
export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
  id_token?: string;
}

export interface GoogleCalendarListEntry {
  id: string;
  summary?: string;
  timeZone?: string;
  accessRole: string;
  primary?: boolean;
  deleted?: boolean;
}

export interface GoogleEventDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface GoogleEventAttendee {
  email?: string;
  displayName?: string;
  responseStatus?: string;
  self?: boolean;
}

export interface GoogleEvent {
  id?: string;
  etag?: string;
  status?: string;
  updated?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleEventDateTime;
  end?: GoogleEventDateTime;
  recurrence?: string[];
  recurringEventId?: string;
  attendees?: GoogleEventAttendee[];
  visibility?: string;
  transparency?: string;
  extendedProperties?: {
    private?: Record<string, string>;
    shared?: Record<string, string>;
  };
}

export interface GoogleEventsListResponse {
  items?: GoogleEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
  summary?: string;
  timeZone?: string;
}

export interface GoogleEventsListParams {
  syncToken?: string;
  pageToken?: string;
  showDeleted?: boolean;
  singleEvents?: boolean;
  timeMin?: string;
  timeMax?: string;
  privateExtendedProperty?: string;
  maxResults?: number;
}

export interface GoogleWatchResponse {
  id: string;
  resourceId: string;
  resourceUri?: string;
  expiration?: string;
}

export interface GoogleCalendarClientConfig {
  apiBaseUrl?: string;
  tokenUrl?: string;
  revokeUrl?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
}

export class GoogleApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleApiError';
  }
}

interface GoogleErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string }>;
  };
}

const DEFAULT_API_BASE = 'https://www.googleapis.com/calendar/v3';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

/** The provider surface the sync engine depends on; tests supply a double. */
export interface GoogleCalendarClient {
  buildAuthorizationUrl(input: {
    state: string;
    scopes: readonly string[];
    redirectUri: string;
    loginHint?: string;
    prompt?: string;
  }): string;
  exchangeAuthorizationCode(
    code: string,
    redirectUri: string,
  ): Promise<GoogleTokenResponse>;
  refreshAccessToken(refreshToken: string): Promise<GoogleTokenResponse>;
  revokeToken(token: string): Promise<void>;
  listCalendars(accessToken: string): Promise<GoogleCalendarListEntry[]>;
  listEvents(
    accessToken: string,
    calendarId: string,
    params?: GoogleEventsListParams,
  ): Promise<GoogleEventsListResponse>;
  insertEvent(
    accessToken: string,
    calendarId: string,
    event: GoogleEvent,
  ): Promise<GoogleEvent>;
  patchEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    event: GoogleEvent,
    etag?: string,
  ): Promise<GoogleEvent>;
  deleteEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    etag?: string,
  ): Promise<void>;
  watchEvents(
    accessToken: string,
    calendarId: string,
    body: {
      id: string;
      type: string;
      address: string;
      token: string;
      params?: Record<string, string>;
    },
  ): Promise<GoogleWatchResponse>;
  stopChannel(
    accessToken: string,
    channel: { id: string; resourceId: string },
  ): Promise<void>;
}

export class HttpGoogleCalendarClient implements GoogleCalendarClient {
  private readonly fetchImpl: typeof fetch;

  constructor(
    readonly config: GoogleCalendarClientConfig = {},
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  get apiBaseUrl(): string {
    return (this.config.apiBaseUrl ?? DEFAULT_API_BASE).replace(/\/+$/, '');
  }

  get tokenUrl(): string {
    return this.config.tokenUrl ?? DEFAULT_TOKEN_URL;
  }

  get revokeUrl(): string {
    return this.config.revokeUrl ?? DEFAULT_REVOKE_URL;
  }

  get redirectUri(): string {
    return this.config.redirectUri ?? '';
  }

  get clientId(): string {
    return this.config.clientId ?? '';
  }

  get clientSecret(): string {
    return this.config.clientSecret ?? '';
  }

  /** Builds Google's consent URL; `state` and `loginHint` are passed through. */
  buildAuthorizationUrl(input: {
    state: string;
    scopes: readonly string[];
    redirectUri: string;
    loginHint?: string;
    prompt?: string;
  }): string {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', this.clientId);
    url.searchParams.set('redirect_uri', input.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', input.scopes.join(' '));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', input.state);
    if (input.loginHint) url.searchParams.set('login_hint', input.loginHint);
    if (input.prompt) url.searchParams.set('prompt', input.prompt);
    return url.toString();
  }

  async exchangeAuthorizationCode(
    code: string,
    redirectUri: string,
  ): Promise<GoogleTokenResponse> {
    return this.tokenRequest({
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
  }

  async refreshAccessToken(refreshToken: string): Promise<GoogleTokenResponse> {
    return this.tokenRequest({
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
  }

  async revokeToken(token: string): Promise<void> {
    const response = await this.fetchImpl(this.revokeUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    });
    // A token Google already forgot is as good as revoked.
    if (!response.ok && response.status !== 400) {
      throw await this.toError(response);
    }
  }

  async listCalendars(accessToken: string): Promise<GoogleCalendarListEntry[]> {
    const entries: GoogleCalendarListEntry[] = [];
    let pageToken: string | undefined;
    do {
      const url = new URL(`${this.apiBaseUrl}/users/me/calendarList`);
      url.searchParams.set('maxResults', '250');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const body = await this.request<{
        items?: GoogleCalendarListEntry[];
        nextPageToken?: string;
      }>(accessToken, url, { method: 'GET' });
      entries.push(...(body.items ?? []));
      pageToken = body.nextPageToken;
    } while (pageToken);
    return entries;
  }

  async listEvents(
    accessToken: string,
    calendarId: string,
    params: GoogleEventsListParams = {},
  ): Promise<GoogleEventsListResponse> {
    const url = new URL(
      `${this.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events`,
    );
    if (params.syncToken) url.searchParams.set('syncToken', params.syncToken);
    if (params.pageToken) url.searchParams.set('pageToken', params.pageToken);
    if (params.showDeleted !== undefined) {
      url.searchParams.set('showDeleted', String(params.showDeleted));
    }
    if (params.singleEvents !== undefined) {
      url.searchParams.set('singleEvents', String(params.singleEvents));
    }
    if (params.timeMin) url.searchParams.set('timeMin', params.timeMin);
    if (params.timeMax) url.searchParams.set('timeMax', params.timeMax);
    if (params.privateExtendedProperty) {
      url.searchParams.set(
        'privateExtendedProperty',
        params.privateExtendedProperty,
      );
    }
    if (params.maxResults) {
      url.searchParams.set('maxResults', String(params.maxResults));
    }
    return this.request<GoogleEventsListResponse>(accessToken, url, {
      method: 'GET',
    });
  }

  async insertEvent(
    accessToken: string,
    calendarId: string,
    event: GoogleEvent,
  ): Promise<GoogleEvent> {
    return this.request<GoogleEvent>(
      accessToken,
      new URL(
        `${this.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events`,
      ),
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(event),
      },
    );
  }

  async patchEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    event: GoogleEvent,
    etag?: string,
  ): Promise<GoogleEvent> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };
    if (etag) headers['if-match'] = etag;
    return this.request<GoogleEvent>(
      accessToken,
      new URL(
        `${this.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      ),
      { method: 'PATCH', headers, body: JSON.stringify(event) },
    );
  }

  async deleteEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    etag?: string,
  ): Promise<void> {
    const headers: Record<string, string> = {};
    if (etag) headers['if-match'] = etag;
    const response = await this.fetchImpl(
      `${this.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      {
        method: 'DELETE',
        headers: { ...headers, authorization: `Bearer ${accessToken}` },
      },
    );
    if (response.status === 404 || response.status === 410) return;
    if (!response.ok) throw await this.toError(response);
  }

  async watchEvents(
    accessToken: string,
    calendarId: string,
    body: {
      id: string;
      type: string;
      address: string;
      token: string;
      params?: Record<string, string>;
    },
  ): Promise<GoogleWatchResponse> {
    return this.request<GoogleWatchResponse>(
      accessToken,
      new URL(
        `${this.apiBaseUrl}/calendars/${encodeURIComponent(calendarId)}/events/watch`,
      ),
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
  }

  async stopChannel(
    accessToken: string,
    channel: { id: string; resourceId: string },
  ): Promise<void> {
    const response = await this.fetchImpl(`${this.apiBaseUrl}/channels/stop`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ id: channel.id, resourceId: channel.resourceId }),
    });
    if (response.ok || response.status === 404) return;
    throw await this.toError(response);
  }

  private async tokenRequest(
    params: Record<string, string>,
  ): Promise<GoogleTokenResponse> {
    const response = await this.fetchImpl(this.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        ...params,
      }).toString(),
    });
    if (!response.ok) throw await this.toError(response);
    return (await response.json()) as GoogleTokenResponse;
  }

  private async request<T>(
    accessToken: string,
    url: URL,
    init: RequestInit,
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${accessToken}`);
    const response = await this.fetchImpl(url.toString(), {
      ...init,
      headers,
    });
    if (!response.ok) throw await this.toError(response);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  private async toError(response: Response): Promise<GoogleApiError> {
    let body: GoogleErrorBody = {};
    try {
      body = (await response.json()) as GoogleErrorBody;
    } catch {
      // A non-JSON provider error keeps the HTTP status as its reason.
    }
    const reason =
      body.error?.errors?.[0]?.reason ??
      (response.status === 410 ? 'gone' : `http_${response.status}`);
    return new GoogleApiError(
      response.status,
      reason,
      body.error?.message ??
        `Google Calendar request failed (${response.status}).`,
    );
  }
}
