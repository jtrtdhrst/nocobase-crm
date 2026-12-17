import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import { Buffer } from 'node:buffer';
import type { DatabaseManager } from '@nocobase/db';

export interface ContactPrivateData {
  readonly pesel: string;
  readonly dataUrodzenia: string;
  readonly typDokumentuTozsamosci: string;
  readonly numerDokumentuTozsamosci: string;
  readonly numerPaszportu: string;
  readonly adresPrywatny: string;
  readonly telefonPrywatny: string;
  readonly emailPrywatny: string;
  readonly numerRachunkuBankowego: string;
  readonly pozostaleIdentyfikatory: string;
}

export interface ContactPrivateDataVault {
  read(input: {
    contactId: string;
    actorUserId: string;
    correlationId: string;
  }): Promise<ContactPrivateData | null>;
  write(input: {
    contactId: string;
    actorUserId: string;
    correlationId: string;
    payload: ContactPrivateData;
  }): Promise<{ revision: number }>;
  rotateKeys(input: {
    actorUserId: string;
    correlationId: string;
  }): Promise<{ rotated: number }>;
}

export class ContactPrivateDataVaultUnavailableError extends Error {
  public readonly code = 'CONTACT_PRIVATE_DATA_VAULT_UNAVAILABLE';
  public constructor() {
    super('Encrypted personal data is temporarily unavailable.');
    this.name = 'ContactPrivateDataVaultUnavailableError';
  }
}

type VaultRecord = {
  id: string;
  contactId: string;
  ciphertext: string;
  nonce: string;
  authTag: string;
  wrappedDek: string;
  wrappedDekNonce: string;
  wrappedDekAuthTag: string;
  keyId: string;
  schemaVersion: number;
  revision: number;
};

type KeyRing = {
  readonly activeKeyId: string;
  readonly keys: ReadonlyMap<string, Buffer>;
};

type EncryptedFields = {
  readonly ciphertext: string;
  readonly nonce: string;
  readonly authTag: string;
  readonly wrappedDek: string;
  readonly wrappedDekNonce: string;
  readonly wrappedDekAuthTag: string;
  readonly keyId: string;
  readonly algorithm: 'AES-256-GCM';
  readonly schemaVersion: 1;
};

function keyRingFromEnvironment(): KeyRing {
  try {
    const raw = process.env.PII_VAULT_KEYS_JSON;
    const activeKeyId = process.env.PII_VAULT_ACTIVE_KEY_ID;
    if (!raw || !activeKeyId) throw new Error('PII vault keys are not configured.');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('PII vault key ring is malformed.');
    }
    const keys = new Map<string, Buffer>();
    for (const [id, encoded] of Object.entries(parsed)) {
      if (typeof encoded !== 'string') throw new Error('PII vault key is malformed.');
      const key = Buffer.from(encoded, 'base64');
      if (key.length !== 32) throw new Error('PII vault KEK must contain 32 bytes.');
      keys.set(id, key);
    }
    if (!keys.has(activeKeyId)) throw new Error('Active PII vault key is missing.');
    return { activeKeyId, keys };
  } catch {
    throw new ContactPrivateDataVaultUnavailableError();
  }
}

function encryptAesGcm(
  plaintext: Buffer,
  key: Buffer,
  aad: string,
): { ciphertext: string; nonce: string; authTag: string } {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    nonce: nonce.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

function decryptAesGcm(
  ciphertext: string,
  nonce: string,
  authTag: string,
  key: Buffer,
  aad: string,
): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64'));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
}

function payloadAad(contactId: string, version: number): string {
  return `crm-contact-private-data:v${version}:contact:${contactId}`;
}

function dekAad(contactId: string, keyId: string): string {
  return `crm-contact-private-data:dek:contact:${contactId}:key:${keyId}`;
}

export class RepositoryContactPrivateDataVault implements ContactPrivateDataVault {
  public constructor(private readonly database: DatabaseManager) {}

  private get records() {
    return this.database.repository('crmContactPrivateData');
  }

  private get audit() {
    return this.database.repository('crmContactPrivateDataAuditEvents');
  }

  private wrapDek(
    contactId: string,
    dek: Buffer,
    keyRing: KeyRing,
  ): Pick<EncryptedFields, 'wrappedDek' | 'wrappedDekNonce' | 'wrappedDekAuthTag'> {
    const encrypted = encryptAesGcm(
      dek,
      keyRing.keys.get(keyRing.activeKeyId)!,
      dekAad(contactId, keyRing.activeKeyId),
    );
    return {
      wrappedDek: encrypted.ciphertext,
      wrappedDekNonce: encrypted.nonce,
      wrappedDekAuthTag: encrypted.authTag,
    };
  }

  private unwrapDek(record: VaultRecord, keyRing: KeyRing): Buffer {
    const kek = keyRing.keys.get(record.keyId);
    if (!kek) throw new ContactPrivateDataVaultUnavailableError();
    try {
      return decryptAesGcm(
        record.wrappedDek,
        record.wrappedDekNonce,
        record.wrappedDekAuthTag,
        kek,
        dekAad(record.contactId, record.keyId),
      );
    } catch {
      throw new ContactPrivateDataVaultUnavailableError();
    }
  }

