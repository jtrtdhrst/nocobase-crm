import { useTranslation } from '@nocobase/i18n/client';
import { CircleAlert, Eye, Pencil } from 'lucide-react';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Alert, AlertDescription, AlertTitle } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import {
  Field,
  FieldDescription,
  FieldError,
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

/**
 * True once the dialog's submit was attempted: from then on a required field
 * that is still empty shows its validation message.
 */
const CrmFormValidationContext = createContext(false);

interface CrmFieldStateOptions {
  readonly name: string;
  readonly value: string;
  readonly required?: boolean;
  readonly hint?: string;
  /** A message from the field's own validation, distinct from the dialog's request error. */
  readonly error?: string | null;
}

interface CrmFieldState {
  /** The field's own message, shown under it; the request error stays in the dialog's alert. */
  readonly message: string | null;
  readonly invalid: boolean;
  readonly describedBy: string | undefined;
}

/** Shared label, hint, validation message and ARIA wiring of the CRM form fields. */
function useCrmFieldState({
  name,
  value,
  required,
  hint,
  error,
}: CrmFieldStateOptions): CrmFieldState {
  const { t } = useTranslation();
  const validationAttempted = useContext(CrmFormValidationContext);
  const missingRequired = Boolean(
    required && validationAttempted && !value.trim(),
  );
  const message = missingRequired ? t('crm.required') : (error ?? null);
  const describedBy =
    [hint ? `${name}-hint` : null, message ? `${name}-error` : null]
      .filter(Boolean)
      .join(' ') || undefined;
  return {
    message,
    invalid: Boolean(missingRequired || error),
    describedBy,
  };
}

interface CrmFieldFrameProps {
  readonly name: string;
  readonly label: string;
  readonly required?: boolean;
  readonly hint?: string;
  readonly message: string | null;
  readonly invalid: boolean;
  readonly children: ReactNode;
}

function CrmFieldFrame({
  name,
  label,
  required,
  hint,
  message,
  invalid,
  children,
}: CrmFieldFrameProps): ReactElement {
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={name}>
        {label}
        {required ? (
          <span aria-hidden='true' className='text-destructive'>
            *
          </span>
        ) : null}
      </FieldLabel>
      {children}
      {hint ? (
        <FieldDescription id={`${name}-hint`}>{hint}</FieldDescription>
      ) : null}
      {message ? <FieldError id={`${name}-error`}>{message}</FieldError> : null}
    </Field>
  );
}

export interface CrmTextFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
  readonly required?: boolean;
  readonly type?: string;
  readonly hint?: string;
  readonly autoComplete?: string;
  readonly disabled?: boolean;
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
  hint,
  autoComplete,
  disabled,
  error,
}: CrmTextFieldProps): ReactElement {
  const state = useCrmFieldState({ name, value, required, hint, error });
  return (
    <CrmFieldFrame
      name={name}
      label={label}
      required={required}
      hint={hint}
      message={state.message}
      invalid={state.invalid}
    >
      <Input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        disabled={disabled}
        aria-required={required || undefined}
        aria-invalid={state.invalid || undefined}
        aria-describedby={state.describedBy}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    </CrmFieldFrame>
  );
}

export interface CrmTextAreaFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
  readonly required?: boolean;
  readonly hint?: string;
  readonly rows?: number;
  readonly disabled?: boolean;
  /** A translated message shown under the field; also marks it invalid. */
  readonly error?: string | null;
}

export function CrmTextAreaField({
  label,
  name,
  value,
  onChange,
  onBlur,
  required,
  hint,
  rows = 3,
  disabled,
  error,
}: CrmTextAreaFieldProps): ReactElement {
  const state = useCrmFieldState({ name, value, required, hint, error });
  return (
    <CrmFieldFrame
      name={name}
      label={label}
      required={required}
      hint={hint}
      message={state.message}
      invalid={state.invalid}
    >
      <Textarea
        id={name}
        name={name}
        rows={rows}
        disabled={disabled}
        aria-required={required || undefined}
        aria-invalid={state.invalid || undefined}
        aria-describedby={state.describedBy}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    </CrmFieldFrame>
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
  readonly onBlur?: () => void;
  readonly options: readonly CrmOption[];
  readonly required?: boolean;
  readonly hint?: string;
  readonly disabled?: boolean;
  /** A translated message shown under the field; also marks it invalid. */
  readonly error?: string | null;
}

export function CrmSelectField({
  label,
  name,
  value,
  onChange,
  onBlur,
  options,
  required,
  hint,
  disabled,
  error,
}: CrmSelectFieldProps): ReactElement {
  const state = useCrmFieldState({ name, value, required, hint, error });
  return (
    <CrmFieldFrame
      name={name}
      label={label}
      required={required}
      hint={hint}
      message={state.message}
      invalid={state.invalid}
    >
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(typeof next === 'string' ? next : '')}
      >
        <SelectTrigger
          id={name}
          className='w-full'
          aria-required={required || undefined}
          aria-invalid={state.invalid || undefined}
          aria-describedby={state.describedBy}
          data-required-value={required ? value : undefined}
          onBlur={onBlur}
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
    </CrmFieldFrame>
  );
}

