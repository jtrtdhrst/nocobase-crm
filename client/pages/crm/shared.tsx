import { useTranslation } from '@nocobase/i18n/client';
import { Eye, Pencil } from 'lucide-react';
import {
  createContext,
  useContext,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { PendingButton } from '#components/pending-button';
import { Button } from '#components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import { Input } from '#components/ui/input';
import { Label } from '#components/ui/label';
import { Textarea } from '#components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';

const CrmFormValidationContext = createContext(false);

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
    <div className='space-y-2'>
      <Label htmlFor={name}>
        {label}
        {required ? (
          <span aria-hidden='true' className='text-destructive'>
            *
          </span>
        ) : null}
      </Label>
      <Input
        id={name}
        name={name}
        type={type}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={error ? `${name}-error` : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
      {missingRequired ? (
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.required')}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${name}-error`}
          className='text-sm text-destructive'
          role='alert'
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface CrmTextAreaFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: string;
  readonly rows?: number;
}

export function CrmTextAreaField({
  label,
  name,
  value,
  onChange,
  hint,
  rows = 3,
}: CrmTextAreaFieldProps): ReactElement {
  return (
    <div className='space-y-2'>
      <Label htmlFor={name}>{label}</Label>
      <Textarea
        id={name}
        name={name}
        rows={rows}
        aria-describedby={hint ? `${name}-hint` : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? (
        <p id={`${name}-hint`} className='text-xs text-muted-foreground'>
          {hint}
        </p>
      ) : null}
    </div>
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
  /** A translated note under the control: why it is disabled, or that there is nothing to choose. */
  readonly hint?: string;
  readonly disabled?: boolean;
  /** Offer a translated choice that clears this optional field. */
  readonly allowClear?: boolean;
  readonly clearLabel?: string;
}

const EMPTY_SELECT_VALUE = '__crm_empty_selection__';

export function CrmSelectField({
  label,
  name,
  value,
  onChange,
  options,
  required,
  hint,
  disabled,
  allowClear,
  clearLabel,
}: CrmSelectFieldProps): ReactElement {
  const { t } = useTranslation();
  const validationAttempted = useContext(CrmFormValidationContext);
  const missingRequired = Boolean(required && validationAttempted && !value);
  return (
    <div className='space-y-2'>
      <Label htmlFor={name}>
        {label}
        {required ? (
          <span aria-hidden='true' className='text-destructive'>
            *
          </span>
        ) : null}
      </Label>
      <Select
        value={allowClear && !value ? EMPTY_SELECT_VALUE : value}
        onValueChange={(next) =>
          onChange(
            next === EMPTY_SELECT_VALUE
              ? ''
              : typeof next === 'string'
                ? next
                : '',
          )
        }
        disabled={disabled}
      >
        <SelectTrigger
          id={name}
          aria-required={required || undefined}
          aria-invalid={missingRequired || undefined}
          aria-describedby={hint ? `${name}-hint` : undefined}
          data-required-value={required ? value : undefined}
        >
          <SelectValue>
            {(selected: unknown) =>
              options.find((option) => option.value === selected)?.label ??
              (selected === EMPTY_SELECT_VALUE ? (clearLabel ?? '') : '')
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {allowClear ? (
            <SelectItem value={EMPTY_SELECT_VALUE}>{clearLabel}</SelectItem>
          ) : null}
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint ? (
        <p id={`${name}-hint`} className='text-xs text-muted-foreground'>
          {hint}
        </p>
      ) : null}
      {missingRequired ? (
        <p className='text-sm text-destructive' role='alert'>
          {t('crm.required')}
        </p>
      ) : null}
    </div>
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
    <span className='flex gap-1'>
      <Button
        type='button'
        size='sm'
        variant='ghost'
        onClick={onView}
        aria-label={t('crm.view')}
        title={t('crm.view')}
      >
        <Eye className='size-4' />
      </Button>
      <Button
        type='button'
        size='sm'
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
  /** Text, or a control such as a status badge that keeps the value's own semantics. */
  readonly value: ReactNode;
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
  /** The save is in flight: the submit control reports it and both buttons wait. */
  readonly submitting?: boolean;
}

export function CrmFormDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  children,
  onSubmit,
  submitting,
}: CrmFormDialogProps): ReactElement {
  const { t } = useTranslation();
  const [validationAttempted, setValidationAttempted] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setValidationAttempted(true);
    const form = event.currentTarget;
    const invalid = Array.from(
      form.querySelectorAll<HTMLElement>('[aria-required="true"]'),
    ).some((field) => {
      const value =
        field instanceof HTMLInputElement
          ? field.value
          : field.dataset.requiredValue;
      return !value?.trim();
    });
    if (invalid) return;
    void onSubmit();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // The save owns the dialog until it settles.
        if (!next && submitting) return;
        if (!next) setValidationAttempted(false);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className='space-y-4'>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <CrmFormValidationContext.Provider value={validationAttempted}>
            <div className='grid gap-4'>{children}</div>
          </CrmFormValidationContext.Provider>
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t('crm.cancel')}
            </Button>
            <PendingButton busy={Boolean(submitting)} type='submit'>
              {submitLabel ?? t('crm.create')}
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
