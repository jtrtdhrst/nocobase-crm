import type { LocaleLoaders } from '@nocobase/i18n';

const locales: LocaleLoaders = {
  'en-US': () => import('./en-US.js'),
  'pl-PL': () => import('./pl-PL.js'),
};

export default locales;