export interface CrmRowActionButtonsProps {
  readonly onView: () => void;
  readonly onEdit: () => void;
  readonly disabled?: boolean;
  readonly className?: string;
}

export function CrmRowActionButtons({
  onView,
  onEdit,
  disabled,
  className,
}: CrmRowActionButtonsProps): ReactElement {
  const { t } = useTranslation();
  return (
    <span
      role='group'
      aria-label={t('crm.actions')}
      className={`flex gap-1 ${className ?? ''}`}
    >
      <Button
        type='button'
        size='sm'
        variant='ghost'
        disabled={disabled}
        onClick={onView}
        aria-label={t('crm.view')}
        title={t('crm.view')}
      >
        <Eye className='size-4' aria-hidden='true' />
      </Button>
      <Button
        type='button'
        size='sm'
        variant='ghost'
        disabled={disabled}
        onClick={onEdit}
        aria-label={t('crm.edit')}
        title={t('crm.edit')}
      >
        <Pencil className='size-4' aria-hidden='true' />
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
  readonly description?: string;
  readonly fields: readonly CrmDetailField[];
  /** Extra sections below the fields, such as a history or a quick action. */
  readonly children?: ReactNode;
}

export function CrmDetailDialog({
  open,
  onOpenChange,
  title,
  description,
  fields,
  children,
}: CrmDetailDialogProps): ReactElement {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <dl className='grid gap-3'>
          {fields.map((field) => (
            <div key={field.label} className='grid grid-cols-[8rem_1fr] gap-2'>
              <dt className='text-sm text-muted-foreground'>{field.label}</dt>
              <dd className='text-sm whitespace-pre-line'>
                {field.value || '—'}
              </dd>
            </div>
          ))}
        </dl>
        {children}
        <DialogFooter>
          <Button
            type='button'
            variant='outline'
            onClick={() => onOpenChange(false)}
          >
            {t('crm.cancel')}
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
  /**
   * The request error the host keeps for the last submit. It stays in the
   * dialog, and in the same alert, until the host clears it after a new
   * attempt; editing a field never hides it.
   */
  readonly error?: string | null;
  /** The host's request is still running, on top of the dialog's own submit. */
  readonly pending?: boolean;
}

export function CrmFormDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  children,
  onSubmit,
  error,
  pending,
}: CrmFormDialogProps): ReactElement {
  const { t } = useTranslation();
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const busy = Boolean(pending || submitting);
  // The host's message wins; a failed submit it did not report is kept here so
  // the dialog never hides the failure.
  const shownError = error ?? submitError;

  // A request error is announced by its alert; move focus there so a keyboard
  // user hears it instead of staying on the submit button.
  useEffect(() => {
    if (shownError) errorRef.current?.focus();
  }, [shownError]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setValidationAttempted(true);
    const form = event.currentTarget;
    const firstInvalid = Array.from(
      form.querySelectorAll<HTMLElement>(
        '[aria-invalid="true"], [aria-required="true"]',
      ),
    ).find((field) => {
      if (field.getAttribute('aria-invalid') === 'true') return true;
      const value =
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement
          ? field.value
          : field.dataset.requiredValue;
      return !value?.trim();
    });
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    void (async () => {
      try {
        await onSubmit();
      } catch {
        // Never swallow a failed submit: a host that keeps its own message
        // passes it as `error`, and every other host still gets one here.
        setSubmitError(t('crm.failed'));
      } finally {
        setSubmitting(false);
      }
    })();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setValidationAttempted(false);
          setSubmitError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form
          onSubmit={submit}
          aria-busy={busy || undefined}
          className='space-y-4'
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          {shownError ? (
            <Alert
              ref={errorRef}
              tabIndex={-1}
              variant='destructive'
              data-slot='crm-form-error'
            >
              <CircleAlert aria-hidden='true' />
              <AlertTitle>
                {t('crm.requestFailedTitle', {
                  defaultValue: 'The request failed',
                })}
              </AlertTitle>
              <AlertDescription>{shownError}</AlertDescription>
            </Alert>
          ) : null}
          <CrmFormValidationContext.Provider value={validationAttempted}>
            <div className='grid gap-4'>{children}</div>
          </CrmFormValidationContext.Provider>
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => onOpenChange(false)}
            >
              {t('crm.cancel')}
            </Button>
            <PendingButton type='submit' busy={busy}>
              {submitLabel ?? t('crm.create')}
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
