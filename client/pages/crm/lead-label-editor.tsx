import { useTranslation } from '@nocobase/i18n/client';
import { Plus, X } from 'lucide-react';
import { useId, useState, type ReactElement } from 'react';
import { Button } from '#components/ui/button';
import { Field, FieldDescription, FieldLabel } from '#components/ui/field';
import { Input } from '#components/ui/input';
import { StatusBadge } from '#components/status-badge';
import { leadLabelTone } from './lead-utils.js';

interface LeadLabelEditorProps {
  readonly labels: readonly string[];
  readonly onChange: (labels: string[]) => void;
  readonly draftValue: string;
  readonly onDraftValueChange: (value: string) => void;
  readonly disabled?: boolean;
  readonly hideLabel?: boolean;
}

export function LeadLabelEditor({
  labels,
  onChange,
  draftValue,
  onDraftValueChange,
  disabled = false,
  hideLabel = false,
}: LeadLabelEditorProps): ReactElement {
  const { t } = useTranslation();
  const inputId = useId();
  const [error, setError] = useState<string | null>(null);

  const addLabel = (): void => {
    const enteredLabels = draftValue
      .split(',')
      .map((label) => label.trim())
      .filter(Boolean);
    if (enteredLabels.length === 0) return;
    if (enteredLabels.some((label) => label.length > 64)) {
      setError(t('crm.leads.labelTooLong'));
      return;
    }
    const next = [...labels];
    for (const label of enteredLabels) {
      if (
        next.some(
          (current) =>
            current.toLocaleLowerCase() === label.toLocaleLowerCase(),
        )
      )
        continue;
      next.push(label);
    }
    if (next.length > 20) {
      setError(t('crm.leads.tooManyLabels'));
      return;
    }
    onChange(next);
    onDraftValueChange('');
    setError(null);
  };

  return (
    <Field>
      <FieldLabel
        className={hideLabel ? 'sr-only' : undefined}
        htmlFor={inputId}
      >
        {t('crm.leads.labels')}
      </FieldLabel>
      <div className='flex min-w-0 gap-2'>
        <Input
          id={inputId}
          value={draftValue}
          placeholder={t('crm.leads.labelsPlaceholder')}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          onChange={(event) => {
            onDraftValueChange(event.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              addLabel();
            }
          }}
        />
        <Button
          type='button'
          variant='outline'
          disabled={disabled || !draftValue.trim()}
          onClick={addLabel}
        >
          <Plus data-icon='inline-start' aria-hidden='true' />
          {t('crm.leads.addLabel')}
        </Button>
      </div>
      <FieldDescription>{t('crm.leads.labelsHint')}</FieldDescription>
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : null}
      {labels.length > 0 ? (
        <ul className='flex flex-wrap gap-2'>
          {labels.map((label) => (
            <li
              key={label}
              className='inline-flex min-w-0 items-center gap-1 rounded-full bg-muted px-1.5 py-0.5'
            >
              <StatusBadge
                tone={leadLabelTone(label)}
                className='max-w-48 truncate'
                title={label}
              >
                {label}
              </StatusBadge>
              <Button
                type='button'
                size='icon'
                variant='ghost'
                className='size-6 shrink-0'
                disabled={disabled}
                aria-label={t('crm.leads.removeLabel', { label })}
                title={t('crm.leads.removeLabel', { label })}
                onClick={() => {
                  onChange(labels.filter((current) => current !== label));
                  setError(null);
                }}
              >
                <X className='size-3.5' aria-hidden='true' />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </Field>
  );
}
