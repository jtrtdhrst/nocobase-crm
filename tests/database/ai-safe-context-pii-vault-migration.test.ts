import path from 'node:path';
import type { MigrationSource } from '@nocobase/db';
import { describeMigration } from '@nocobase/app-testing/server';
import { expect } from 'vitest';

const sources: readonly MigrationSource[] = [
  {
    packageName: 'crm-test',
    directory: path.resolve(
      import.meta.dirname,
      '../../database/main/migrations',
    ),
  },
];

describeMigration('202612170003_add_ai_safe_context_and_contact_pii_vault', {
  sources,
  up: async ({ expectCollection }) => {
    const context = await expectCollection('crmCompanyBusinessContext').toExist();
    for (const field of [
      'celeBiznesowe',
      'problemyBiznesowe',
      'potrzebyZakupowe',
      'strukturaDecyzyjna',
      'historiaNegocjacji',
      'nastepnyKrok',
    ]) {
      expect(Object.keys(context.fields)).toContain(field);
    }

    const privateData = await expectCollection('crmContactPrivateData').toExist();
    for (const field of [
      'ciphertext',
      'nonce',
      'authTag',
      'wrappedDek',
      'wrappedDekNonce',
      'wrappedDekAuthTag',
      'keyId',
    ]) {
      expect(Object.keys(privateData.fields)).toContain(field);
    }
    for (const field of [
      'pesel',
      'dataUrodzenia',
      'numerDokumentuTozsamosci',
      'numerPaszportu',
      'adresPrywatny',
      'telefonPrywatny',
      'emailPrywatny',
    ]) {
      expect(Object.keys(privateData.fields)).not.toContain(field);
    }

    await expectCollection('crmContactPrivateDataAuditEvents').toExist();
  },
  down: async ({ expectCollection }) => {
    await expectCollection('crmContactPrivateDataAuditEvents').not.toExist();
    await expectCollection('crmContactPrivateData').not.toExist();
    await expectCollection('crmCompanyBusinessContext').not.toExist();
  },
});
