import { useTranslation } from '@nocobase/i18n/client';
import type { ReactElement } from 'react';
import { Link } from 'react-router';

import { LegalAiFirstLogo } from '#components/brand-logo';

export interface AppBrandProps {
  readonly compact?: boolean;
  readonly small?: boolean;
}

export function AppBrand(inputProps: AppBrandProps): ReactElement {
  const { t } = useTranslation();
  const { compact = false, small = false } = inputProps;

  return (
    <Link
      aria-label={t('navigation.brandHome', { defaultValue: 'Legal AI First home' })}
      className='flex min-w-0 items-center text-foreground'
      to='/'
    >
      {compact ? (
        <span
          aria-hidden='true'
          className='grid size-7 shrink-0 place-items-center rounded-lg bg-primary text-[10px] font-bold tracking-tight text-primary-foreground'
        >
          LA
        </span>
      ) : (
        <LegalAiFirstLogo
          aria-hidden='true'
          className={`${small ? 'text-sm sm:text-base' : 'text-base'} max-w-full min-w-0`}
        />
      )}
    </Link>
  );
}
