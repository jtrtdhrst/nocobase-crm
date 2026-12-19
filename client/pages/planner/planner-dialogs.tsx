import { useTranslation } from '@nocobase/i18n/client';
import { CalendarPlus, Clock, Trash2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { DatePicker } from '#components/date-picker';
import { StatusBadge } from '#components/status-badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#components/ui/alert-dialog';
import { Button } from '#components/ui/button';
import { Label } from '#components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextField,
} from '../crm/shared.js';
import {
  TASK_PRIORITIES,
  type PlannerBlock,
  type PlannerTask,
  type PlannerTaskInput,
} from './model.js';
import {
  DEFAULT_BLOCK_MINUTES,
  SNAP_MINUTES,
  dateTimeLabel,
  durationMinutes,
  formatTime,
  timeOptions,
  timeValue,
  withTime,
} from './week.js';

export interface PersonOption {
  readonly id: string;
  readonly name: string;
}

export interface NamedOption {
  readonly id: string;
  readonly name: string;
}

const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120, 180, 240] as const;

const optionList = (
  rows: readonly NamedOption[],
): { value: string; label: string }[] =>
  rows.map((row) => ({ value: row.id, label: row.name }));

const priorityOptions = (
  t: (key: string) => string,
): { value: string; label: string }[] =>
  TASK_PRIORITIES.map((value) => ({
    value,
    label: t(`crm.priority.${value}`),
  }));

interface CreateTaskDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly slot: Date | null;
  readonly people: readonly PersonOption[];
  readonly companies: readonly NamedOption[];
  readonly opportunities: readonly NamedOption[];
  readonly contacts: readonly NamedOption[];
  readonly error: string | null;
  readonly submitting: boolean;
  readonly onSubmit: (input: PlannerTaskInput) => Promise<void>;
}

