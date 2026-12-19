import {
  GoogleApiError,
  type GoogleCalendarClient,
  type GoogleCalendarListEntry,
  type GoogleEvent,
  type GoogleEventsListParams,
  type GoogleEventsListResponse,
  type GoogleTokenResponse,
  type GoogleWatchResponse,
} from '../../server/services/google-client.js';

/**
 * Deterministic Google double. Listing is scripted page by page so a test
 * decides exactly when a page fails, when a sync token expires and what an
 * incremental page contains.
 */
export class FakeGoogleClient implements GoogleCalendarClient {
  public calendars: GoogleCalendarListEntry[] = [
    {
      id: 'primary@example.test',
      summary: 'Primary',
      timeZone: 'Europe/Warsaw',
      accessRole: 'owner',
      primary: true,
    },
    {
      id: 'holidays@example.test',
      summary: 'Holidays',
      timeZone: 'Europe/Warsaw',
      accessRole: 'reader',
    },
  ];

  public listResponses: Array<GoogleEventsListResponse | GoogleApiError> = [];
  public listCalls: GoogleEventsListParams[] = [];
  public tokenResponse: GoogleTokenResponse = {
    access_token: 'access-token',
    expires_in: 3600,
    token_type: 'Bearer',
    refresh_token: 'refresh-token',
    scope:
      'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  };
  public watchResponse: GoogleWatchResponse = {
    id: 'channel-1',
    resourceId: 'resource-1',
    expiration: String(Date.now() + 7 * 86_400_000),
  };
  public stopped: Array<{ id: string; resourceId: string }> = [];
  public watchCalls: Array<{
    calendarId: string;
    body: {
      id: string;
      type: string;
      address: string;
      token: string;
      params?: Record<string, string>;
    };
  }> = [];
  public inserted: GoogleEvent[] = [];
  public patched: Array<{
    eventId: string;
    event: GoogleEvent;
    etag?: string;
  }> = [];
  public deleted: string[] = [];
  public revoked: string[] = [];
  public conflictOnPatch = false;
  /** Answer a PATCH with only the changed fields, as a defensive provider case. */
  public partialPatchResponse = false;
  public failWatch: GoogleApiError | null = null;

  public buildAuthorizationUrl(input: {
    state: string;
    scopes: readonly string[];
    redirectUri: string;
    prompt?: string;
  }): string {
    const url = new URL('https://accounts.google.test/o/oauth2/auth');
    url.searchParams.set('state', input.state);
    url.searchParams.set('redirect_uri', input.redirectUri);
    url.searchParams.set('scope', input.scopes.join(' '));
    if (input.prompt) url.searchParams.set('prompt', input.prompt);
    return url.toString();
  }

  public async exchangeAuthorizationCode(): Promise<GoogleTokenResponse> {
    return this.tokenResponse;
  }

  public async refreshAccessToken(): Promise<GoogleTokenResponse> {
    return { ...this.tokenResponse, refresh_token: undefined };
  }

  public async revokeToken(token: string): Promise<void> {
    this.revoked.push(token);
  }

  public async listCalendars(): Promise<GoogleCalendarListEntry[]> {
    return this.calendars;
  }

  public async listEvents(
    _accessToken: string,
    _calendarId: string,
    params: GoogleEventsListParams = {},
  ): Promise<GoogleEventsListResponse> {
    this.listCalls.push(params);
    const next = this.listResponses.shift();
    if (next instanceof GoogleApiError) throw next;
    return next ?? {};
  }

  public async insertEvent(
    _accessToken: string,
    _calendarId: string,
    event: GoogleEvent,
  ): Promise<GoogleEvent> {
    const created: GoogleEvent = {
      ...event,
      id: `google-event-${this.inserted.length + 1}`,
      etag: `etag-${this.inserted.length + 1}`,
      status: 'confirmed',
      updated: new Date().toISOString(),
    };
    this.inserted.push(created);
    return created;
  }

  public async patchEvent(
    _accessToken: string,
    _calendarId: string,
    eventId: string,
    event: GoogleEvent,
    etag?: string,
  ): Promise<GoogleEvent> {
    if (this.conflictOnPatch) {
      throw new GoogleApiError(412, 'conditionNotMet', 'Precondition failed.');
    }
    this.patched.push({ eventId, event, etag });
    if (this.partialPatchResponse) {
      return {
        ...(event.summary !== undefined ? { summary: event.summary } : {}),
        etag: `etag-partial-${this.patched.length}`,
      };
    }
    const stored = this.inserted.find((item) => item.id === eventId);
    const updated: GoogleEvent = {
      ...stored,
      ...event,
      id: eventId,
      etag: `etag-${this.patched.length + 10}`,
      status: 'confirmed',
      updated: new Date().toISOString(),
    };
    if (stored) Object.assign(stored, updated);
    else this.inserted.push(updated);
    return updated;
  }

  public async deleteEvent(
    _accessToken: string,
    _calendarId: string,
    eventId: string,
  ): Promise<void> {
    this.deleted.push(eventId);
  }

  public async watchEvents(
    _accessToken: string,
    calendarId: string,
    body: {
      id: string;
      type: string;
      address: string;
      token: string;
      params?: Record<string, string>;
    },
  ): Promise<GoogleWatchResponse> {
    if (this.failWatch) throw this.failWatch;
    this.watchCalls.push({ calendarId, body });
    return this.watchResponse;
  }

  public async stopChannel(
    _accessToken: string,
    channel: { id: string; resourceId: string },
  ): Promise<void> {
    this.stopped.push(channel);
  }
}
