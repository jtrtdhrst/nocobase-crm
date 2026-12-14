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
import { Button } from '#components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import { FieldError } from '#components/ui/field';
import { Input } from '#components/ui/input';
import { Label } from '#components/ui/label';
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
  readonly required?: boolean;
  readonly type?: string;
}

export function CrmTextField({
  label,
  name,
  value,
  onChange,
  required,
  type = 'text',
}: CrmTextFieldProps): ReactElement {
  const { t } = useTranslation();
  const submitAttempted = useContext(CrmFormValidationContext);
  const valid = !required || value !== '';
  const errorId = `${name}-error`;
  const showError = submitAttempted && !valid;
  return (
    <div className='space-y-2'>
      <Label htmlFor={name}>
        {label}
        {required ? (
          <span aria-hidden='true' className='text-destructive'>
            {' '}
            *
          </span>
        ) : null}
      </Label>
      <Input
        id={name}
        name={name}
        type={type}
        aria-required={required || undefined}
        aria-invalid={showError || undefined}
        aria-describedby={showError ? errorId : undefined}
        data-crm-required={required ? 'true' : undefined}
        data-crm-valid={required ? (valid ? 'true' : 'false') : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {showError ? (
        <FieldError id={errorId}>{t('crm.validation.required')}</FieldError>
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
}

export function CrmSelectField({
  label,
  name,
  value,
  onChange,
  options,
}: CrmSelectFieldProps): ReactElement {
  return (
    <div className='space-y-2'>
      <Label htmlFor={name}>{label}</Label>
      <Select
        value={value || undefined}
        onValueChange={(next) => onChange(typeof next === 'string' ? next : '')}
      >
        <SelectTrigger id={name}>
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
    </div>
  );
}

export interface CrmRowActionButtonsProps {
  readonly onView: () => void;
  readonly onEdit: () => void;
}

export function CrmRowActionButtons({ onView, onEdit }: CrmRowActionButtonsProps): ReactElement {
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
  readonly value: string;
}

export interface CrmDetailDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly fields: readonly CrmDetailField[];
}

export function CrmDetailDialog({
  open,
  onOpenChange,
  title,
  fields,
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
              <dd className='text-sm'>{field.value || '—'}</dd>
            </div>
          ))}
        </dl>
        <DialogFooter>
          <Button type='button' variant='outline' onClick={() => onOpenChange(false)}>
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
}

export function CrmFormDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  children,
  onSubmit,
}: CrmFormDialogProps): ReactElement {
  const { t } = useTranslation();
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const changeOpen = (next: boolean): void => {
    if (!next) {
      setSubmitAttempted(false);
    }
    onOpenChange(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setSubmitAttempted(true);
    const invalidField = event.currentTarget.querySelector<HTMLElement>(
      '[data-crm-required="true"][data-crm-valid="false"]',
    );
    if (invalidField) {
      invalidField.focus();
      return;
    }
    setSubmitAttempted(false);
    void onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent>
        <form onSubmit={submit} className='space-y-4'>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <CrmFormValidationContext.Provider value={submitAttempted}>
            <div className='grid gap-4'>{children}</div>
          </CrmFormValidationContext.Provider>
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => changeOpen(false)}
            >
              {t('crm.cancel')}
            </Button>
            <Button type='submit'>{submitLabel ?? t('crm.create')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
