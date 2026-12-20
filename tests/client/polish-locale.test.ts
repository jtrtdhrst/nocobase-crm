import fs from 'node:fs';
import path from 'node:path';

import { I18nRuntime } from '@nocobase/i18n';
import { describe, expect, it } from 'vitest';

import enUS from '../../client/locales/en-US.ts';
import plPL from '../../client/locales/pl-PL.ts';
import locales from '../../client/locales/index.js';

/**
 * The Polish locale through the real runtime, not a mocked `t`: it proves that plural
 * forms, interpolation and the English fallback resolve as the browser resolves them.
 */
async function polishTranslator() {
  const runtime = new I18nRuntime({
    applicationNamespace: 'app',
    defaultLocale: 'pl-PL',
  });
  runtime.registerApplicationNamespace('app', locales);
  await runtime.init('pl-PL');
  return runtime.getFixedT('app');
}

const t = await polishTranslator();

/**
 * Every addressable key of a locale with its leaf value. A plural form supersedes the
 * base key, because a later `_one` / `_few` / `_many` / `_other` entry is what i18next
 * resolves when it is given a count.
 */
function translations(
  resource: Record<string, unknown>,
  prefix = '',
): Map<string, unknown> {
  const entries = new Map<string, unknown>();
  for (const [key, value] of Object.entries(resource)) {
    if (!prefix && key === 'overrides') continue;
    const keyPath = prefix ? prefix + '.' + key : key;
    if (value && typeof value === 'object') {
      for (const [nested, nestedValue] of translations(
        value as Record<string, unknown>,
        keyPath,
      ))
        entries.set(nested, nestedValue);
    } else {
      entries.set(
        keyPath.replace(/_(?:zero|one|two|few|many|other)$/u, ''),
        value,
      );
    }
  }
  return entries;
}

const englishValues = translations(enUS as Record<string, unknown>);
const polishValues = translations(plPL as Record<string, unknown>);

/**
 * Keys whose Polish wording is the English one because the term is a brand, an acronym
 * or a word Polish uses in the same form. Everything else a screen uses must be
 * translated, or the screen silently falls back to English.
 */
const sameInPolish = new Set([
  'app.title',
  'auth.marketingTitleFirst',
  'crm.companies.krs',
  'crm.companies.nip',
  'crm.companies.regon',
  'crm.customers.form.status',
  'crm.customers.title',
  'crm.leads.characterCount',
  'crm.leads.new',
  'crm.leads.status',
  'crm.legalDeadlines.fulfillmentStatus',
  'crm.matters.lead',
  'crm.matters.status',
  'crm.opportunities.viewKanban',
  'crm.projects.status',
  'crm.tasks.status',
  'crm.tasks.viewKanban',
  'shell.brandPartnership',
]);

/**
 * The copy of the Database Explorer page is owned by that plugin, not by the
 * application's own screens, so it is outside this audit.
 */
const outOfScope = (key: string): boolean =>
  key.startsWith('databaseExplorer.');

const clientDirectory = path.resolve(import.meta.dirname, '../../client');

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory())
      return entry.name === 'locales' ? [] : sourceFiles(entryPath);
    return /\.tsx?$/u.test(entry.name) ? [entryPath] : [];
  });
}

/** The literal first argument of `t()`: `t('projects.title')`, but not `t('appearance.' + mode)`. */
const calledKey = /\bt\(\s*'([^'$]+)'(?!\s*\+)/gu;
/** A key a route or registry names for later translation: `navigation: { title: 'navigation.projects' }`. */
const namedKey =
  /\b(?:title|labelKey):\s*'([a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)+)'/gu;

/** Every application key the source files use, with the file that uses it. */
function usedKeys(): Map<string, string> {
  const used = new Map<string, string>();
  for (const file of sourceFiles(clientDirectory)) {
    const code = fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(?:\/\/|\*)/u.test(line))
      .join('\n');
    for (const pattern of [calledKey, namedKey])
      for (const match of code.matchAll(pattern))
        if (!used.has(match[1]))
          used.set(match[1], path.relative(clientDirectory, file));
  }
  return used;
}

describe('Polish locale', () => {
  it('translates the application screens', () => {
    expect(t('navigation.crmOpportunities')).toBe('Szanse sprzedaży');
    expect(t('auth.signIn')).toBe('Zaloguj się');
    expect(t('crm.companies.title')).toBe('Firmy');
  });

  it('uses the Polish plural forms of a count', () => {
    expect(t('crm.leads.count', { count: 1 })).toBe('1 lead');
    expect(t('crm.leads.count', { count: 3 })).toBe('3 leady');
    expect(t('crm.leads.count', { count: 5 })).toBe('5 leadów');
    expect(t('crm.opportunities.activeDeals', { count: 2 })).toBe('2 aktywne');
    expect(t('crm.legalDeadlines.myAlertsTitle', { count: 5 })).toBe(
      'Masz 5 terminów wymagających uwagi',
    );
  });

  it('keeps interpolation placeholders', () => {
    expect(
      t('crm.customers.timelineEvent.attachmentAdded', {
        filename: 'umowa.pdf',
      }),
    ).toBe('Dodano umowa.pdf');
    expect(
      t('crm.opportunities.historyChanged', { from: 'Nowa', to: 'Oferta' }),
    ).toBe('Przeniesiono z Nowa na Oferta.');
  });

  it('falls back to English for a term it does not translate', () => {
    expect(t('crm.customers.title')).toBe('Customer 360');
  });

  it('translates every application key the screens use', () => {
    const untranslated = [...usedKeys()]
      .filter(
        ([key]) =>
          !outOfScope(key) &&
          englishValues.has(key) &&
          polishValues.get(key) === englishValues.get(key) &&
          !sameInPolish.has(key),
      )
      .map(([key, file]) => key + ' (' + file + ')');
    expect(untranslated).toEqual([]);
  });
});
