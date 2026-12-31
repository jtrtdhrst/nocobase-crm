import { useTranslation } from '@nocobase/i18n/client';
import { CircleAlert, Eye, Pencil } from 'lucide-react';
import {
  createContext,
  useContext,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cn } from 'cn';
import { Alert, AlertDescription, AlertTitle } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '#components/ui/field';
import { Input } from '#components/ui/input';
import { PendingButton } from '#components/pending-button';
import { Textarea } from '#components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';

const CrmFormValidationContext = createContext(false);

/** The `*` after a required field's label; the control carries `aria-required`. */
function RequiredMark(): ReactElement {
  return (
    <span aria-hidden='true' className='text-destructive'>
      *
    </span>
  );
}

/** The ids a control's `aria-describedby` points at: its hint, required and error messages. */
function describedBy(
  name: string,
  {
    hint,
    required,
    error,
  }: { hint?: string; required?: boolean; error?: string | null },
): string | undefined {
  const ids = [
    hint ? `${name}-hint` : undefined,
    required ? `${name}-required` : undefined,
    error ? `${name}-error` : undefined,
  ].filter(Boolean);
  return ids.length ? ids.join(' ') : undefined;
}

export interface CrmTextFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
  readonly required?: boolean;
  readonly type?: string;
  /** A translated message shown under the field; also marks it invalid. */
  readonly error?: string | null;
}

