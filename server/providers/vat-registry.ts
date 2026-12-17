import { z } from 'zod';
import {
  createServiceToken,
  type ServiceToken,
} from '@nocobase/service-provider';

export interface VatRegistrySubject {
  readonly nip?: string;
  readonly name: string;
  readonly regon?: string;
  readonly krs?: string;
  readonly statusVat?: string;
  readonly workingAddress?: string;
  readonly residenceAddress?: string;
}

export interface VatRegistryLookup {
  readonly kind: 'found' | 'notFound';
  readonly nip: string;
  readonly date: string;
  readonly completedAt: string;
  readonly requestId: string | null;
  readonly subject?: VatRegistrySubject;
}

export interface VatRegistryService {
  lookup(nip: string, signal?: AbortSignal): Promise<VatRegistryLookup>;
}

export const vatRegistryToken: ServiceToken<VatRegistryService> =
  createServiceToken<VatRegistryService>('app/vat-registry');

export class VatRegistryError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly date: string,
    readonly completedAt: string,
    readonly requestId: string | null = null,
  ) {
    super(message);
    this.name = 'VatRegistryError';
  }
}

const subjectSchema = z
  .object({
    nip: z.string().optional(),
    name: z.string().trim().min(1),
    regon: z.string().optional(),
    krs: z.string().optional(),
    statusVat: z.string().optional(),
    workingAddress: z.string().optional(),
    residenceAddress: z.string().optional(),
  })
  .passthrough();
