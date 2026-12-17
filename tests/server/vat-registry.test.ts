import { describe, expect, it, vi } from 'vitest';

import {
  createVatRegistryService,
  isValidPolishNip,
  normalizeNip,
  warsawDate,
  VatRegistryError,
} from '../../server/providers/vat-registry.js';

const FIXED_NOW = new Date('2026-12-16T12:00:00Z');
const FIXED_DATE = '2026-12-16';
const VALID_NIP = '1000000006';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function textResponse(text: string, status = 200): Response {
  return new Response(text, { status });
}

function createRegistry(
  fetchImpl: (
    input: string | URL | Request,
    init?: RequestInit,
  ) => Promise<Response>,
  options: { now?: () => Date; minimumIntervalMs?: number } = {},
) {
  return createVatRegistryService({
    fetch: fetchImpl as typeof fetch,
    now: options.now ?? (() => FIXED_NOW),
    minimumIntervalMs: options.minimumIntervalMs ?? 0,
  });
}

describe('nip normalization and validation', () => {
  it('strips spaces and hyphens', () => {
    expect(normalizeNip(' 1 2 3 - 4 ')).toBe('1234');
  });

  it('strips every dash punctuation character, not only the hyphen', () => {
    expect(normalizeNip('100\u2011000\u201300\u201306')).toBe(VALID_NIP);
    expect(normalizeNip('100\u2014000\u201400\u201406')).toBe(VALID_NIP);
    expect(normalizeNip('100\u2010000\u201000\u201006')).toBe(VALID_NIP);
    expect(normalizeNip(' 100 000 00 06 ')).toBe(VALID_NIP);
  });

  it('accepts a NIP with a valid checksum', () => {
    expect(isValidPolishNip(VALID_NIP)).toBe(true);
  });

  it('accepts a formatted NIP once its separators are normalized', () => {
    expect(isValidPolishNip('100-000-00-06')).toBe(true);
    expect(isValidPolishNip('100\u2011000\u201300\u201306')).toBe(true);
  });

  it('rejects malformed NIPs and wrong checksums', () => {
    expect(isValidPolishNip('123456789')).toBe(false);
    expect(isValidPolishNip('12345678901')).toBe(false);
    expect(isValidPolishNip('1234567890')).toBe(false);
    expect(isValidPolishNip('abc')).toBe(false);
    expect(isValidPolishNip('')).toBe(false);
  });
});

describe('warsawDate', () => {
  it('formats the Europe/Warsaw date', () => {
    expect(warsawDate(new Date('2026-12-16T22:30:00Z'))).toBe('2026-12-16');
    expect(warsawDate(new Date('2026-12-16T23:30:00Z'))).toBe('2026-12-17');
  });
});

