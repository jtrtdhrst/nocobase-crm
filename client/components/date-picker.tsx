import { useTranslation } from '@nocobase/i18n/client';
import { enUS, zhCN } from 'date-fns/locale';
import { CalendarIcon } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { Calendar } from '#components/ui/calendar';
import { Button } from '#components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#components/ui/popover';

export interface DatePickerProps {
  readonly id: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder: string;
  readonly clearLabel: string;
  readonly disabled?: boolean;
  readonly invalid?: boolean;
}

function dateKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return dateKey(date) === value ? date : undefined;
}

export function DatePicker({
  id,
  value,
  onChange,
  placeholder,
  clearLabel,
  disabled = false,
  invalid = false,
}: DatePickerProps): ReactElement {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const selected = parseDate(value);
  const locale = i18n.language.startsWith('zh') ? zhCN : enUS;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type='button'
            variant='outline'
            disabled={disabled}
            aria-haspopup='dialog'
            aria-expanded={open}
            aria-invalid={invalid}
            className='w-full justify-start text-left font-normal'
          />
        }
      >
        <CalendarIcon data-icon='inline-start' />
        {selected
          ? new Intl.DateTimeFormat(i18n.language, {
              dateStyle: 'medium',
            }).format(selected)
          : placeholder}
      </PopoverTrigger>
      <PopoverContent align='start' className='w-auto p-0'>
        <Calendar
          mode='single'
          locale={locale}
          selected={selected}
          onSelect={(date) => {
            onChange(date ? dateKey(date) : '');
            if (date) setOpen(false);
          }}
        />
        {selected ? (
          <div className='border-t p-2'>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              {clearLabel}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
