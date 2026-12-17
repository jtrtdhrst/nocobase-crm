import { describe, expect, it } from 'vitest';
import {
  companyRegistryPayload,
  parseActivityAddresses,
  parseRegistryCodes,
  registryListText,
} from '../../client/pages/crm/company-registry.js';

describe('company registry list fields', () => {
  it('parses PKD codes from lines or commas and drops blanks and duplicates', () => {
    expect(parseRegistryCodes('6201Z\n6202Z, 6201Z\n\n')).toEqual([
      '6201Z',
      '6202Z',
    ]);
  });

  it('parses activity addresses one per line, keeping commas inside an address', () => {
    expect(
      parseActivityAddresses(
        'ul. Przykładowa 1, 00-001 Warszawa\nul. Nowa 2, 00-002 Kraków\n',
      ),
    ).toEqual([
      'ul. Przykładowa 1, 00-001 Warszawa',
      'ul. Nowa 2, 00-002 Kraków',
    ]);
  });

  it('renders stored lists back into the form text', () => {
    expect(registryListText(['6201Z', '6202Z'])).toBe('6201Z\n6202Z');
    expect(registryListText(null)).toBe('');
    expect(registryListText(undefined)).toBe('');
  });

  it('builds the API payload for both list fields', () => {
    expect(
      companyRegistryPayload({
        pkdCodes: '6201Z, 6202Z',
        activityAddresses: 'ul. Przykładowa 1, 00-001 Warszawa',
      }),
    ).toEqual({
      pkdCodes: ['6201Z', '6202Z'],
      activityAddresses: ['ul. Przykładowa 1, 00-001 Warszawa'],
    });
    expect(
      companyRegistryPayload({ pkdCodes: '', activityAddresses: '' }),
    ).toEqual({ pkdCodes: [], activityAddresses: [] });
  });
});
