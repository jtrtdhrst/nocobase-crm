import {
  createServiceToken,
  type ServiceToken,
} from '@nocobase/service-provider';

export interface BusinessContextPayload {
  readonly celeBiznesowe: string;
  readonly problemyBiznesowe: string;
  readonly potrzebyZakupowe: string;
  readonly obecneRozwiazania: string;
  readonly konkurencyjniDostawcy: string;
  readonly zakresBudzetu: string;
  readonly kryteriaZakupu: string;
  readonly procesDecyzyjny: string;
  readonly osobyDecyzyjne: string;
  readonly obiekcje: string;
  readonly historiaNegocjacji: string;
  readonly warunkiHandlowe: string;
  readonly warunkiUmowy: string;
  readonly notatkiWewnetrzne: string;
  readonly historiaRelacji: string;
  readonly nastepnyKrok: string;
  readonly dataNastepnegoKontaktu: string;
}

export interface BusinessContextVaultService {
  read(input: {
    companyId: string;
    actorUserId: string;
    correlationId: string;
  }): Promise<BusinessContextPayload | null>;
  write(input: {
    companyId: string;
    actorUserId: string;
    correlationId: string;
    payload: BusinessContextPayload;
  }): Promise<{ revision: number }>;
  rotateKeys(input: {
    actorUserId: string;
    correlationId: string;
  }): Promise<{ rotated: number }>;
}

export class BusinessContextVaultUnavailableError extends Error {
  public readonly code = 'BUSINESS_CONTEXT_VAULT_UNAVAILABLE';

  public constructor() {
    super('Business context vault is not available.');
    this.name = 'BusinessContextVaultUnavailableError';
  }
}

export const businessContextVaultServiceToken: ServiceToken<BusinessContextVaultService> =
  createServiceToken<BusinessContextVaultService>(
    '@nocobase/app-plugin-business-context-vault/service',
  );

export const BUSINESS_CONTEXT_VAULT_SETTINGS_ID =
  'businessContextVault.access';