const responseSchema = z
  .object({
    result: z
      .object({
        subject: subjectSchema.nullable(),
        requestId: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough();

export function normalizeNip(value: string): string {
  // Spaces and every dash punctuation character (hyphen, en dash, em dash,
  // non-breaking hyphen) are formatting; only the digits identify a NIP.
  return value.replace(/[\s\p{Pd}]/gu, '');
}

export function isValidPolishNip(value: string): boolean {
  const nip = normalizeNip(value);
  if (!/^\d{10}$/.test(nip)) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const checksum =
    weights.reduce((sum, weight, index) => {
      return sum + weight * Number(nip[index]);
    }, 0) % 11;
  return checksum !== 10 && checksum === Number(nip[9]);
}

export function warsawDate(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: 'year' | 'month' | 'day') =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export interface VatRegistryServiceOptions {
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
  readonly minimumIntervalMs?: number;
  readonly cacheTtlMs?: number;
  readonly cacheSize?: number;
  /**
   * Overrides the Ministry endpoint. Production keeps the official fixed
   * HTTPS address; an isolated end-to-end test may point at its own stub.
   */
  readonly endpoint?: string;
}

export const VAT_REGISTRY_ENDPOINT =
  'https://wykazpodatnikowvat.mf.gov.pl/api/search/nip';

/**
 * Uses the official fixed HTTPS endpoint unless an explicit endpoint is
 * configured for an isolated test. `address` is intentionally CRM-owned: the
 * registry's working and residence addresses are retained in their own fields
 * and neither is copied over the existing generic address.
 */
export function createVatRegistryService(
  options: VatRegistryServiceOptions = {},
): VatRegistryService {
  const request = options.fetch ?? globalThis.fetch;
  const endpoint = (options.endpoint ?? VAT_REGISTRY_ENDPOINT).replace(
    /\/$/u,
    '',
  );
  const now = options.now ?? (() => new Date());
  const minimumIntervalMs = options.minimumIntervalMs ?? 2_200;
  const cacheTtlMs = options.cacheTtlMs ?? 5 * 60_000;
  const cacheSize = options.cacheSize ?? 100;
  const cache = new Map<string, { at: number; value: VatRegistryLookup }>();
  const inFlight = new Map<string, Promise<VatRegistryLookup>>();
  let nextRequest = Promise.resolve();
  let lastStartedAt = 0;

  async function waitForRateLimit(signal?: AbortSignal): Promise<void> {
    let release!: () => void;
    const previous = nextRequest;
    nextRequest = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      const delay = Math.max(0, lastStartedAt + minimumIntervalMs - Date.now());
      if (!delay) {
        signal?.throwIfAborted();
        lastStartedAt = Date.now();
        return;
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(finish, delay);
        const aborted = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', aborted);
          reject(
            signal?.reason instanceof Error
              ? signal.reason
              : new Error('Request aborted.'),
          );
        };
        function finish(): void {
          signal?.removeEventListener('abort', aborted);
          resolve();
        }
        signal?.addEventListener('abort', aborted, { once: true });
        if (signal?.aborted) aborted();
      });
      signal?.throwIfAborted();
      lastStartedAt = Date.now();
    } finally {
      release();
    }
  }

  return {
    async lookup(rawNip, signal) {
      const nip = normalizeNip(rawNip);
      const date = warsawDate(now());
      if (!isValidPolishNip(nip)) {
        throw new VatRegistryError(
          'INVALID_NIP',
          'The Polish NIP is invalid.',
          false,
          date,
          now().toISOString(),
        );
      }

      const cacheKey = `${nip}:${date}`;
      const cached = cache.get(cacheKey);
      if (cached && Date.now() - cached.at < cacheTtlMs) return cached.value;
      if (cached) cache.delete(cacheKey);
      const existing = inFlight.get(cacheKey);
      if (existing) return existing;

      const task = (async (): Promise<VatRegistryLookup> => {
        const completedAt = () => now().toISOString();
        try {
          await waitForRateLimit(signal);
          const response = await request(
            `${endpoint}/${encodeURIComponent(nip)}?date=${date}`,
            {
              method: 'GET',
              headers: { accept: 'application/json' },
              signal: AbortSignal.any([
                ...(signal ? [signal] : []),
                AbortSignal.timeout(10_000),
              ]),
            },
          );
          if (!response.ok) {
            const retryable =
              response.status === 408 ||
              response.status === 429 ||
              response.status >= 500;
            throw new VatRegistryError(
              `VAT_REGISTRY_HTTP_${response.status}`,
              `The VAT registry returned HTTP ${response.status}.`,
              retryable,
              date,
              completedAt(),
            );
          }

          let raw: unknown;
          try {
            raw = await response.json();
          } catch {
            throw new VatRegistryError(
              'VAT_REGISTRY_INVALID_RESPONSE',
              'The VAT registry returned an unreadable response.',
              true,
              date,
              completedAt(),
            );
          }
          const parsed = responseSchema.safeParse(raw);
          if (!parsed.success || !parsed.data.result) {
            throw new VatRegistryError(
              'VAT_REGISTRY_INVALID_RESPONSE',
              'The VAT registry returned an incomplete response.',
              true,
              date,
              completedAt(),
            );
          }

          const { subject, requestId } = parsed.data.result;
          if (!subject) {
            return {
              kind: 'notFound',
              nip,
              date,
              completedAt: completedAt(),
              requestId: requestId ?? null,
            };
          }
          if (subject.nip && normalizeNip(subject.nip) !== nip) {
            throw new VatRegistryError(
              'VAT_REGISTRY_NIP_MISMATCH',
              'The VAT registry response did not match the requested NIP.',
              false,
              date,
              completedAt(),
              requestId ?? null,
            );
          }
          return {
            kind: 'found',
            nip,
            date,
            completedAt: completedAt(),
            requestId: requestId ?? null,
            subject,
          };
        } catch (error) {
          if (error instanceof VatRegistryError) throw error;
          const timedOut =
            error instanceof Error &&
            (error.name === 'TimeoutError' || error.name === 'AbortError');
          throw new VatRegistryError(
            timedOut ? 'VAT_REGISTRY_TIMEOUT' : 'VAT_REGISTRY_UNAVAILABLE',
            timedOut
              ? 'The VAT registry request timed out.'
              : 'The VAT registry could not be reached.',
            true,
            date,
            completedAt(),
          );
        }
      })();
      inFlight.set(cacheKey, task);

      try {
        const result = await task;
        cache.set(cacheKey, { at: Date.now(), value: result });
        while (cache.size > cacheSize) {
          const oldest = cache.keys().next().value;
          if (oldest === undefined) break;
          cache.delete(oldest);
        }
        return result;
      } finally {
        inFlight.delete(cacheKey);
      }
    },
  };
}
