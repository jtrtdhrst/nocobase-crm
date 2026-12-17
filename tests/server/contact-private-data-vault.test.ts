import { randomBytes } from 'node:crypto';
import type { DatabaseManager } from '@nocobase/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createContactPrivateDataVault,
  type ContactPrivateData,
} from '../../server/services/contact-private-data.js';

type StoredRow = Record<string, unknown>;

function makeFakeDatabase() {
  const records = new Map<string, StoredRow>();
  const auditEvents: StoredRow[] = [];

  const recordRepository = {
    findOne: async ({ filter }: { filter: StoredRow }) =>
      [...records.values()].find((row) =>
        Object.entries(filter).every(([key, value]) => row[key] === value),
      ) ?? null,
    findMany: async ({ limit }: { limit: number }) =>
      [...records.values()].slice(0, limit),
    createOne: async ({ values }: { values: StoredRow }) => {
      records.set(String(values.id), structuredClone(values));
      return values;
    },
    updateOne: async ({
      filter,
      values,
    }: {
      filter: StoredRow;
      values: StoredRow;
    }) => {
      const row = [...records.values()].find((candidate) =>
        Object.entries(filter).every(([key, value]) => candidate[key] === value),
      );
      if (!row) throw new Error('Record not found');
      Object.assign(row, structuredClone(values));
      return row;
    },
  };

  const auditRepository = {
    createOne: async ({ values }: { values: StoredRow }) => {
      auditEvents.push(structuredClone(values));
      return values;
    },
  };

  const database = {
    repository(name: string) {
      if (name === 'crmContactPrivateData') return recordRepository;
      if (name === 'crmContactPrivateDataAuditEvents') return auditRepository;
      throw new Error(`Unexpected repository: ${name}`);
    },
  } as unknown as DatabaseManager;

  return { database, records, auditEvents };
}

const sample: ContactPrivateData = {
  pesel: '92051412345',
  dataUrodzenia: '1992-05-14',
  typDokumentuTozsamosci: 'dowod_osobisty',
  numerDokumentuTozsamosci: 'ABC123456',
  numerPaszportu: 'AA1234567',
  adresPrywatny: 'ul. Poufna 1, 00-001 Warszawa',
  telefonPrywatny: '+48 600 100 200',
  emailPrywatny: 'jan.kowalski@example.invalid',
  numerRachunkuBankowego: 'PL61109010140000071219812874',
  pozostaleIdentyfikatory: 'Dane testowe',
};

let originalKeys: string | undefined;
let originalActiveKey: string | undefined;

beforeEach(() => {
  originalKeys = process.env.PII_VAULT_KEYS_JSON;
  originalActiveKey = process.env.PII_VAULT_ACTIVE_KEY_ID;
  process.env.PII_VAULT_KEYS_JSON = JSON.stringify({
    'pii-test-old': randomBytes(32).toString('base64'),
  });
  process.env.PII_VAULT_ACTIVE_KEY_ID = 'pii-test-old';
});

afterEach(() => {
  if (originalKeys === undefined) delete process.env.PII_VAULT_KEYS_JSON;
  else process.env.PII_VAULT_KEYS_JSON = originalKeys;
  if (originalActiveKey === undefined) delete process.env.PII_VAULT_ACTIVE_KEY_ID;
  else process.env.PII_VAULT_ACTIVE_KEY_ID = originalActiveKey;
});

describe('CRM contact private data vault', () => {
  it('stores no plaintext identifiers and returns them only through the vault service', async () => {
    const fake = makeFakeDatabase();
    const vault = createContactPrivateDataVault(fake.database);
    const input = {
      contactId: 'contact-1',
      actorUserId: 'user-1',
      correlationId: 'write-1',
    };

    await vault.write({ ...input, payload: sample });
    const row = [...fake.records.values()][0];
    const serialized = JSON.stringify(row);

    expect(row?.algorithm).toBe('AES-256-GCM');
    expect(serialized).not.toContain(sample.pesel);
    expect(serialized).not.toContain(sample.numerDokumentuTozsamosci);
    expect(serialized).not.toContain(sample.emailPrywatny);
    expect(
      await vault.read({ ...input, correlationId: 'read-1' }),
    ).toEqual(sample);
  });

  it('rewraps data keys when the active KEK changes', async () => {
    const fake = makeFakeDatabase();
    const vault = createContactPrivateDataVault(fake.database);
    await vault.write({
      contactId: 'contact-2',
      actorUserId: 'user-1',
      correlationId: 'write-2',
      payload: sample,
    });

    const row = [...fake.records.values()][0];
    const ciphertextBefore = row?.ciphertext;
    const wrappedDekBefore = row?.wrappedDek;
    const previousKeys = JSON.parse(
      process.env.PII_VAULT_KEYS_JSON ?? '{}',
    ) as Record<string, string>;
    process.env.PII_VAULT_KEYS_JSON = JSON.stringify({
      ...previousKeys,
      'pii-test-new': randomBytes(32).toString('base64'),
    });
    process.env.PII_VAULT_ACTIVE_KEY_ID = 'pii-test-new';

    const result = await vault.rotateKeys({
      actorUserId: 'admin-1',
      correlationId: 'rotate-1',
    });

    expect(result.rotated).toBe(1);
    expect(row?.keyId).toBe('pii-test-new');
    expect(row?.ciphertext).toBe(ciphertextBefore);
    expect(row?.wrappedDek).not.toBe(wrappedDekBefore);
    expect(
      await vault.read({
        contactId: 'contact-2',
        actorUserId: 'user-1',
        correlationId: 'read-after-rotate',
      }),
    ).toEqual(sample);
  });

  it('rejects tampered ciphertext and audits the failed decrypt', async () => {
    const fake = makeFakeDatabase();
    const vault = createContactPrivateDataVault(fake.database);
    await vault.write({
      contactId: 'contact-3',
      actorUserId: 'user-1',
      correlationId: 'write-3',
      payload: sample,
    });

    const row = [...fake.records.values()][0];
    row!.ciphertext = `${String(row!.ciphertext).slice(0, -4)}AAAA`;

    await expect(
      vault.read({
        contactId: 'contact-3',
        actorUserId: 'user-1',
        correlationId: 'tampered-read',
      }),
    ).rejects.toThrow('Encrypted personal data is temporarily unavailable.');

    expect(fake.auditEvents.at(-1)?.outcome).toBe('denied');
  });
});
