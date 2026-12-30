import { resolveAppBase } from '@nocobase/app-client';
import { I18nRuntime } from '@nocobase/i18n';
import { useEffect, useState, type ReactElement } from 'react';

import { Button } from '#components/ui/button';
import locales from './locales/index.js';

export interface AppStartupErrorProps {
  error: unknown;
}

type Translate = (key: string, fallback: string) => string;

const english: Translate = (_key, fallback) => fallback;

/**
 * The startup screen renders before the application's i18n provider exists, so it
 * builds the same runtime from the saved browser locale itself. Until that
 * resolves, or when it cannot, the English wording is shown.
 */
async function startupTranslator(): Promise<Translate> {
  const runtime = new I18nRuntime({
    applicationNamespace: 'app',
    defaultLocale: 'en-US',
  });
  runtime.registerApplicationNamespace('app', locales);
  const saved = globalThis.localStorage?.getItem(
    `nocobase.locale:${resolveAppBase()}`,
  );
  await runtime.init(saved ?? undefined);
  const t = runtime.getFixedT('app');
  return (key, fallback) => t(key, { defaultValue: fallback });
}

export function AppStartupError({ error }: AppStartupErrorProps): ReactElement {
  const [t, setT] = useState<Translate>(() => english);

  useEffect(() => {
    let active = true;
    startupTranslator()
      .then((translate) => {
        if (active) setT(() => translate);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const message =
    error instanceof Error
      ? error.message
      : t('startup.unknownError', 'Unknown startup error.');

  return (
    <main className='grid min-h-svh place-items-center px-6'>
      <section className='w-full max-w-lg space-y-4 text-center'>
        <h1 className='text-xl font-semibold'>
          {t('startup.title', 'Unable to start application')}
        </h1>
        <p className='text-sm text-muted-foreground'>{message}</p>
        <Button onClick={() => window.location.reload()}>
          {t('startup.retry', 'Retry')}
        </Button>
      </section>
    </main>
  );
}
