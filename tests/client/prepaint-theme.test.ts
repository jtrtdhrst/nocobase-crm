import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { injectSpaRuntimeHtml } from '@nocobase/app-server/spa';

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
function configureRuntime(
  base: string,
  app: Record<string, unknown> = {},
): void {
  const element = document.createElement('script');
  element.id = 'nocobase-runtime-config';
  element.type = 'application/json';
  element.textContent = JSON.stringify({
    version: 1,
    config: { app: { basePath: base, ...app } },
  });
  document.head.append(element);
}

function runPrepaint(): void {
  new Function(prepaint)();
}

function open(pathname: string): void {
  window.history.replaceState({}, '', pathname);
}

describe('pre-paint appearance restore', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.getElementById('nocobase-runtime-config')?.remove();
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

  it('runs after the server injects runtime configuration and before the styles', () => {
    const servedHtml = injectSpaRuntimeHtml(html, {
      publicBasePath: '/crm',
      clientConfig: {
        app: { defaultColorScheme: 'dark', defaultTheme: 'default' },
      },
    });
    const runtimeConfigIndex = servedHtml.indexOf(
      'id="nocobase-runtime-config"',
    );
    const moduleIndex = servedHtml.indexOf('type="module"');
    const prepaintIndex = servedHtml.indexOf('<script>');
    const styleIndex = servedHtml.indexOf('<style>');

    expect(runtimeConfigIndex).toBeGreaterThanOrEqual(0);
    expect(runtimeConfigIndex).toBeLessThan(moduleIndex);
    expect(moduleIndex).toBeLessThan(prepaintIndex);
    expect(prepaintIndex).toBeLessThan(styleIndex);
  });

  it.each([
    [
      'a dark mode and the default preset',
      '/crm/settings',
      '/crm/',
      'dark',
      'default',
      false,
      { defaultColorScheme: 'system', defaultTheme: 'compact' },
    ],
    [
      'the system mode in a dark system',
      '/crm/settings',
      '/crm/',
      'system',
      'compact',
      true,
      { defaultColorScheme: 'system', defaultTheme: 'compact' },
    ],
    [
      'a light mode in a dark system',
      '/settings',
      '/',
      'light',
      'compact',
      true,
      { defaultColorScheme: 'system', defaultTheme: 'compact' },
    ],
    [
      'no saved preference',
      '/settings',
      '/',
      null,
      null,
      true,
      { defaultColorScheme: 'system', defaultTheme: 'compact' },
    ],
    [
      'a preset that no longer exists',
      '/crm/settings',
      '/crm/',
      'light',
      'ant-design',
      false,
      { defaultColorScheme: 'system', defaultTheme: 'compact' },
    ],
  ])(
    'restores %s exactly like client startup',
    (_name, pathname, base, mode, preset, systemDark, appDefaults) => {
      vi.stubGlobal('matchMedia', () => ({ matches: systemDark }));
      configureRuntime(base, appDefaults);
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

  it('uses the configured default appearance before the client starts', () => {
    configureRuntime('/crm/', {
      defaultColorScheme: 'dark',
      defaultTheme: 'default',
    });
    open('/crm/settings');

    runPrepaint();
    const prepainted = {
      classes: document.documentElement.className,
      theme: document.documentElement.dataset.theme,
      colorScheme: document.documentElement.style.colorScheme,
    };

    initializeTheme('/crm/', presets);
    expect(prepainted).toEqual({
      classes: document.documentElement.className,
      theme: document.documentElement.dataset.theme,
      colorScheme: document.documentElement.style.colorScheme,
    });
    expect(prepainted).toEqual({
      classes: 'dark',
      theme: 'default',
      colorScheme: 'dark',
    });
  });

  it('applies configured defaults when browser storage is unavailable', () => {
    configureRuntime('/crm/', {
      defaultColorScheme: 'light',
      defaultTheme: 'default',
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage is unavailable');
    });
    open('/crm/settings');

    runPrepaint();

    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement).toHaveClass('light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'default');
  });

  it('does not inherit a saved preference from the parent application path', () => {
    configureRuntime('/crm/team/', {
      defaultColorScheme: 'dark',
      defaultTheme: 'default',
    });
    const parent = themeStorageKeys('/crm/');
    localStorage.setItem(parent.mode, 'light');
    localStorage.setItem(parent.preset, 'compact');
    open('/crm/team/settings');

    runPrepaint();

    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'default');
  });

  it('reads the preference of the application the page belongs to', () => {
    configureRuntime('/crm/team/');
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
    configureRuntime('/');
    localStorage.setItem('nocobase:%2F:theme:color-scheme', 'dark');
    const spy = vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => runPrepaint()).not.toThrow();
    spy.mockRestore();
  });
});
