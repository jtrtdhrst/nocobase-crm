import { describe, expect, it } from 'vitest';
import enUS from '../../client/locales/en-US.js';
import plPL from '../../client/locales/pl-PL.js';
import zhCN from '../../client/locales/zh-CN.js';

function flatten(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(
    ([key, child]) => flatten(child, prefix ? `${prefix}.${key}` : key),
  );
}

function at(resource: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (current, part) =>
        current && typeof current === 'object'
          ? (current as Record<string, unknown>)[part]
          : undefined,
      resource,
    );
}

describe('legal matters copy', () => {
  const keys = flatten(enUS.crm.matters);
  const sameInPolish = new Set(['lead', 'status']);
  // Keys the page shares with the rest of the CRM workspace.
  const shared = [
    'crm.actions',
    'crm.actionsFor',
    'crm.required',
    'crm.cancel',
    'crm.create',
    'crm.view',
    'crm.edit',
    'crm.save',
  ];

  it('has every English key in Chinese and Polish', () => {
    for (const key of [...keys.map((key) => `crm.matters.${key}`), ...shared]) {
      for (const [language, resource] of [
        ['zh-CN', zhCN],
        ['pl-PL', plPL],
      ] as const) {
        const value = at(resource, key);
        expect(value, `${language} ${key}`).toBeTypeOf('string');
        expect(value as string, `${language} ${key}`).not.toBe('');
      }
    }
  });

  it('actually translates the Polish statuses and page copy', () => {
    expect(plPL.crm.matters.statuses).toEqual({
      open: 'Otwarta',
      pending: 'Wstrzymana',
      closed: 'Zamknięta',
    });
    expect(plPL.crm.matters.title).toBe('Sprawy prawne');
    expect(plPL.crm.matters.new).toBe('Nowa sprawa');
    expect(plPL.crm.matters.duplicateNumber).not.toBe(
      enUS.crm.matters.duplicateNumber,
    );
    expect(plPL.crm.matters.titleTooLong).not.toBe(
      enUS.crm.matters.titleTooLong,
    );
    expect(plPL.crm.matters.clearSelection).not.toBe(
      enUS.crm.matters.clearSelection,
    );
  });

  it('does not silently use English for Polish matter labels or messages', () => {
    for (const key of keys) {
      if (sameInPolish.has(key)) continue;
      expect(at(plPL.crm.matters, key), `pl-PL crm.matters.${key}`).not.toBe(
        at(enUS.crm.matters, key),
      );
    }
  });
});