export function CrmTextField({
  label,
  name,
  value,
  onChange,
  onBlur,
  required,
  type = 'text',
  error,
}: CrmTextFieldProps): ReactElement {
  const { t } = useTranslation();
  const validationAttempted = useContext(CrmFormValidationContext);
  const missingRequired = Boolean(
    required && validationAttempted && !value.trim(),
  );
  const invalid = missingRequired || Boolean(error);
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={name}>
        {label}
        {required ? <RequiredMark /> : null}
      </FieldLabel>
      <Input
        id={name}
        name={name}
        type={type}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy(name, {
          required: missingRequired,
          error,
        })}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
      {missingRequired ? (
        <FieldError id={`${name}-required`}>{t('crm.required')}</FieldError>
      ) : null}
      {error ? <FieldError id={`${name}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

export interface CrmTextAreaFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: string;
  readonly rows?: number;
  readonly required?: boolean;
  readonly error?: string | null;
}

export function CrmTextAreaField({
  label,
  name,
  value,
  onChange,
  hint,
  rows = 3,
  required,
  error,
}: CrmTextAreaFieldProps): ReactElement {
  const { t } = useTranslation();
  const validationAttempted = useContext(CrmFormValidationContext);
  const missingRequired = Boolean(
    required && validationAttempted && !value.trim(),
  );
  const invalid = missingRequired || Boolean(error);
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={name}>
        {label}
        {required ? <RequiredMark /> : null}
      </FieldLabel>
      <Textarea
        id={name}
        name={name}
        rows={rows}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy(name, {
          hint,
          required: missingRequired,
          error,
        })}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? (
        <FieldDescription id={`${name}-hint`}>{hint}</FieldDescription>
      ) : null}
      {missingRequired ? (
        <FieldError id={`${name}-required`}>{t('crm.required')}</FieldError>
      ) : null}
      {error ? <FieldError id={`${name}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

export interface CrmOption {
  readonly value: string;
  readonly label: string;
}

export interface CrmSelectFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly CrmOption[];
  readonly required?: boolean;
  readonly error?: string | null;
}

export function CrmSelectField({
  label,
  name,
  value,
  onChange,
  options,
  required,
  error,
}: CrmSelectFieldProps): ReactElement {
  const { t } = useTranslation();
  const validationAttempted = useContext(CrmFormValidationContext);
  const missingRequired = Boolean(required && validationAttempted && !value);
  const invalid = missingRequired || Boolean(error);
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={name}>
        {label}
        {required ? <RequiredMark /> : null}
      </FieldLabel>
      <Select
        value={value}
        onValueChange={(next) => onChange(typeof next === 'string' ? next : '')}
      >
        <SelectTrigger
          id={name}
          aria-required={required || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy(name, {
            required: missingRequired,
            error,
          })}
          data-required-value={required ? value : undefined}
        >
          <SelectValue>
            {(selected: unknown) =>
              options.find((option) => option.value === selected)?.label ?? ''
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {missingRequired ? (
        <FieldError id={`${name}-required`}>{t('crm.required')}</FieldError>
      ) : null}
      {error ? <FieldError id={`${name}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

export interface CrmRowActionButtonsProps {
  readonly onView: () => void;
  readonly onEdit: () => void;
}

export function CrmRowActionButtons({
  onView,
  onEdit,
}: CrmRowActionButtonsProps): ReactElement {
  const { t } = useTranslation();
  return (
    <span
      role='group'
      aria-label={t('crm.actions')}
      className='flex items-center gap-1'
    >
      <Button
        type='button'
        size='icon-sm'
        variant='ghost'
        onClick={onView}
        aria-label={t('crm.view')}
        title={t('crm.view')}
      >
        <Eye className='size-4' />
      </Button>
      <Button
        type='button'
        size='icon-sm'
        variant='ghost'
        onClick={onEdit}
        aria-label={t('crm.edit')}
        title={t('crm.edit')}
      >
        <Pencil className='size-4' />
      </Button>
    </span>
  );
}

export interface CrmDetailField {
  readonly label: string;
  readonly value: string;
}

export interface CrmDetailDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly fields: readonly CrmDetailField[];
  /** Extra sections below the fields, such as a history or a quick action. */
  readonly children?: ReactNode;
}

export function CrmDetailDialog({
  open,
  onOpenChange,
  title,
  fields,
  children,
}: CrmDetailDialogProps): ReactElement {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <dl className='grid gap-3'>
          {(() => {
            // A label may repeat; its occurrence number is then the identity.
            const occurrences = new Map<string, number>();
            return fields.map((field) => {
              const occurrence = (occurrences.get(field.label) ?? 0) + 1;
              occurrences.set(field.label, occurrence);
              return (
                <div
                  key={`${field.label}-${occurrence}`}
                  className='grid gap-0.5 sm:grid-cols-[minmax(7rem,10rem)_1fr] sm:items-baseline sm:gap-3'
                >
                  <dt className='text-sm text-muted-foreground'>
                    {field.label}
                  </dt>
                  <dd
                    className={cn(
                      'text-sm break-words whitespace-pre-line',
                      !field.value && 'text-muted-foreground',
                    )}
                  >
                    {field.value || '—'}
                  </dd>
                </div>
              );
            });
          })()}
        </dl>
        {children}
        <DialogFooter>
          <Button
            type='button'
            variant='outline'
            onClick={() => onOpenChange(false)}
          >
            {t('actions.close', { defaultValue: 'Close' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface CrmFormDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly submitLabel?: string;
  readonly children: ReactNode;
  readonly onSubmit: () => void | Promise<void>;
  /** The request is running: the submit action says so and cannot run twice. */
  readonly submitting?: boolean;
  /** Trusted application copy for a failed request, shown above the fields. */
  readonly error?: ReactNode;
}

export function CrmFormDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  children,
  onSubmit,
  submitting = false,
  error,
}: CrmFormDialogProps): ReactElement {
  const { t } = useTranslation();
  const [validationAttempted, setValidationAttempted] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Enter in a field submits the form even while the button is disabled.
    if (submitting) return;
    setValidationAttempted(true);
    const form = event.currentTarget;
    const requiredFields = Array.from(
      form.querySelectorAll<HTMLElement>('[aria-required="true"]'),
    ).filter(
      (field) =>
        !field.matches(
          ':disabled, [aria-disabled="true"], [hidden], [aria-hidden="true"]',
        ),
    );
    const isMissing = (field: HTMLElement): boolean => {
      const value =
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement ||
        field instanceof HTMLSelectElement
          ? field.value
          : field.dataset.requiredValue;
      return !value?.trim();
    };
    const firstMissing = requiredFields.find(isMissing);
    if (firstMissing) {
      firstMissing.focus();
      return;
    }
    void onSubmit();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setValidationAttempted(false);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className='space-y-4' noValidate>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          {error ? (
            <Alert variant='destructive'>
              <CircleAlert aria-hidden='true' />
              <AlertTitle>
                {t('crm.actionFailedTitle', {
                  defaultValue: 'Could not complete the action',
                })}
              </AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <CrmFormValidationContext.Provider value={validationAttempted}>
            <FieldGroup>{children}</FieldGroup>
          </CrmFormValidationContext.Provider>
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => onOpenChange(false)}
            >
              {t('crm.cancel')}
            </Button>
            <PendingButton type='submit' busy={submitting}>
              {submitLabel ?? t('crm.create')}
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