  private encrypt(contactId: string, payload: ContactPrivateData): EncryptedFields {
    const keyRing = keyRingFromEnvironment();
    const dek = randomBytes(32);
    const schemaVersion = 1;
    const encrypted = encryptAesGcm(
      Buffer.from(JSON.stringify(payload), 'utf8'),
      dek,
      payloadAad(contactId, schemaVersion),
    );
    return {
      ...encrypted,
      ...this.wrapDek(contactId, dek, keyRing),
      keyId: keyRing.activeKeyId,
      algorithm: 'AES-256-GCM',
      schemaVersion,
    };
  }

  private decrypt(record: VaultRecord): ContactPrivateData {
    const keyRing = keyRingFromEnvironment();
    try {
      const dek = this.unwrapDek(record, keyRing);
      const plaintext = decryptAesGcm(
        record.ciphertext,
        record.nonce,
        record.authTag,
        dek,
        payloadAad(record.contactId, record.schemaVersion),
      );
      const value: unknown = JSON.parse(plaintext.toString('utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Encrypted contact payload is malformed.');
      }
      return value as ContactPrivateData;
    } catch {
      throw new ContactPrivateDataVaultUnavailableError();
    }
  }

  private async writeAudit(input: {
    actorUserId: string;
    contactId: string;
    operation: string;
    outcome: string;
    fieldCount: number;
    correlationId: string;
  }): Promise<void> {
    await this.audit.createOne({
      values: { ...input, createdAt: new Date() },
    });
  }

  public async read(input: {
    contactId: string;
    actorUserId: string;
    correlationId: string;
  }): Promise<ContactPrivateData | null> {
    const record = (await this.records.findOne({
      filter: { contactId: input.contactId },
    })) as VaultRecord | null;
    if (!record) {
      await this.writeAudit({
        ...input,
        operation: 'read',
        outcome: 'empty',
        fieldCount: 0,
      });
      return null;
    }

    let payload: ContactPrivateData;
    try {
      payload = this.decrypt(record);
    } catch (error) {
      await this.writeAudit({
        ...input,
        operation: 'read',
        outcome: 'denied',
        fieldCount: 0,
      });
      throw error;
    }
    await this.writeAudit({
      ...input,
      operation: 'read',
      outcome: 'allowed',
      fieldCount: Object.keys(payload).length,
    });
    return payload;
  }

  public async write(input: {
    contactId: string;
    actorUserId: string;
    correlationId: string;
    payload: ContactPrivateData;
  }): Promise<{ revision: number }> {
    const current = (await this.records.findOne({
      filter: { contactId: input.contactId },
    })) as VaultRecord | null;
    const encrypted = this.encrypt(input.contactId, input.payload);
    const now = new Date();
    const revision = (current?.revision ?? 0) + 1;
    if (current) {
      await this.records.updateOne({
        filter: { id: current.id },
        values: {
          ...encrypted,
          revision,
          updatedBy: input.actorUserId,
          updatedAt: now,
        },
      });
    } else {
      await this.records.createOne({
        values: {
          id: randomBytes(16).toString('hex'),
          contactId: input.contactId,
          ...encrypted,
          revision,
          createdBy: input.actorUserId,
          updatedBy: input.actorUserId,
          createdAt: now,
          updatedAt: now,
        },
      });
    }
    await this.writeAudit({
      actorUserId: input.actorUserId,
      contactId: input.contactId,
      operation: 'write',
      outcome: 'allowed',
      fieldCount: Object.keys(input.payload).length,
      correlationId: input.correlationId,
    });
    return { revision };
  }

  public async rotateKeys(input: {
    actorUserId: string;
    correlationId: string;
  }): Promise<{ rotated: number }> {
    const keyRing = keyRingFromEnvironment();
    const rows = (await this.records.findMany({ limit: 10000 })) as VaultRecord[];
    let rotated = 0;
    for (const record of rows) {
      if (record.keyId === keyRing.activeKeyId) continue;
      const dek = this.unwrapDek(record, keyRing);
      const wrapped = this.wrapDek(record.contactId, dek, keyRing);
      await this.records.updateOne({
        filter: { id: record.id },
        values: {
          ...wrapped,
          keyId: keyRing.activeKeyId,
          revision: record.revision + 1,
          updatedAt: new Date(),
        },
      });
      await this.writeAudit({
        actorUserId: input.actorUserId,
        contactId: record.contactId,
        operation: 'rotate_key',
        outcome: 'allowed',
        fieldCount: 0,
        correlationId: input.correlationId,
      });
      rotated += 1;
    }
    return { rotated };
  }
}

export function createContactPrivateDataVault(
  database: DatabaseManager,
): ContactPrivateDataVault {
  return new RepositoryContactPrivateDataVault(database);
}
