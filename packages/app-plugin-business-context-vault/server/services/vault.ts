import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import { Buffer } from 'node:buffer';
import type { DatabaseManager } from '@nocobase/db';

import {
  BusinessContextVaultUnavailableError,
  type BusinessContextPayload,
  type BusinessContextVaultService,
} from '../tokens.js';

type VaultRecord = {
  id: string;
  companyId: string;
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
    const raw = process.env.BUSINESS_CONTEXT_VAULT_KEYS_JSON;
    const activeKeyId = process.env.BUSINESS_CONTEXT_VAULT_ACTIVE_KEY_ID;
    if (!raw || !activeKeyId) throw new Error('Vault keys are not configured.');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Vault key ring is malformed.');
    }
    const keys = new Map<string, Buffer>();
    for (const [id, encoded] of Object.entries(parsed)) {
      if (typeof encoded !== 'string') throw new Error('Vault key is malformed.');
      const key = Buffer.from(encoded, 'base64');
      if (key.length !== 32) throw new Error('Vault KEK must contain 32 bytes.');
      keys.set(id, key);
    }
    if (!keys.has(activeKeyId)) throw new Error('Active vault key is missing.');
    return { activeKeyId, keys };
  } catch {
    throw new BusinessContextVaultUnavailableError();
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
  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
  ]);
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
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(nonce, 'base64'),
  );
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
}

function dataAad(companyId: string, schemaVersion: number): string {
  return `business-context-vault:data:v${schemaVersion}:company:${companyId}`;
}

function keyAad(companyId: string, keyId: string): string {
  return `business-context-vault:dek:company:${companyId}:key:${keyId}`;
}

export class RepositoryBusinessContextVaultService
  implements BusinessContextVaultService
{
  public constructor(private readonly database: DatabaseManager) {}

  private get records() {
    return this.database.repository('businessContextVaultRecords');
  }

  private get audit() {
    return this.database.repository('businessContextVaultAuditEvents');
  }

  private wrapDek(
    companyId: string,
    dek: Buffer,
    keyRing: KeyRing,
  ): Pick<
    EncryptedFields,
    'wrappedDek' | 'wrappedDekNonce' | 'wrappedDekAuthTag'
  > {
    const wrapped = encryptAesGcm(
      dek,
      keyRing.keys.get(keyRing.activeKeyId)!,
      keyAad(companyId, keyRing.activeKeyId),
    );
    return {
      wrappedDek: wrapped.ciphertext,
      wrappedDekNonce: wrapped.nonce,
      wrappedDekAuthTag: wrapped.authTag,
    };
  }

  private unwrapDek(record: VaultRecord, keyRing: KeyRing): Buffer {
    const kek = keyRing.keys.get(record.keyId);
    if (!kek) throw new BusinessContextVaultUnavailableError();
    try {
      return decryptAesGcm(
        record.wrappedDek,
        record.wrappedDekNonce,
        record.wrappedDekAuthTag,
        kek,
        keyAad(record.companyId, record.keyId),
      );
    } catch {
      throw new BusinessContextVaultUnavailableError();
    }
  }

  private encrypt(
    companyId: string,
    payload: BusinessContextPayload,
  ): EncryptedFields {
    const keyRing = keyRingFromEnvironment();
    const dek = randomBytes(32);
    const schemaVersion = 1;
    const encrypted = encryptAesGcm(
      Buffer.from(JSON.stringify(payload), 'utf8'),
      dek,
      dataAad(companyId, schemaVersion),
    );
    return {
      ...encrypted,
      ...this.wrapDek(companyId, dek, keyRing),
      keyId: keyRing.activeKeyId,
      algorithm: 'AES-256-GCM',
      schemaVersion,
    };
  }

  private decrypt(
    record: VaultRecord,
  ): BusinessContextPayload {
    const keyRing = keyRingFromEnvironment();
    try {
      const dek = this.unwrapDek(record, keyRing);
      const plaintext = decryptAesGcm(
        record.ciphertext,
        record.nonce,
        record.authTag,
        dek,
        dataAad(record.companyId, record.schemaVersion),
      );
      const value: unknown = JSON.parse(plaintext.toString('utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Vault payload is malformed.');
      }
      return value as BusinessContextPayload;
    } catch {
      throw new BusinessContextVaultUnavailableError();
    }
  }

  private async writeAudit(input: {
    actorUserId: string;
    companyId: string;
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
    companyId: string;
    actorUserId: string;
    correlationId: string;
  }): Promise<BusinessContextPayload | null> {
    const record = (await this.records.findOne({
      filter: { companyId: input.companyId },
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
    let payload: BusinessContextPayload;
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
    companyId: string;
    actorUserId: string;
    correlationId: string;
    payload: BusinessContextPayload;
  }): Promise<{ revision: number }> {
    const current = (await this.records.findOne({
      filter: { companyId: input.companyId },
    })) as VaultRecord | null;
    const encrypted = this.encrypt(input.companyId, input.payload);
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
          companyId: input.companyId,
          ...encrypted,
          revision,
          createdBy: input.actorUserId,
          updatedBy: input.actorUserId,
          createdAt: now,
          updatedAt: now,
        },
      });
    }
    // A failed audit write is an error; the plaintext is never returned.
    await this.writeAudit({
      actorUserId: input.actorUserId,
      companyId: input.companyId,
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
    const rows = (await this.records.findMany({ limit: 10_000 })) as VaultRecord[];
    let rotated = 0;
    for (const record of rows) {
      if (record.keyId === keyRing.activeKeyId) continue;
      const dek = this.unwrapDek(record, keyRing);
      const wrapped = this.wrapDek(record.companyId, dek, keyRing);
      await this.records.updateOne({
        filter: { id: record.id },
        values: {
          ...wrapped,
          keyId: keyRing.activeKeyId,
          updatedAt: new Date(),
          revision: record.revision + 1,
        },
      });
      await this.writeAudit({
        actorUserId: input.actorUserId,
        companyId: record.companyId,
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

export function createBusinessContextVaultService(
  database: DatabaseManager,
): BusinessContextVaultService {
  return new RepositoryBusinessContextVaultService(database);
}
