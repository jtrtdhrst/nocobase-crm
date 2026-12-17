import { describe, expect, it } from 'vitest';

import {
  isValidPolishNip as clientValid,
  normalizeNip as clientNormalize,
} from '../../client/lib/nip.js';
import {
  isValidPolishNip as serverValid,
  normalizeNip as serverNormalize,
} from '../../server/providers/vat-registry.js';

// Formatting variants, valid checksums, malformed values and the empty field.
const VALUES = [
  '',
  ' ',
  '123',
  '123456789',
  '1234567890',
  '12345678901',
  'abc',
  '1000000006',
  '100-000-00-06',
  '100\u2011000\u201300\u201306',
  ' 100 000 00 06 ',
  '0100000005',
  '0100000011',
] as const;

describe('client and server NIP rules agree', () => {
  it.each(VALUES)('normalizes %j the same way', (value) => {
    expect(clientNormalize(value)).toBe(serverNormalize(value));
  });

  it.each(VALUES)('validates %j the same way', (value) => {
    expect(clientValid(value)).toBe(serverValid(value));
  });

  it('accepts a formatted valid NIP and rejects the empty value', () => {
    expect(clientValid('100-000-00-06')).toBe(true);
    expect(clientValid('')).toBe(false);
  });
});
