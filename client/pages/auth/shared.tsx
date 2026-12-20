import { useTranslation } from '@nocobase/i18n/client';
import { Building2, ChartLine, CircleCheck } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';

import { LegalAiFirstLogo } from '#components/brand-logo';
import { BrandWatermark } from '#components/brand-watermark';
import { AuthSplitLayout } from '#extensions/nocobase-auth-split-layout/auth-split-layout';

import './auth-page.css';

export interface AuthPageProps {
  readonly className?: string;
  readonly title: ReactNode;
  readonly description: ReactNode;
  readonly children: ReactNode;
}

export function AuthPage({
  children,
  className,
  description,
  title,
}: AuthPageProps): ReactElement {
  const { t } = useTranslation();
  return (
    <AuthSplitLayout
      aside={<BrandPanel />}
      asideLabel={t('auth.about')}
      className={['auth-page', className].filter(Boolean).join(' ')}
      description={description}
      name={
        <LegalAiFirstLogo
          role='img'
          aria-label={t('app.title')}
          className='h-6 w-auto'
        />
      }
      title={title}
    >
      {children}
    </AuthSplitLayout>
  );
}

function BrandPanel(): ReactElement {
  const { t } = useTranslation();
  const features = [
    {
      description: t('auth.frontendDescription'),
      icon: Building2,
      id: 'workspace',
      title: t('auth.frontend'),
    },
    {
      description: t('auth.foundationDescription'),
      icon: ChartLine,
      id: 'pipeline',
      title: t('auth.foundation'),
    },
  ];

  return (
    <div className='auth-brand-panel relative flex h-full flex-col justify-between overflow-hidden p-10 text-white xl:p-14'>
      <BrandWatermark className='-top-8 right-0 w-96 text-white opacity-[0.035]' />
      <div className='relative w-full max-w-xl'>
        <div className='flex flex-wrap items-center justify-between gap-4'>
          <LegalAiFirstLogo
            aria-hidden='true'
            className='h-7 w-auto text-white'
          />
          <span className='rounded-full border border-white/15 px-3 py-1.5 text-[10px] font-semibold tracking-[0.18em] text-white/70 uppercase'>
            {t('auth.platform')}
          </span>
        </div>
        <h2 className='mt-16 max-w-lg text-4xl leading-[1.12] font-semibold tracking-tight text-balance xl:text-5xl'>
          {t('auth.marketingTitleFirst')}
          <br />
          <span className='text-(--auth-brand-highlight)'>
            {t('auth.marketingTitleSecond')}
          </span>
        </h2>
        <p className='mt-6 max-w-lg text-base leading-7 text-(--auth-brand-muted)'>
          {t('auth.marketingDescription')}
        </p>
        <div className='mt-14 grid gap-8 sm:grid-cols-2'>
          {features.map(({ description, icon: Icon, id, title }) => (
            <div className='flex gap-4' key={id}>
              <span className='grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-(--auth-brand-highlight)'>
                <Icon aria-hidden='true' className='size-5' />
              </span>
              <div>
                <p className='text-sm font-semibold'>{title}</p>
                <p className='mt-2 text-sm leading-6 text-(--auth-brand-muted)'>
                  {description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className='relative mt-14 flex items-center gap-3 border-t border-white/12 pt-6 text-sm text-(--auth-brand-muted)'>
        <CircleCheck aria-hidden='true' className='size-4 shrink-0 text-(--auth-brand-highlight)' />
        <span>{t('auth.marketingFooter')}</span>
      </div>
    </div>
  );
}
