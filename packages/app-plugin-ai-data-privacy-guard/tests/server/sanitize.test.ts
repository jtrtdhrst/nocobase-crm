import { describe, expect, it } from 'vitest';

import {
  sanitizeAiRecords,
  type FieldPolicyRule,
} from '../../server/services/sanitize.js';

const CANARY_PESEL = '92051412345';
const CANARY_EMAIL = 'jan.kowalski@canary.invalid';
const CANARY_PHONE = '+48 600 100 200';
const CANARY_NIP = '856-734-62-15';
const CANARY_TOKEN = 'sk-canarytoken123456';

function rules(
  entries: Record<string, FieldPolicyRule>,
): Map<string, FieldPolicyRule> {
  return new Map(Object.entries(entries));
}

describe('AI privacy sanitization', () => {
  it('keeps allowed fields and redacts classified confidential fields', () => {
    const result = sanitizeAiRecords(
      [
        {
          id: '1',
          name: 'Jan Kowalski',
          pesel: CANARY_PESEL,
          email: CANARY_EMAIL,
          status: 'Aktywny',
        },
      ],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        name: { action: 'REDACT', maskSuffix: null },
        pesel: { action: 'REDACT', maskSuffix: null },
        email: { action: 'REDACT', maskSuffix: null },
        status: { action: 'ALLOW', maskSuffix: null },
      }),
    );
    expect(result.records).toEqual([
      {
        id: '1',
        name: '[REDACTED]',
        pesel: '[REDACTED]',
        email: '[REDACTED]',
        status: 'Aktywny',
      },
    ]);
    const serialized = JSON.stringify(result.records);
    expect(serialized).not.toContain(CANARY_PESEL);
    expect(serialized).not.toContain(CANARY_EMAIL);
    expect(serialized).not.toContain('Jan Kowalski');
  });

  it('never allows personal identity fields even with an explicit ALLOW policy', () => {
    const result = sanitizeAiRecords(
      [{
        id: 'contact-1',
        firstName: 'Jan',
        lastName: 'Kowalski',
        pesel: CANARY_PESEL,
        passportNumber: 'AB1234567',
        identityDocumentNumber: 'ABC123456',
        dateOfBirth: '1990-05-14',
        privateAddress: 'ul. Przykładowa 1',
      }],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        firstName: { action: 'ALLOW', maskSuffix: null },
        lastName: { action: 'ALLOW', maskSuffix: null },
        pesel: { action: 'ALLOW', maskSuffix: null },
        passportNumber: { action: 'ALLOW', maskSuffix: null },
        identityDocumentNumber: { action: 'ALLOW', maskSuffix: null },
        dateOfBirth: { action: 'ALLOW', maskSuffix: null },
        privateAddress: { action: 'ALLOW', maskSuffix: null },
      }),
    );
    expect(result.records[0]).toEqual({
      id: 'contact-1',
      firstName: '[REDACTED]',
      lastName: '[REDACTED]',
      pesel: '[REDACTED]',
      passportNumber: '[REDACTED]',
      identityDocumentNumber: '[REDACTED]',
      dateOfBirth: '[REDACTED]',
      privateAddress: '[REDACTED]',
    });
  });

  it('keeps non-identifying business context while redacting PII in free text', () => {
    const result = sanitizeAiRecords(
      [{
        celeBiznesowe: 'Reduce purchasing costs by 12 percent.',
        problemyBiznesowe: 'Long order processing cycle.',
        strukturaDecyzyjna: 'Operations director recommends; board approves.',
        historiaNegocjacji:
          'The operations director called from +48 600 100 200. PESEL: 92051412345.',
      }],
      rules({
        celeBiznesowe: { action: 'ALLOW', maskSuffix: null },
        problemyBiznesowe: { action: 'ALLOW', maskSuffix: null },
        strukturaDecyzyjna: { action: 'ALLOW', maskSuffix: null },
        historiaNegocjacji: { action: 'ALLOW', maskSuffix: null },
      }),
    );
    expect(result.records[0]?.celeBiznesowe).toBe(
      'Reduce purchasing costs by 12 percent.',
    );
    expect(result.records[0]?.problemyBiznesowe).toBe(
      'Long order processing cycle.',
    );
    expect(result.records[0]?.strukturaDecyzyjna).toBe(
      'Operations director recommends; board approves.',
    );
    expect(String(result.records[0]?.historiaNegocjacji)).not.toContain(
      '+48 600 100 200',
    );
    expect(String(result.records[0]?.historiaNegocjacji)).not.toContain(
      '92051412345',
    );
  });

  it('redacts labelled Polish identity documents, birth dates and personal names in allowed free text', () => {
    const text =
      'Osoba decyzyjna: Anna Nowak. Dowód osobisty: ABC123456. Paszport: AA1234567. Data urodzenia: 1992-05-14.';
    const result = sanitizeAiRecords(
      [{ opis: text }],
      rules({ opis: { action: 'ALLOW', maskSuffix: null } }),
    );
    const output = String(result.records[0]?.opis);
    expect(output).not.toContain('Anna Nowak');
    expect(output).not.toContain('ABC123456');
    expect(output).not.toContain('AA1234567');
    expect(output).not.toContain('1992-05-14');
    expect(output).toContain('[REDACTED]');
  });

  it('redacts labelled NIP, REGON and KRS values in business notes', () => {
    const result = sanitizeAiRecords(
      [{
        opis:
          'NIP: 1234567890; REGON: 123456789; KRS: 0000123456. Keep the purchasing goal intact.',
      }],
      rules({ opis: { action: 'ALLOW', maskSuffix: null } }),
    );
    const output = String(result.records[0]?.opis);
    expect(output).not.toContain('1234567890');
    expect(output).not.toContain('123456789');
    expect(output).not.toContain('0000123456');
    expect(output).toContain('Keep the purchasing goal intact.');
  });

  it('omits unclassified fields by default', () => {
    const result = sanitizeAiRecords(
      [{ id: '1', secretNote: CANARY_TOKEN }],
      rules({ id: { action: 'ALLOW', maskSuffix: null } }),
    );
    expect(result.records).toEqual([{ id: '1' }]);
    expect(result.summary.omittedFields).toBe(1);
  });

  it('never allows a field whose name denotes confidential data', () => {
    const result = sanitizeAiRecords(
      [{ id: '1', pesel: CANARY_PESEL, apiKey: CANARY_TOKEN }],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        pesel: { action: 'ALLOW', maskSuffix: null },
        apiKey: { action: 'ALLOW', maskSuffix: null },
      }),
    );
    expect(result.records).toEqual([
      { id: '1', pesel: '[REDACTED]', apiKey: '[REDACTED]' },
    ]);
  });

  it('replaces confidential-looking values inside allowed free text', () => {
    const result = sanitizeAiRecords(
      [
        {
          id: '1',
          note: `call ${CANARY_PHONE} or ${CANARY_EMAIL}, nip ${CANARY_NIP}, pesel ${CANARY_PESEL}, key ${CANARY_TOKEN}`,
        },
      ],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        note: { action: 'ALLOW', maskSuffix: null },
      }),
    );
    const serialized = JSON.stringify(result.records);
    expect(serialized).not.toContain(CANARY_EMAIL);
    expect(serialized).not.toContain(CANARY_PHONE);
    expect(serialized).not.toContain(CANARY_NIP);
    expect(serialized).not.toContain(CANARY_PESEL);
    expect(serialized).not.toContain(CANARY_TOKEN);
    expect(serialized).toContain('[REDACTED]');
  });

  it('protects nested objects and arrays recursively', () => {
    const result = sanitizeAiRecords(
      [
        {
          id: '1',
          company: {
            name: 'Acme',
            email: CANARY_EMAIL,
            contacts: [{ firstName: 'Jan', email: CANARY_EMAIL }],
          },
        },
      ],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        company: { action: 'ALLOW', maskSuffix: null },
        'company.name': { action: 'ALLOW', maskSuffix: null },
        'company.email': { action: 'REDACT', maskSuffix: null },
        'company.contacts': { action: 'ALLOW', maskSuffix: null },
        'company.contacts.firstName': { action: 'REDACT', maskSuffix: null },
        'company.contacts.email': { action: 'REDACT', maskSuffix: null },
      }),
    );
    const serialized = JSON.stringify(result.records);
    expect(serialized).not.toContain(CANARY_EMAIL);
    expect(result.records[0]?.['company']).toEqual({
      name: 'Acme',
      email: '[REDACTED]',
      contacts: [{ firstName: '[REDACTED]', email: '[REDACTED]' }],
    });
  });

  it('redacts dynamic nested content with no classified sub-field', () => {
    const result = sanitizeAiRecords(
      [{ id: '1', payload: { anything: CANARY_PESEL } }],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        payload: { action: 'ALLOW', maskSuffix: null },
      }),
    );
    expect(JSON.stringify(result.records)).not.toContain(CANARY_PESEL);
  });

  it('applies partial masking with an explicit suffix length', () => {
    const result = sanitizeAiRecords(
      [{ id: '1', phone: CANARY_PHONE }],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        phone: { action: 'PARTIAL_MASK', maskSuffix: 3 },
      }),
    );
    expect(result.records).toEqual([{ id: '1', phone: '************200' }]);
  });

  it('converts dates on allowed fields to ISO strings', () => {
    const result = sanitizeAiRecords(
      [{ id: '1', dueAt: new Date('2026-01-02T03:04:05.000Z') }],
      rules({
        id: { action: 'ALLOW', maskSuffix: null },
        dueAt: { action: 'ALLOW', maskSuffix: null },
      }),
    );
    expect(result.records).toEqual([
      { id: '1', dueAt: '2026-01-02T03:04:05.000Z' },
    ]);
  });

  it('fails closed when a collection has no policy at all', () => {
    expect(() => sanitizeAiRecords([{ id: '1' }], new Map())).toThrowError(
      /denied|AI privacy/i,
    );
  });

  it('fails closed on unsupported values', () => {
    expect(() =>
      sanitizeAiRecords(
        [{ id: '1', bad: () => 'x' }],
        rules({
          id: { action: 'ALLOW', maskSuffix: null },
          bad: { action: 'ALLOW', maskSuffix: null },
        }),
      ),
    ).toThrowError(/denied|AI privacy/i);
  });
});
