import { useTranslation } from '@nocobase/i18n/client';
import type { FormEvent, ReactElement, ReactNode } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';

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
  return (
    <div className='space-y-2'>
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        type={type}
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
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
          <SelectValue />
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

export interface CrmFormDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly children: ReactNode;
  readonly onSubmit: () => void | Promise<void>;
}

export function CrmFormDialog({
  open,
  onOpenChange,
  title,
  children,
  onSubmit,
}: CrmFormDialogProps): ReactElement {
  const { t } = useTranslation();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className='space-y-4'>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className='grid gap-4'>{children}</div>
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => onOpenChange(false)}
            >
              {t('crm.cancel')}
            </Button>
            <Button type='submit'>{t('crm.create')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