describe('vat registry service', () => {
  it('rejects an invalid NIP without calling the registry', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ result: { subject: null } }),
    );
    const service = createRegistry(fetchMock);
    await expect(service.lookup('abc')).rejects.toMatchObject({
      code: 'INVALID_NIP',
    });
    await expect(service.lookup('1234567890')).rejects.toBeInstanceOf(
      VatRegistryError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns notFound without a subject', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ result: { subject: null } }),
    );
    const service = createRegistry(fetchMock);
    const result = await service.lookup(
      ` ${VALID_NIP.slice(0, 4)}-${VALID_NIP.slice(4, 8)}-${VALID_NIP.slice(8)} `,
    );
    expect(result.kind).toBe('notFound');
    expect(result.nip).toBe(VALID_NIP);
    expect(result.date).toBe(FIXED_DATE);
    expect(result.requestId).toBeNull();
    expect(result.subject).toBeUndefined();
  });

  it('returns the mapped subject for a found NIP', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: {
          requestId: 'req-1',
          subject: {
            nip: VALID_NIP,
            name: 'Example SA',
            regon: '1234567890',
            krs: '5260001245',
            statusVat: 'VAT REG',
            workingAddress: 'ul. Testowa 1',
            residenceAddress: 'ul. Testowa 2',
          },
        },
      }),
    );
    const service = createRegistry(fetchMock);
    const result = await service.lookup(VALID_NIP);
    expect(result.kind).toBe('found');
    expect(result.requestId).toBe('req-1');
    expect(result.subject).toMatchObject({
      name: 'Example SA',
      regon: '1234567890',
      krs: '5260001245',
      statusVat: 'VAT REG',
      workingAddress: 'ul. Testowa 1',
      residenceAddress: 'ul. Testowa 2',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(
      (fetchMock.mock.calls[0]?.[0] as RequestInfo | undefined)?.toString() ??
        '',
    );
    // Only the documented fixed HTTPS endpoint is used.
    expect(url.startsWith('https://wykazpodatnikowvat.mf.gov.pl/')).toBe(true);
    expect(url).toContain(`/nip/${VALID_NIP}?date=${FIXED_DATE}`);
  });

  it('uses a configured endpoint instead of the Ministry address', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ result: { subject: null } }),
    );
    const service = createVatRegistryService({
      fetch: fetchMock as typeof fetch,
      now: () => FIXED_NOW,
      minimumIntervalMs: 0,
      endpoint: 'http://127.0.0.1:4010/registry',
    });
    await service.lookup(VALID_NIP);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      `http://127.0.0.1:4010/registry/${VALID_NIP}?date=${FIXED_DATE}`,
    );
  });

  it('rejects HTTP 400 as non-retryable', async () => {
    const fetchMock = vi.fn(async () => textResponse('bad request', 400));
    const service = createRegistry(fetchMock);
    await expect(service.lookup(VALID_NIP)).rejects.toMatchObject({
      code: 'VAT_REGISTRY_HTTP_400',
      retryable: false,
    });
  });

  it('rejects HTTP 429 and 500 as retryable', async () => {
    for (const status of [429, 500, 503]) {
      const fetchMock = vi.fn(async () => textResponse('server error', status));
      const service = createRegistry(fetchMock);
      await expect(service.lookup(VALID_NIP)).rejects.toMatchObject({
        code: `VAT_REGISTRY_HTTP_${status}`,
        retryable: true,
      });
    }
  });

  it('rejects HTTP 408 as retryable', async () => {
    const fetchMock = vi.fn(async () => textResponse('timeout', 408));
    const service = createRegistry(fetchMock);
    await expect(service.lookup(VALID_NIP)).rejects.toMatchObject({
      code: 'VAT_REGISTRY_HTTP_408',
      retryable: true,
    });
  });

  it('rejects an unreachable registry as retryable', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const service = createRegistry(fetchMock);
    await expect(service.lookup(VALID_NIP)).rejects.toMatchObject({
      code: 'VAT_REGISTRY_UNAVAILABLE',
      retryable: true,
    });
  });

  it('rejects an unreadable response as retryable', async () => {
    const fetchMock = vi.fn(async () => textResponse('not json', 200));
    const service = createRegistry(fetchMock);
    await expect(service.lookup(VALID_NIP)).rejects.toMatchObject({
      code: 'VAT_REGISTRY_INVALID_RESPONSE',
      retryable: true,
    });
  });

  it('rejects an incomplete response schema', async () => {
    for (const body of [{}, { result: {} }, { result: { subject: {} } }]) {
      const fetchMock = vi.fn(async () => jsonResponse(body));
      const service = createRegistry(fetchMock);
      await expect(service.lookup(VALID_NIP)).rejects.toMatchObject({
        code: 'VAT_REGISTRY_INVALID_RESPONSE',
      });
    }
  });

  it('rejects a subject that does not match the requested NIP', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: { subject: { nip: '9999999999', name: 'Other' } },
      }),
    );
    const service = createRegistry(fetchMock);
    await expect(service.lookup(VALID_NIP)).rejects.toMatchObject({
      code: 'VAT_REGISTRY_NIP_MISMATCH',
      retryable: false,
    });
  });

  it('times out when the registry request never completes', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('The operation was aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const service = createRegistry(fetchMock);
    const pending = service.lookup(VALID_NIP, controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort();
    await expect(pending).rejects.toMatchObject({
      code: 'VAT_REGISTRY_TIMEOUT',
      retryable: true,
    });
  });

  it('deduplicates concurrent lookups of the same NIP and date', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: { subject: { nip: VALID_NIP, name: 'Example SA' } },
      }),
    );
    const service = createRegistry(fetchMock);
    const [first, second] = await Promise.all([
      service.lookup(VALID_NIP),
      service.lookup(VALID_NIP),
    ]);
    expect(first.kind).toBe('found');
    expect(second.kind).toBe('found');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caches the result for the same NIP and date', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: { subject: { nip: VALID_NIP, name: 'Example SA' } },
      }),
    );
    const service = createRegistry(fetchMock);
    await service.lookup(VALID_NIP);
    await service.lookup(VALID_NIP);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
