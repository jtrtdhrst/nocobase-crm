import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import {
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import { useSearchParams } from 'react-router';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import {
  CRM_TASK_ACTIVITY_TYPES,
  CRM_TASK_STATUSES,
  createCrmRecord,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
  type CrmOpportunity,
  type CrmTask,
} from './model.js';
import { TasksKanban } from './tasks-kanban.js';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextField,
} from './shared.js';

const EMPTY = {
  subject: '',
  activityType: 'task',
  description: '',
  dueAt: '',
  companyId: '',
  opportunityId: '',
};

const STATUS_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  open: 'info',
  in_progress: 'warning',
  done: 'success',
  completed: 'success',
  cancelled: 'neutral',
};

export default function CrmTasksPage(): ReactElement {
  const { t } = useTranslation();
  const { api, rows, loading, error, reload } = useCrmRows<CrmTask>('crmTasks');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const opportunities = useCrmRows<CrmOpportunity>('crmOpportunities');
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });
  const { can: canEdit } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'edit',
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [actionError, setActionError] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [activityTypeFilter, setActivityTypeFilter] = useState('all');
  const [movingId, setMovingId] = useState<string | null>(null);
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const [viewing, setViewing] = useState<CrmTask | null>(null);
  // A Customer 360 timeline links a task as /crm/tasks?taskId=…, which opens
  // the same detail dialog a row action does.
  const [searchParams, setSearchParams] = useSearchParams();
  const taskIdParam = searchParams.get('taskId');
  useEffect(() => {
    if (!taskIdParam) return;
    const match = rows.find((task) => task.id === taskIdParam);
    // oxlint-disable-next-line react/set-state-in-effect -- Opening the record named by the URL is the effect's job.
    if (match) setViewing(match);
  }, [rows, taskIdParam]);
  const closeTask = (): void => {
    setViewing(null);
    if (taskIdParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('taskId');
      setSearchParams(next, { replace: true });
    }
  };
  const [editing, setEditing] = useState<CrmTask | null>(null);
  const [editForm, setEditForm] = useState({
    subject: '',
    activityType: 'task',
    description: '',
    dueAt: '',
    status: 'open',
  });
  const setEdit =
    (key: 'subject' | 'activityType' | 'description' | 'dueAt' | 'status') =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));
  const startEdit = (task: CrmTask): void => {
    setEditForm({
      subject: task.subject ?? '',
      activityType: task.activityType ?? 'task',
      description: task.description ?? '',
      dueAt: task.dueAt ? task.dueAt.slice(0, 10) : '',
      status: task.status ?? 'open',
    });
    setEditing(task);
  };

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
  );
  const companyOptions = useMemo(
    () =>
      companies.rows.map((company) => ({
        value: company.id,
        label: company.name,
      })),
    [companies.rows],
  );
  const opportunityOptions = useMemo(
    () =>
      opportunities.rows.map((opportunity) => ({
        value: opportunity.id,
        label: opportunity.title,
      })),
    [opportunities.rows],
  );
  const statusOptions = useMemo(
    () =>
      CRM_TASK_STATUSES.map((status) => ({
        value: status,
        label: t(`crm.status.${status}`),
      })),
    [t],
  );

  const activityTypeOptions = useMemo(
    () =>
      CRM_TASK_ACTIVITY_TYPES.map((activityType) => ({
        value: activityType,
        label: t(`crm.tasks.activityTypes.${activityType}`),
      })),
    [t],
  );
  const activityTypeFilterOptions = useMemo(
    () => [
      { value: 'all', label: t('crm.tasks.allActivityTypes') },
      ...activityTypeOptions,
    ],
    [activityTypeOptions, t],
  );
  const filteredRows = useMemo(
    () =>
      activityTypeFilter === 'all'
        ? rows
        : rows.filter(
            (task) => (task.activityType ?? 'task') === activityTypeFilter,
          ),
    [activityTypeFilter, rows],
  );

  const moveTask = async (task: CrmTask, status: string): Promise<void> => {
    if (task.status === status || !canEdit) return;
    setActionError(null);
    setMovingId(task.id);
    try {
      await updateCrmRecord(api, 'crmTasks', task.id, { status });
      await reload();
    } catch {
      setActionError(t('crm.tasks.statusUpdateFailed'));
      await reload();
    } finally {
      setMovingId(null);
    }
  };

  const columns: ColumnDef<CrmTask>[] = [
    { accessorKey: 'subject', header: t('crm.tasks.subject') },
    {
      accessorKey: 'activityType',
      header: t('crm.tasks.activityType'),
      cell: ({ row }) => (
        <StatusBadge tone='neutral'>
          {t(`crm.tasks.activityTypes.${row.original.activityType ?? 'task'}`)}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'status',
      header: t('crm.tasks.status'),
      cell: ({ row }) => (
        <StatusBadge tone={STATUS_TONES[row.original.status] ?? 'neutral'}>
          {t(`crm.status.${row.original.status}`)}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'dueAt',
      header: t('crm.tasks.dueAt'),
      cell: ({ row }) =>
        row.original.dueAt ? row.original.dueAt.slice(0, 10) : '—',
    },
    {
      accessorKey: 'companyId',
      header: t('crm.tasks.company'),
      cell: ({ row }) =>
        row.original.companyId
          ? (companyNames.get(row.original.companyId) ?? '—')
          : '—',
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => {
        const task = row.original;
        return (
          <RowActions
            label={t('crm.actionsFor', { subject: task.subject })}
            actions={[
              {
                key: 'view',
                label: t('crm.view'),
                onClick: () => setViewing(task),
              },
              canEdit && {
                key: 'edit',
                label: t('crm.edit'),
                onClick: () => startEdit(task),
              },
            ]}
          />
        );
      },
    },
  ];

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmTasks', {
      subject: form.subject,
      activityType: form.activityType,
      description: form.description || undefined,
      dueAt: form.dueAt || undefined,
      companyId: form.companyId || undefined,
      opportunityId: form.opportunityId || undefined,
    });
    setOpen(false);
    setForm(EMPTY);
    await reload();
  };

  const submitEdit = async (): Promise<void> => {
    if (!editing) {
      return;
    }
    await updateCrmRecord(api, 'crmTasks', editing.id, {
      subject: editForm.subject,
      activityType: editForm.activityType,
      description: editForm.description || undefined,
      dueAt: editForm.dueAt || undefined,
      status: editForm.status,
    });
    setEditing(null);
    await reload();
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.tasks.title')}
        actions={
          canCreate ? (
            <Button onClick={() => setOpen(true)}>{t('crm.tasks.new')}</Button>
          ) : null
        }
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      {actionError ? (
        <p className='text-sm text-destructive' role='alert'>
          {actionError}
        </p>
      ) : null}
      <div className='mb-3 max-w-xs'>
        <CrmSelectField
          label={t('crm.tasks.activityTypeFilter')}
          name='task-activity-type-filter'
          value={activityTypeFilter}
          onChange={setActivityTypeFilter}
          options={activityTypeFilterOptions}
        />
      </div>
      <Tabs
        value={view}
        onValueChange={(next: string) => {
          if (next === 'list' || next === 'kanban') setView(next);
        }}
      >
        <TabsList>
          <TabsTrigger value='list'>{t('crm.tasks.viewList')}</TabsTrigger>
          <TabsTrigger value='kanban'>{t('crm.tasks.viewKanban')}</TabsTrigger>
        </TabsList>
      </Tabs>
      {view === 'kanban' ? (
        <TasksKanban
          rows={filteredRows}
          loading={loading}
          companyNames={companyNames}
          movingId={movingId}
          canMove={canEdit}
          onMove={(task, status) => void moveTask(task, status)}
          onView={setViewing}
          onEdit={startEdit}
        />
      ) : (
        <DataTable columns={columns} data={filteredRows} loading={loading} />
      )}
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.tasks.new')}
        onSubmit={submit}
      >
        <CrmTextField
          label={t('crm.tasks.subject')}
          name='subject'
          required
          value={form.subject}
          onChange={set('subject')}
        />
        <CrmSelectField
          label={t('crm.tasks.activityType')}
          name='activityType'
          value={form.activityType}
          onChange={set('activityType')}
          options={activityTypeOptions}
        />
        <CrmTextField
          label={t('crm.tasks.description')}
          name='description'
          value={form.description}
          onChange={set('description')}
        />
        <CrmTextField
          label={t('crm.tasks.dueAt')}
          name='dueAt'
          type='date'
          value={form.dueAt}
          onChange={set('dueAt')}
        />
        <CrmSelectField
          label={t('crm.tasks.company')}
          name='companyId'
          value={form.companyId}
          onChange={set('companyId')}
          options={companyOptions}
        />
        <CrmSelectField
          label={t('crm.tasks.opportunity')}
          name='opportunityId'
          value={form.opportunityId}
          onChange={set('opportunityId')}
          options={opportunityOptions}
        />
      </CrmFormDialog>
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) {
            closeTask();
          }
        }}
        title={viewing?.subject ?? ''}
        fields={
          viewing
            ? [
                {
                  label: t('crm.tasks.activityType'),
                  value: t(`crm.tasks.activityTypes.${viewing.activityType ?? 'task'}`),
                },
                {
                  label: t('crm.tasks.status'),
                  value: t(`crm.status.${viewing.status}`),
                },
                {
                  label: t('crm.tasks.dueAt'),
                  value: viewing.dueAt ? viewing.dueAt.slice(0, 10) : '',
                },
                {
                  label: t('crm.tasks.company'),
                  value: viewing.companyId
                    ? (companyNames.get(viewing.companyId) ?? '')
                    : '',
                },
                {
                  label: t('crm.tasks.description'),
                  value: viewing.description ?? '',
                },
              ]
            : []
        }
      />
      <CrmFormDialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (!next) {
            setEditing(null);
          }
        }}
        title={t('crm.edit')}
        submitLabel={t('crm.save')}
        onSubmit={submitEdit}
      >
        <CrmTextField
          label={t('crm.tasks.subject')}
          name='edit-subject'
          required
          value={editForm.subject}
          onChange={setEdit('subject')}
        />
        <CrmSelectField
          label={t('crm.tasks.activityType')}
          name='edit-activityType'
          value={editForm.activityType}
          onChange={setEdit('activityType')}
          options={activityTypeOptions}
        />
        <CrmTextField
          label={t('crm.tasks.description')}
          name='edit-description'
          value={editForm.description}
          onChange={setEdit('description')}
        />
        <CrmTextField
          label={t('crm.tasks.dueAt')}
          name='edit-dueAt'
          type='date'
          value={editForm.dueAt}
          onChange={setEdit('dueAt')}
        />
        <CrmSelectField
          label={t('crm.tasks.status')}
          name='edit-status'
          value={editForm.status}
          onChange={setEdit('status')}
          options={statusOptions}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
