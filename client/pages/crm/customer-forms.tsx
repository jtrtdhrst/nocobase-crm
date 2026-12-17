import { useApiClient } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { useState, type ReactElement } from 'react';
import { DatePicker } from '#components/date-picker';
import {
  FileUploadField,
  type FileRecord,
} from '#extensions/nocobase-file-component-ui/index';
import { Button } from '#components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import { Label } from '#components/ui/label';
import { Textarea } from '#components/ui/textarea';
import { CrmFormDialog, CrmSelectField, CrmTextField } from './shared.js';
import {
  createCustomerMatter,
  createCustomerNote,
  uploadCustomerAttachment,
  type Customer360,
  type CustomerKind,
  type CustomerMatter,
  type CustomerNoteKind,
} from './customer-model.js';

const pad = (value: number): string => String(value).padStart(2, '0');

const today = (): string => {
  const date = new Date();
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const nowTime = (): string => {
  const date = new Date();
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const dateFrom = (value: string): Date | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

const dateTo = (value: Date | undefined): string =>
  value
    ? `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
    : '';

export interface NoteDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly customer: Customer360['customer'];
  readonly matters: readonly CustomerMatter[];
  readonly onSaved: () => Promise<void>;
}

export function NoteDialog({
  open,
  onOpenChange,
  customer,
  matters,
  onSaved,
}: NoteDialogProps): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [kind, setKind] = useState<CustomerNoteKind>('note');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [date, setDate] = useState(today());
  const [time, setTime] = useState(nowTime());
  const [direction, setDirection] = useState<'inbound' | 'outbound'>('inbound');
  const [address, setAddress] = useState('');
  const [contactId, setContactId] = useState('');
  const [matterId, setMatterId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reset = (): void => {
    setKind('note');
    setTitle('');
    setBody('');
    setDate(today());
    setTime(nowTime());
    setDirection('inbound');
    setAddress('');
    setContactId('');
    setMatterId('');
    setError(null);
  };

  const submit = async (): Promise<void> => {
    if (!title.trim()) {
      setError(t('crm.customers.form.titleRequired'));
      return;
    }
    if (!date || !time) {
      setError(t('crm.customers.form.timeRequired'));
      return;
    }
    if (kind === 'email' && !address.trim()) {
      setError(t('crm.customers.form.addressRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createCustomerNote(api, customer.kind, customer.id, {
        kind,
        title: title.trim(),
        ...(body.trim() ? { body: body.trim() } : {}),
        occurredAt: new Date(`${date}T${time}`).toISOString(),
        ...(kind === 'email' ? { direction, address: address.trim() } : {}),
        ...(contactId ? { contactId } : {}),
        ...(matterId ? { matterId } : {}),
      });
      reset();
      onOpenChange(false);
      await onSaved();
    } catch {
      setError(t('crm.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <CrmFormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
      title={t('crm.customers.addNote')}
      submitLabel={saving ? t('crm.customers.saving') : t('crm.create')}
      onSubmit={submit}
    >
      <CrmSelectField
        label={t('crm.customers.form.kind')}
        name='customer-note-kind'
        value={kind}
        onChange={(value) => setKind(value as CustomerNoteKind)}
        options={[
          { value: 'note', label: t('crm.customers.kinds.note') },
          { value: 'decision', label: t('crm.customers.kinds.decision') },
          { value: 'arrangement', label: t('crm.customers.kinds.arrangement') },
          { value: 'meeting', label: t('crm.customers.kinds.meeting') },
          { value: 'email', label: t('crm.customers.kinds.email') },
        ]}
      />
      <CrmTextField
        label={t('crm.customers.form.title')}
        name='customer-note-title'
        value={title}
        onChange={setTitle}
        required
      />
      <div className='space-y-2'>
        <Label htmlFor='customer-note-body'>
          {t('crm.customers.form.body')}
        </Label>
        <Textarea
          id='customer-note-body'
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </div>
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='space-y-2'>
          <Label htmlFor='customer-note-date'>
            {t('crm.customers.form.date')}
          </Label>
          <DatePicker
            id='customer-note-date'
            value={dateFrom(date)}
            onChange={(value) => setDate(dateTo(value))}
          />
        </div>
        <CrmTextField
          label={t('crm.customers.form.time')}
          name='customer-note-time'
          type='time'
          value={time}
          onChange={setTime}
        />
      </div>
      {kind === 'email' ? (
        <>
          <CrmSelectField
            label={t('crm.customers.form.direction')}
            name='customer-note-direction'
            value={direction}
            onChange={(value) =>
              setDirection(value === 'outbound' ? 'outbound' : 'inbound')
            }
            options={[
              {
                value: 'inbound',
                label: t('crm.customers.directions.inbound'),
              },
              {
                value: 'outbound',
                label: t('crm.customers.directions.outbound'),
              },
            ]}
          />
          <CrmTextField
            label={t('crm.customers.form.address')}
            name='customer-note-address'
            type='email'
            value={address}
            onChange={setAddress}
            required
          />
        </>
      ) : null}
      {customer.kind === 'company' && customer.contacts.length > 0 ? (
        <CrmSelectField
          label={t('crm.customers.form.contact')}
          name='customer-note-contact'
          value={contactId}
          onChange={setContactId}
          options={[
            { value: '', label: t('crm.customers.form.noContact') },
            ...customer.contacts.map((contact) => ({
              value: contact.id,
              label: [contact.firstName, contact.lastName]
                .filter(Boolean)
                .join(' '),
            })),
          ]}
        />
      ) : null}
      {matters.length > 0 ? (
        <CrmSelectField
          label={t('crm.customers.form.matter')}
          name='customer-note-matter'
          value={matterId}
          onChange={setMatterId}
          options={[
            { value: '', label: t('crm.customers.form.noMatter') },
            ...matters.map((matter) => ({
              value: matter.id,
              label: matter.title ?? matter.id,
            })),
          ]}
        />
      ) : null}
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : null}
    </CrmFormDialog>
  );
}

export interface MatterDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly customer: Customer360['customer'];
  readonly onSaved: () => Promise<void>;
}

export function MatterDialog({
  open,
  onOpenChange,
  customer,
  onSaved,
}: MatterDialogProps): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState('');
  const [status, setStatus] = useState<'open' | 'pending' | 'closed'>('open');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reset = (): void => {
    setTitle('');
    setReference('');
    setStatus('open');
    setDescription('');
    setError(null);
  };

  const submit = async (): Promise<void> => {
    if (!title.trim()) {
      setError(t('crm.customers.form.titleRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createCustomerMatter(api, customer.kind, customer.id, {
        title: title.trim(),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        status,
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      reset();
      onOpenChange(false);
      await onSaved();
    } catch {
      setError(t('crm.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <CrmFormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
      title={t('crm.customers.addMatter')}
      submitLabel={saving ? t('crm.customers.saving') : t('crm.create')}
      onSubmit={submit}
    >
      <CrmTextField
        label={t('crm.customers.form.matterTitle')}
        name='customer-matter-title'
        value={title}
        onChange={setTitle}
        required
      />
      <CrmTextField
        label={t('crm.customers.form.reference')}
        name='customer-matter-reference'
        value={reference}
        onChange={setReference}
      />
      <CrmSelectField
        label={t('crm.customers.form.status')}
        name='customer-matter-status'
        value={status}
        onChange={(value) =>
          setStatus(value === 'closed' || value === 'pending' ? value : 'open')
        }
        options={[
          { value: 'open', label: t('crm.customers.matterStatus.open') },
          { value: 'pending', label: t('crm.customers.matterStatus.pending') },
          { value: 'closed', label: t('crm.customers.matterStatus.closed') },
        ]}
      />
      <div className='space-y-2'>
        <Label htmlFor='customer-matter-description'>
          {t('crm.customers.form.description')}
        </Label>
        <Textarea
          id='customer-matter-description'
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : null}
    </CrmFormDialog>
  );
}

export interface AttachmentDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly customerKind: CustomerKind;
  readonly customerId: string;
  readonly onUploaded: () => Promise<void>;
}

export function AttachmentDialog({
  open,
  onOpenChange,
  customerKind,
  customerId,
  onUploaded,
}: AttachmentDialogProps): ReactElement {
  const { t } = useTranslation();
  const api = useApiClient();
  const [value, setValue] = useState<readonly FileRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const repository = {
    uploadOne: async (
      { file }: { file: File },
      options?: { signal?: AbortSignal },
    ) => {
      const uploaded = await uploadCustomerAttachment(
        api,
        customerKind,
        customerId,
        file,
        options?.signal,
      );
      const record: FileRecord = {
        id: uploaded.id,
        disk: '',
        key: '',
        filename: uploaded.filename,
        ext: uploaded.ext ?? '',
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        createdAt: uploaded.createdAt,
        updatedAt: uploaded.createdAt,
        ...(uploaded.contentUrl ? { contentUrl: uploaded.contentUrl } : {}),
      };
      return { record, createdTargets: [] };
    },
    deleteOne: async () => ({ deleted: true as const }),
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setValue([]);
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('crm.customers.addAttachment')}</DialogTitle>
        </DialogHeader>
        <FileUploadField
          repository={repository}
          value={value}
          onChange={(files) => {
            setValue([...files]);
            if (files.length > 0) {
              void onUploaded().then(() => {
                setValue([]);
                onOpenChange(false);
              });
            }
          }}
          onError={(cause) => setError(cause.message)}
          maxSize={20 * 1024 * 1024}
        />
        {error ? (
          <p className='text-sm text-destructive' role='alert'>
            {error}
          </p>
        ) : null}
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
