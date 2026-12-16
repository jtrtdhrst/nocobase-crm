import { useTranslation } from '@nocobase/i18n/client';
import type { ReactElement } from 'react';
import { Link } from 'react-router';

import { NocoCrmLogo } from '#components/brand-logo';
import {
  BRAND_MARK_PATH,
  BRAND_MARK_TRANSLATE,
  BRAND_MARK_VIEW_BOX,
} from '#components/brand-mark-geometry';

export interface AppBrandProps {
  readonly compact?: boolean;
  readonly small?: boolean;
}

export function AppBrand(inputProps: AppBrandProps): ReactElement {
  const { t } = useTranslation();
  const { compact = false, small = false } = inputProps;

  return (
    <Link
      aria-label={t('navigation.brandHome', { defaultValue: 'NocoCRM home' })}
      className='flex min-w-0 items-center text-foreground'
      to='/'
    >
      {compact ? (
        <svg
          aria-hidden='true'
          className='h-6 w-auto shrink-0'
          fill='currentColor'
          viewBox={BRAND_MARK_VIEW_BOX}
        >
          <path transform={BRAND_MARK_TRANSLATE} d={BRAND_MARK_PATH} />
        </svg>
      ) : (
        <NocoCrmLogo
          aria-hidden='true'
          className={`${small ? 'h-4 sm:h-5' : 'h-5'} w-auto max-w-full min-w-0`}
        />
      )}
    </Link>
  );
}
