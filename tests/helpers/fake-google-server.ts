import { createServer, type Server } from 'node:http';

/** One scripted Calendar API list response, or an error status. */
export type ScriptedResponse =
  | {
      items?: Array<Record<string, unknown>>;
      nextPageToken?: string;
      nextSyncToken?: string;
    }
  | { status: number; reason?: string };

export interface FakeGoogleServer {
  readonly baseUrl: string;
  readonly watchRequests: Array<{
    calendarId: string;
    body: { id: string; address: string; token: string; type: string };
  }>;
  readonly inserted: Array<Record<string, unknown>>;
  readonly patched: Array<{ eventId: string; etag?: string }>;
  readonly deleted: string[];
  readonly stopped: string[];
  tokenRequests: number;
  setCalendarItems(items: ReadonlyArray<Record<string, unknown>>): void;
  script(...responses: ScriptedResponse[]): void;
  close(): Promise<void>;
}

/**
 * A deterministic Google OAuth and Calendar endpoint for the app integration
 * test. It implements just the protocol the plugin speaks; no real credential
 * is involved.
 */
export async function startFakeGoogleServer(): Promise<FakeGoogleServer> {
  const scripted: ScriptedResponse[] = [];
  const watchRequests: FakeGoogleServer['watchRequests'] = [];
  const inserted: FakeGoogleServer['inserted'] = [];
  const patched: FakeGoogleServer['patched'] = [];
  const deleted: string[] = [];
  const stopped: string[] = [];
  let calendarItems: ReadonlyArray<Record<string, unknown>> = [];
  let tokenRequests = 0;

  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    const json = (value: unknown, status = 200): void => {
      response.statusCode = status;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(value));
    };
    if (url.pathname === '/token') {
      tokenRequests += 1;
      return json({
        access_token: 'access-token',
        expires_in: 3600,
        token_type: 'Bearer',
        refresh_token: 'refresh-token',
        scope:
          'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly',
      });
    }
    if (url.pathname === '/revoke') return json({});
    if (url.pathname.endsWith('/users/me/calendarList')) {
      return json({ items: calendarItems });
    }
    if (url.pathname.endsWith('/events/watch')) {
      const body = JSON.parse(
        text,
      ) as FakeGoogleServer['watchRequests'][number]['body'];
      const calendarId = /\/calendars\/([^/]+)\/events\/watch$/u.exec(
        url.pathname,
      )?.[1];
      watchRequests.push({
        calendarId: decodeURIComponent(calendarId ?? ''),
        body,
      });
      return json({
        id: body.id,
        resourceId: 'resource-1',
        expiration: String(Date.now() + 7 * 86_400_000),
      });
    }
    if (url.pathname.endsWith('/channels/stop')) {
      const body = JSON.parse(text) as { id: string };
      stopped.push(body.id);
      response.statusCode = 204;
      return response.end();
    }
    if (url.pathname.includes('/events')) {
      const eventMatch = /\/events\/([^/]+)$/u.exec(url.pathname);
      if (request.method === 'GET' && !eventMatch) {
        const next = scripted.shift() ?? {};
        if ('status' in next) {
          return json(
            {
              error: {
                code: next.status,
                message: 'scripted failure',
                errors: [{ reason: next.reason ?? 'backendError' }],
              },
            },
            next.status,
          );
        }
        return json(next);
      }
      if (request.method === 'POST' && !eventMatch) {
        const body = JSON.parse(text) as Record<string, unknown>;
        const created = {
          ...body,
          id: `google-${inserted.length + 1}`,
          etag: `etag-${inserted.length + 1}`,
          status: 'confirmed',
          updated: new Date().toISOString(),
        };
        inserted.push(created);
        return json(created);
      }
      if (request.method === 'PATCH' && eventMatch) {
        const eventId = decodeURIComponent(eventMatch[1]!);
        patched.push({
          eventId,
          etag: request.headers['if-match'] as string | undefined,
        });
        const body = JSON.parse(text) as Record<string, unknown>;
        return json({
          ...body,
          id: eventId,
          etag: `etag-patch-${patched.length}`,
          status: 'confirmed',
          updated: new Date().toISOString(),
        });
      }
      if (request.method === 'DELETE' && eventMatch) {
        deleted.push(decodeURIComponent(eventMatch[1]!));
        response.statusCode = 204;
        return response.end();
      }
    }
    json(
      {
        error: {
          code: 404,
          message: `No fake route ${request.method} ${url.pathname}`,
        },
      },
      404,
    );
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The fake Google server did not bind a port.');
  }
  calendarItems = [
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
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    get tokenRequests() {
      return tokenRequests;
    },
    set tokenRequests(value: number) {
      tokenRequests = value;
    },
    setCalendarItems: (items) => {
      calendarItems = items;
    },
    watchRequests,
    inserted,
    patched,
    deleted,
    stopped,
    script: (...responses) => {
      scripted.push(...responses);
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