export function CreateTaskDialog({
  open,
  onOpenChange,
  slot,
  people,
  companies,
  opportunities,
  contacts,
  error,
  submitting,
  onSubmit,
}: CreateTaskDialogProps): ReactElement {
  const { t } = useTranslation();
  const [subject, setSubject] = useState('');
  const [priority, setPriority] = useState('normal');
  const [estimate, setEstimate] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const [contactId, setContactId] = useState('');
  const [deadline, setDeadline] = useState<Date | undefined>();
  const [duration, setDuration] = useState(DEFAULT_BLOCK_MINUTES);

  const submit = async (): Promise<void> => {
    const estimateMinutes = Number.parseInt(estimate, 10);
    const dueAt = deadline ? new Date(deadline) : undefined;
    if (dueAt) dueAt.setHours(0, 0, 0, 0);
    await onSubmit({
      subject,
      priority: priority as PlannerTaskInput['priority'],
      ...(Number.isFinite(estimateMinutes) && estimateMinutes > 0
        ? { timeEstimateMinutes: estimateMinutes }
        : {}),
      ...(assigneeId ? { assigneeId } : {}),
      ...(companyId ? { companyId } : {}),
      ...(opportunityId ? { opportunityId } : {}),
      ...(contactId ? { contactId } : {}),
      ...(dueAt ? { dueAt: dueAt.toISOString() } : {}),
      ...(slot
        ? {
            block: {
              startAt: slot.toISOString(),
              endAt: new Date(slot.getTime() + duration * 60_000).toISOString(),
              timezone:
                Intl.DateTimeFormat().resolvedOptions().timeZone ||
                'Europe/Warsaw',
            },
          }
        : {}),
    });
  };

  return (
    <CrmFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('crm.planner.createTask')}
      submitLabel={submitting ? t('crm.planner.saving') : t('crm.create')}
      onSubmit={submit}
    >
      {slot ? (
        <p className='text-sm text-muted-foreground'>
          {t('crm.planner.newTaskAt', {
            time: dateTimeLabel(
              slot,
              Intl.DateTimeFormat().resolvedOptions().locale,
            ),
          })}
        </p>
      ) : null}
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : null}
      <CrmTextField
        label={t('crm.tasks.subject')}
        name='planner-subject'
        required
        value={subject}
        onChange={setSubject}
      />
      <div className='grid gap-2'>
        <Label htmlFor='planner-deadline'>{t('crm.planner.deadline')}</Label>
        <DatePicker
          id='planner-deadline'
          value={deadline}
          onChange={setDeadline}
          clearable
        />
      </div>
      <CrmSelectField
        label={t('crm.planner.priority')}
        name='planner-priority'
        value={priority}
        onChange={setPriority}
        options={priorityOptions(t)}
      />
      <CrmTextField
        label={t('crm.planner.estimateMinutes')}
        name='planner-estimate'
        type='number'
        value={estimate}
        onChange={setEstimate}
      />
      {slot ? (
        <div className='grid gap-2'>
          <Label htmlFor='planner-duration'>{t('crm.planner.duration')}</Label>
          <Select
            value={String(duration)}
            onValueChange={(next) => setDuration(Number(next))}
          >
            <SelectTrigger id='planner-duration'>
              <SelectValue>
                {(selected: unknown) =>
                  t('crm.planner.minutesShort', { count: Number(selected) })
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DURATION_OPTIONS.map((minutes) => (
                <SelectItem key={minutes} value={String(minutes)}>
                  {t('crm.planner.minutesShort', { count: minutes })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <CrmSelectField
        label={t('crm.planner.assignee')}
        name='planner-assignee'
        value={assigneeId}
        onChange={setAssigneeId}
        options={optionList(people)}
      />
      <CrmSelectField
        label={t('crm.planner.company')}
        name='planner-company'
        value={companyId}
        onChange={setCompanyId}
        options={optionList(companies)}
      />
      <CrmSelectField
        label={t('crm.planner.opportunity')}
        name='planner-opportunity'
        value={opportunityId}
        onChange={setOpportunityId}
        options={optionList(opportunities)}
      />
      <CrmSelectField
        label={t('crm.planner.contact')}
        name='planner-contact'
        value={contactId}
        onChange={setContactId}
        options={optionList(contacts)}
      />
    </CrmFormDialog>
  );
}

interface BlockDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly task: PlannerTask | null;
  readonly block: PlannerBlock | null;
  readonly defaultStart: Date | null;
  readonly error: string | null;
  readonly saving: boolean;
  readonly onSave: (start: Date, end: Date) => Promise<void>;
  readonly onDelete?: () => Promise<void>;
}

export function BlockDialog({
  open,
  onOpenChange,
  task,
  block,
  defaultStart,
  error,
  saving,
  onSave,
  onDelete,
}: BlockDialogProps): ReactElement {
  const { t } = useTranslation();
  // The dialog is remounted (keyed) for every block or slot, so the starting
  // values are read once. The lazy initializers keep `new Date()` out of render.
  const [date, setDate] = useState<Date>(() =>
    block ? new Date(block.startAt) : (defaultStart ?? new Date()),
  );
  const [time, setTime] = useState(() => timeValue(date));
  const [duration, setDuration] = useState(
    block
      ? Math.max(
          SNAP_MINUTES,
          Math.round(durationMinutes(block.startAt, block.endAt)),
        )
      : DEFAULT_BLOCK_MINUTES,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const times = timeOptions();
  const start = withTime(date, time);
  const end = new Date(start.getTime() + duration * 60_000);

  return (
    <>
      <CrmFormDialog
        open={open}
        onOpenChange={onOpenChange}
        title={
          block ? t('crm.planner.editBlock') : t('crm.planner.scheduleTask')
        }
        submitLabel={saving ? t('crm.planner.saving') : t('crm.save')}
        onSubmit={() => onSave(start, end)}
      >
        {task ? (
          <p className='truncate text-sm font-medium'>{task.subject}</p>
        ) : null}
        {error ? (
          <p className='text-sm text-destructive' role='alert'>
            {error}
          </p>
        ) : null}
        <div className='grid gap-2'>
          <Label htmlFor='block-date'>{t('crm.planner.blockDate')}</Label>
          <DatePicker
            id='block-date'
            value={date}
            onChange={(next) => next && setDate(next)}
          />
        </div>
        <div className='grid gap-2'>
          <Label htmlFor='block-time'>{t('crm.planner.blockStart')}</Label>
          <Select value={time} onValueChange={(next) => setTime(String(next))}>
            <SelectTrigger id='block-time'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {times.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className='grid gap-2'>
          <Label htmlFor='block-duration'>{t('crm.planner.duration')}</Label>
          <Select
            value={String(duration)}
            onValueChange={(next) => setDuration(Number(next))}
          >
            <SelectTrigger id='block-duration'>
              <SelectValue>
                {(selected: unknown) =>
                  t('crm.planner.minutesShort', { count: Number(selected) })
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DURATION_OPTIONS.map((minutes) => (
                <SelectItem key={minutes} value={String(minutes)}>
                  {t('crm.planner.minutesShort', { count: minutes })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className='text-sm text-muted-foreground'>
          <Clock aria-hidden='true' className='mr-1 inline size-3.5' />
          {formatTime(start, Intl.DateTimeFormat().resolvedOptions().locale)}–
          {formatTime(end, Intl.DateTimeFormat().resolvedOptions().locale)}
        </p>
        {block && onDelete ? (
          <Button
            type='button'
            variant='destructive'
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 data-icon='inline-start' />
            {t('crm.planner.deleteBlock')}
          </Button>
        ) : null}
      </CrmFormDialog>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('crm.planner.deleteBlockTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('crm.planner.deleteBlockDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('crm.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDelete(false);
                void onDelete?.();
              }}
            >
              {t('crm.planner.deleteBlock')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

interface TaskPreviewDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly task: PlannerTask | null;
  readonly blocks: readonly PlannerBlock[];
  readonly assigneeName: string;
  readonly companyName: string;
  readonly locale: string;
  readonly canSchedule: boolean;
  readonly onOpenBlock: (block: PlannerBlock) => void;
  readonly onSchedule: () => void;
}

export function TaskPreviewDialog({
  open,
  onOpenChange,
  task,
  blocks,
  assigneeName,
  companyName,
  locale,
  canSchedule,
  onOpenBlock,
  onSchedule,
}: TaskPreviewDialogProps): ReactElement {
  const { t } = useTranslation();
  if (!task) {
    return (
      <CrmDetailDialog
        open={open}
        onOpenChange={onOpenChange}
        title=''
        fields={[]}
      />
    );
  }
  return (
    <CrmDetailDialog
      open={open}
      onOpenChange={onOpenChange}
      title={task.subject}
      fields={[
        { label: t('crm.tasks.status'), value: t(`crm.status.${task.status}`) },
        {
          label: t('crm.planner.priority'),
          value: t(`crm.priority.${task.priority}`),
        },
        { label: t('crm.planner.assignee'), value: assigneeName },
        {
          label: t('crm.planner.estimate'),
          value: task.timeEstimateMinutes
            ? t('crm.planner.minutesShort', { count: task.timeEstimateMinutes })
            : '',
        },
        {
          label: t('crm.tasks.dueAt'),
          value: task.dueAt ? task.dueAt.slice(0, 10) : '',
        },
        { label: t('crm.planner.company'), value: companyName },
        { label: t('crm.tasks.description'), value: task.description ?? '' },
      ]}
    >
      <section className='space-y-2'>
        <h3 className='text-sm font-semibold'>{t('crm.planner.blocks')}</h3>
        {blocks.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {t('crm.planner.noBlocks')}
          </p>
        ) : (
          <ul className='space-y-2'>
            {blocks.map((block) => (
              <li key={block.id}>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='w-full justify-between'
                  onClick={() => onOpenBlock(block)}
                >
                  <span className='truncate'>
                    {dateTimeLabel(Date.parse(block.startAt), locale)} –{' '}
                    {formatTime(Date.parse(block.endAt), locale)}
                  </span>
                  <StatusBadge tone='info'>
                    {t('crm.planner.minutesShort', {
                      count: Math.round(
                        durationMinutes(block.startAt, block.endAt),
                      ),
                    })}
                  </StatusBadge>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {canSchedule &&
        task.status !== 'done' &&
        task.status !== 'cancelled' ? (
          <Button type='button' variant='outline' onClick={onSchedule}>
            <CalendarPlus data-icon='inline-start' />
            {t('crm.planner.scheduleTask')}
          </Button>
        ) : null}
      </section>
    </CrmDetailDialog>
  );
}
