import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { themePresets } from '../../client/theme/theme-presets';
import {
  initializeTheme,
  themeStorageKeys,
} from '../../client/theme/theme-preferences';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const html = readFileSync(path.join(appRoot, 'index.html'), 'utf8');
/** The first inline script in the document is the pre-paint appearance restore. */
const prepaint = /<script>([\s\S]*?)<\/script>/u.exec(html)?.[1] ?? '';
const presets = themePresets.map(({ id }) => id);

/** Run the inline script the browser runs before the first paint. */
function runPrepaint(): void {
  new Function(prepaint)();
}

function open(pathname: string): void {
  window.history.replaceState({}, '', pathname);
}

describe('pre-paint appearance restore', () => {
  beforeEach(() => {
    localStorage.clear();
    open('/');
    document.documentElement.removeAttribute('class');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });

  it('is an inline script in the head, before the loading styles', () => {
    expect(prepaint).toContain('localStorage');
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('<style>'));
  });

  it.each([
    [
      'a dark mode and the default preset',
      '/crm/settings',
      '/crm/',
      'dark',
      'default',
      false,
    ],
    [
      'the system mode in a dark system',
      '/crm/settings',
      '/crm/',
      'system',
      'compact',
      true,
    ],
    [
      'a light mode in a dark system',
      '/settings',
      '/',
      'light',
      'compact',
      true,
    ],
    ['no saved preference', '/settings', '/', null, null, true],
    [
      'a preset that no longer exists',
      '/crm/settings',
      '/crm/',
      'light',
      'ant-design',
      false,
    ],
  ])(
    'restores %s exactly like client startup',
    (_name, pathname, base, mode, preset, systemDark) => {
      vi.stubGlobal('matchMedia', () => ({ matches: systemDark }));
      const keys = themeStorageKeys(base);
      if (mode) localStorage.setItem(keys.mode, mode);
      if (preset) localStorage.setItem(keys.preset, preset);
      const savedMode = localStorage.getItem(keys.mode);
      const savedPreset = localStorage.getItem(keys.preset);

      open(pathname);
      runPrepaint();
      const prepainted = {
        classes: document.documentElement.className,
        theme: document.documentElement.dataset.theme,
        colorScheme: document.documentElement.style.colorScheme,
      };

      document.documentElement.removeAttribute('class');
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.style.colorScheme = '';
      if (savedMode) localStorage.setItem(keys.mode, savedMode);
      if (savedPreset) localStorage.setItem(keys.preset, savedPreset);
      initializeTheme(base, presets);

      expect(prepainted).toEqual({
        classes: document.documentElement.className,
        theme: document.documentElement.dataset.theme,
        colorScheme: document.documentElement.style.colorScheme,
      });
    },
  );

  it('reads the preference of the application the page belongs to', () => {
    const parent = themeStorageKeys('/crm/');
    const nested = themeStorageKeys('/crm/team/');
    localStorage.setItem(parent.mode, 'light');
    localStorage.setItem(parent.preset, 'default');
    localStorage.setItem(nested.mode, 'dark');
    localStorage.setItem(nested.preset, 'compact');
    open('/crm/team/settings/users');
    runPrepaint();
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'compact');
  });

  it('keeps the default appearance when storage is unavailable', () => {
    localStorage.setItem('nocobase:%2F:theme:color-scheme', 'dark');
    const spy = vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => runPrepaint()).not.toThrow();
    spy.mockRestore();
  });
});
