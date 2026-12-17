/**
 * Polish NIP helpers for the browser. The server is the authority
 * (`server/providers/vat-registry.ts`); this mirror lets a form validate
 * before it sends anything. A parity test keeps both implementations equal.
 */
const NIP_WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7] as const;

/** Removes spaces and every dash punctuation character from a formatted NIP. */
export function normalizeNip(value: string): string {
  return value.replace(/[\s\p{Pd}]/gu, '');
}

/** True for exactly ten digits with a valid Polish NIP checksum. */
export function isValidPolishNip(value: string): boolean {
  const nip = normalizeNip(value);
  if (!/^\d{10}$/u.test(nip)) return false;
  const checksum =
    NIP_WEIGHTS.reduce(
      (sum, weight, index) => sum + weight * Number(nip[index]),
      0,
    ) % 11;
  return checksum !== 10 && checksum === Number(nip[9]);
}

/** The stored form of an optional NIP: ten digits, or null for an empty field. */
export function nipValue(value: string): string | null {
  const nip = normalizeNip(value);
  return nip || null;
}
