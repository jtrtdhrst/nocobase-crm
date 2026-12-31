import { useAppLocale } from '@nocobase/app-plugin-i18n/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useTheme } from 'next-themes';
import { useId, type ReactElement, type ReactNode } from 'react';

import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { StatusBadge } from '#components/status-badge';
import { buttonVariants } from '#components/ui/button';
import { Card, CardContent } from '#components/ui/card';
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '#components/ui/field';
import { RadioGroup, RadioGroupItem } from '#components/ui/radio-group';

import { useLocaleChange } from '../../layouts/components/use-locale-change.js';
import { useThemePreset } from '../../theme/theme-context.js';
import { themePresets, type ThemePresetId } from '../../theme/theme-presets.js';

const COLOR_MODES = ['light', 'dark', 'system'] as const;

/**
 * Language and appearance: the same preferences as the account menu's Language and Theme shortcuts, so a change in one
 * shows in the other. They belong to this browser and person; no permission applies.
 */
export default function AppearancePage(): ReactElement {
  const { t } = useTranslation();
  const { locale, locales, switching } = useAppLocale();
  const handleLocaleChange = useLocaleChange();
  const { theme, setTheme } = useTheme();
  const { preset, setPreset } = useThemePreset();

  return (
    <PageContainer>
      <PageHeader
        title={t('settings.personal.appearance.title')}
        description={t('settings.personal.appearance.description')}
      />
      <Card>
        <CardContent>
          <FieldGroup>
            {locales.length > 1 ? (
              <Choices
                legend={t('actions.language', { defaultValue: 'Language' })}
                value={locale}
                disabled={switching}
                onChange={handleLocaleChange}
                options={locales.map((definition) => ({
                  value: definition.locale,
                  label: definition.label,
                }))}
              />
            ) : null}
            <Choices
              legend={t('appearance.mode', { defaultValue: 'Color mode' })}
              value={theme ?? 'system'}
              onChange={(value) => setTheme(value)}
              options={COLOR_MODES.map((mode) => ({
                value: mode,
                label: t('appearance.' + mode, {
                  defaultValue: mode[0].toUpperCase() + mode.slice(1),
                }),
              }))}
            />
            <Choices
              legend={t('appearance.preset', { defaultValue: 'Theme' })}
              value={preset}
              onChange={(value) => {
                const selected = themePresets.find((item) => item.id === value);
                if (selected) setPreset(selected.id);
              }}
              options={themePresets.map((item) => ({
                value: item.id,
                label: t(item.labelKey, {
                  defaultValue:
                    item.id.charAt(0).toUpperCase() + item.id.slice(1),
                }),
              }))}
            />
            <AppearancePreview preset={preset} />
          </FieldGroup>
        </CardContent>
      </Card>
    </PageContainer>
  );
}

/**
 * A small sample of the page in the chosen preset. It sits in `.theme-preview`, which the theme files define for both
 * colour modes, so switching a preference shows the density and colours it applies without leaving the page.
 */
function AppearancePreview({
  preset,
}: {
  readonly preset: ThemePresetId;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <FieldSet>
      <FieldLegend variant='label'>
        {t('appearance.preview', { defaultValue: 'Preview' })}
      </FieldLegend>
      <div
        aria-hidden='true'
        data-theme={preset}
        className='theme-preview space-y-3 rounded-xl border bg-background p-4 text-foreground'
      >
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div className='space-y-1'>
            <p className='font-heading text-sm font-semibold'>
              {t('appearance.previewTitle', {
                defaultValue: 'A page with this theme',
              })}
            </p>
            <p className='text-xs text-muted-foreground'>
              {t('appearance.previewHint', {
                defaultValue: 'Text, surfaces and controls at this density.',
              })}
            </p>
          </div>
          <StatusBadge tone='info'>
            {t('appearance.previewBadge', { defaultValue: 'In progress' })}
          </StatusBadge>
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <span className={buttonVariants({ size: 'sm' })}>
            {t('appearance.previewPrimary', { defaultValue: 'Save' })}
          </span>
          <span className={buttonVariants({ size: 'sm', variant: 'outline' })}>
            {t('appearance.previewSecondary', { defaultValue: 'Cancel' })}
          </span>
          <span className='rounded-md border bg-card px-3 py-1.5 text-xs text-card-foreground'>
            {t('appearance.previewCard', { defaultValue: 'A record' })}
          </span>
        </div>
      </div>
    </FieldSet>
  );
}

interface ChoicesProps {
  readonly legend: ReactNode;
  readonly value: string;
  readonly disabled?: boolean;
  readonly onChange: (value: string) => void;
  readonly options: readonly { value: string; label: ReactNode }[];
}

function Choices({
  legend,
  value,
  disabled,
  onChange,
  options,
}: ChoicesProps): ReactElement {
  const id = useId();
  return (
    <FieldSet>
      <FieldLegend variant='label'>{legend}</FieldLegend>
      <RadioGroup
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        className='flex flex-wrap gap-x-6 gap-y-2'
      >
        {options.map((option) => (
          <Field key={option.value} orientation='horizontal' className='w-auto'>
            <RadioGroupItem value={option.value} id={`${id}-${option.value}`} />
            <FieldLabel
              htmlFor={`${id}-${option.value}`}
              className='font-normal'
            >
              {option.label}
            </FieldLabel>
          </Field>
        ))}
      </RadioGroup>
    </FieldSet>
  );
}
