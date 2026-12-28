import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import { useSearchParams } from 'react-router';
import {
  DataTable,
  DataTableColumnHeader,
  DataTableFilter,
} from '#components/data-table';
import { DataTableFilterSheet } from '#components/data-table/filters';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import { useListData } from '#hooks/use-list-data';
import { useIsMobile } from '#hooks/use-mobile';
import {
  CRM_TASK_ACTIVITY_TYPES,
  CRM_TASK_STATUSES,
  createCrmRecord,
  dateToDateOnly,
  parseDateOnly,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
  type CrmOpportunity,
  type CrmProjectList,
  type CrmTask,
} from './model.js';
import { TasksKanban } from './tasks-kanban.js';
import {
  formatTaskDueAt,
  dateOnlyToDueAt,
  dueAtToDateOnly,
  isTaskOverdue,
  taskActivityType,
  taskStatusTone,
} from './task-utils.js';
import {
  CrmDateField,
  CrmDetailDialog,
  CrmFormDialog,
  CrmSelectField,
  CrmTextAreaField,
  CrmTextField,
} from './shared.js';

const ALL = 'all';
/** The "nothing chosen" item of an optional relation: Base UI Select cannot hold an empty value. */
const NONE = 'none';

type TaskView = 'list' | 'kanban';

const EMPTY_FORM = {
  subject: '',
  activityType: 'task',
  description: '',
  dueAt: '',
  companyId: NONE,
  opportunityId: NONE,
  projectId: NONE,
};

const EMPTY_EDIT = {
  subject: '',
  activityType: 'task',
  description: '',
  dueAt: '',
  status: 'open',
  companyId: NONE,
  opportunityId: NONE,
  projectId: NONE,
};

type EditKey = keyof typeof EMPTY_EDIT;

/**
 * The page's own list state in the URL, as Opportunities keeps it: the view
 * and both filters survive a reload, a shared link and the return from a
 * record dialog, and the back button steps through them. `taskId` is left
 * alone; the page opens that record separately.
 */
function useTaskListState() {
  const [params, setParams] = useSearchParams();
  const view: TaskView = params.get('view') === 'kanban' ? 'kanban' : 'list';
  const requestedStatus = params.get('status');
  const status =
    requestedStatus &&
    (CRM_TASK_STATUSES as readonly string[]).includes(requestedStatus)
      ? requestedStatus
      : ALL;
  const requestedType = params.get('type');
  const activityType =
    requestedType &&
    (CRM_TASK_ACTIVITY_TYPES as readonly string[]).includes(requestedType)
      ? requestedType
      : ALL;
  const update = useCallback(
    (next: { view?: TaskView; status?: string; activityType?: string }) => {
      setParams(
        (current) => {
          const result = new URLSearchParams(current);
          if (next.view !== undefined) {
            if (next.view === 'list') result.delete('view');
            else result.set('view', next.view);
          }
          if (next.status !== undefined) {
            if (next.status === ALL) result.delete('status');
            else result.set('status', next.status);
          }
          if (next.activityType !== undefined) {
            if (next.activityType === ALL) result.delete('type');
            else result.set('type', next.activityType);
          }
          return result;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return {
    view,
    status,
    activityType,
    setView: (value: TaskView) => update({ view: value }),
    setStatus: (value: string) => update({ status: value }),
    setActivityType: (value: string) => update({ activityType: value }),
    clearFilters: () => update({ status: ALL, activityType: ALL }),
  };
}

export default function CrmTasksPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { api, rows, loading, error, errorStatus, reload } =
    useCrmRows<CrmTask>('crmTasks');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const opportunities = useCrmRows<CrmOpportunity>('crmOpportunities');
  // Projects have their own list route; the repository set does not expose
  // crmProjects. A caller without project access simply gets no options.
  const projectsRequest = useListData<{ data: CrmProjectList }>(
    '/crmProjects/list',
    { scopes: ['crmProjects'] },
  );
  const projects = useMemo(
    () => projectsRequest.data?.data.projects ?? [],
    [projectsRequest.data],
  );
  const isPhone = useIsMobile();
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });
  const { can: canEdit } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'edit',
  });
  const {
    view,
    status,
    activityType,
    setView,
    setStatus,
    setActivityType,
    clearFilters,
  } = useTaskListState();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [actionError, setActionError] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<CrmTask | null>(null);
  const [editing, setEditing] = useState<CrmTask | null>(null);
  const [editForm, setEditForm] = useState(EMPTY_EDIT);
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

  const set =
    (key: keyof typeof EMPTY_FORM) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const setEdit =
    (key: EditKey) =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));

  const closeTask = (): void => {
    setViewing(null);
    if (taskIdParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('taskId');
      setSearchParams(next, { replace: true });
    }
  };

  const startEdit = (task: CrmTask): void => {
    setViewing(null);
    if (taskIdParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('taskId');
      setSearchParams(next, { replace: true });
    }
    setEditForm({
      subject: task.subject ?? '',
      activityType: task.activityType ?? 'task',
      description: task.description ?? '',
      dueAt: dueAtToDateOnly(task.dueAt),
      status: task.status ?? 'open',
      companyId: task.companyId ?? NONE,
      opportunityId: task.opportunityId ?? NONE,
      projectId: task.projectId ?? NONE,
    });
    setEditing(task);
  };

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
  );
  const opportunityNames = useMemo(
    () =>
      new Map(
        opportunities.rows.map((opportunity) => [
          opportunity.id,
          opportunity.title,
        ]),
      ),
    [opportunities.rows],
  );
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.title])),
    [projects],
  );
  const companyOptions = useMemo(
    () => [
      { value: NONE, label: t('crm.tasks.noCompany') },
      ...companies.rows.map((company) => ({
        value: company.id,
        label: company.name,
      })),
    ],
    [companies.rows, t],
  );
  const opportunityOptions = useMemo(
    () => [
      { value: NONE, label: t('crm.tasks.noOpportunity') },
      ...opportunities.rows.map((opportunity) => ({
        value: opportunity.id,
        label: opportunity.title,
      })),
    ],
    [opportunities.rows, t],
  );
  const projectOptions = useMemo(
    () => [
      { value: NONE, label: t('crm.tasks.noProject') },
      ...projects.map((project) => ({
        value: project.id,
        label: project.title,
      })),
    ],
    [projects, t],
  );
  const statusOptions = useMemo(
    () =>
      CRM_TASK_STATUSES.map((option) => ({
        value: option,
        label: t(`crm.status.${option}`),
      })),
    [t],
  );
  const activityTypeOptions = useMemo(
    () =>
      CRM_TASK_ACTIVITY_TYPES.map((option) => ({
        value: option,
        label: t(`crm.tasks.activityTypes.${option}`),
      })),
    [t],
  );

  const filteredRows = useMemo(
    () =>
      rows.filter(
        (task) =>
          (status === ALL || task.status === status) &&
          (activityType === ALL || taskActivityType(task) === activityType),
      ),
    [activityType, rows, status],
  );
  const filtered = status !== ALL || activityType !== ALL;
  const filterCount = (status === ALL ? 0 : 1) + (activityType === ALL ? 0 : 1);
  const statusLabel = (value: string): string =>
    value === ALL ? t('crm.tasks.allStatuses') : t(`crm.status.${value}`);
  const activityTypeLabel = (value: string): string =>
    value === ALL
      ? t('crm.tasks.allActivityTypes')
      : t(`crm.tasks.activityTypes.${value}`);

  const moveTask = async (task: CrmTask, next: string): Promise<void> => {
    if (task.status === next || !canEdit) return;
    setActionError(null);
    setMovingId(task.id);
    try {
      await updateCrmRecord(api, 'crmTasks', task.id, { status: next });
      await reload();
    } catch {
      setActionError(t('crm.tasks.statusUpdateFailed'));
      await reload();
    } finally {
      setMovingId(null);
    }
  };

  const submit = async (): Promise<void> => {
    setActionError(null);
    try {
      await createCrmRecord(api, 'crmTasks', {
        subject: form.subject,
        activityType: form.activityType,
        description: form.description || undefined,
        dueAt: dateOnlyToDueAt(form.dueAt),
        companyId: form.companyId === NONE ? undefined : form.companyId,
        opportunityId:
          form.opportunityId === NONE ? undefined : form.opportunityId,
        projectId: form.projectId === NONE ? undefined : form.projectId,
      });
      setOpen(false);
      setForm(EMPTY_FORM);
      await reload();
    } catch {
      setActionError(t('crm.tasks.createFailed'));
    }
  };

  const submitEdit = async (): Promise<void> => {
    if (!editing) return;
    setActionError(null);
    try {
      await updateCrmRecord(api, 'crmTasks', editing.id, {
        subject: editForm.subject,
        activityType: editForm.activityType,
        description: editForm.description || null,
        dueAt: dateOnlyToDueAt(editForm.dueAt) ?? null,
        status: editForm.status,
        companyId: editForm.companyId === NONE ? null : editForm.companyId,
        opportunityId:
          editForm.opportunityId === NONE ? null : editForm.opportunityId,
        projectId: editForm.projectId === NONE ? null : editForm.projectId,
      });
      setEditing(null);
      await reload();
    } catch {
      setActionError(t('crm.tasks.saveFailed'));
    }
  };

  const columns: ColumnDef<CrmTask>[] = [
    {
      accessorKey: 'subject',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t('crm.tasks.subject')} />
      ),
      cell: ({ row }) => (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='h-auto max-w-full justify-start px-0 text-left font-medium whitespace-normal hover:bg-transparent'
          onClick={() => setViewing(row.original)}
        >
          {row.original.subject}
        </Button>
      ),
    },
    {
      accessorKey: 'activityType',
      header: t('crm.tasks.activityType'),
      cell: ({ row }) => (
        <StatusBadge tone='neutral'>
          {t(`crm.tasks.activityTypes.${taskActivityType(row.original)}`, {
            defaultValue: row.original.activityType ?? 'task',
          })}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'status',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t('crm.tasks.status')} />
      ),
      cell: ({ row }) => (
        <StatusBadge tone={taskStatusTone(row.original.status)}>
          {t(`crm.status.${row.original.status}`)}
        </StatusBadge>
      ),
    },
    {
      accessorKey: 'dueAt',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t('crm.tasks.dueAt')} />
      ),
      cell: ({ row }) => {
        const due = formatTaskDueAt(row.original.dueAt, i18n.language);
        return due ? (
          <span
            className={
              isTaskOverdue(row.original)
                ? 'font-medium text-(--status-warning)'
                : undefined
            }
          >
            {due}
          </span>
        ) : (
          <span className='text-muted-foreground'>—</span>
        );
      },
    },
    {
      accessorKey: 'companyId',
      header: t('crm.tasks.company'),
      enableSorting: false,
      cell: ({ row }) => {
        const name = row.original.companyId
          ? companyNames.get(row.original.companyId)
          : undefined;
        return name ? (
          <span className='truncate' title={name}>
            {name}
          </span>
        ) : (
          <span className='text-muted-foreground'>—</span>
        );
      },
    },
    {
      accessorKey: 'projectId',
      header: t('crm.tasks.project'),
      enableSorting: false,
      cell: ({ row }) => {
        const name = row.original.projectId
          ? projectNames.get(row.original.projectId)
          : undefined;
        return name ? (
          <span className='truncate' title={name}>
            {name}
          </span>
        ) : (
          <span className='text-muted-foreground'>—</span>
        );
      },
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

  const filterControls = (
    <>
      <DataTableFilter label={t('crm.tasks.status')}>
        <Select
          value={status}
          onValueChange={(value) => setStatus(String(value))}
        >
          <SelectTrigger
            id='crm-tasks-status-filter'
            aria-label={t('crm.tasks.statusFilter')}
          >
            <SelectValue>
              {(value: unknown) => statusLabel(String(value))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('crm.tasks.allStatuses')}</SelectItem>
            {CRM_TASK_STATUSES.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`crm.status.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </DataTableFilter>
      <DataTableFilter label={t('crm.tasks.activityType')}>
        <Select
          value={activityType}
          onValueChange={(value) => setActivityType(String(value))}
        >
          <SelectTrigger
            id='crm-tasks-activity-type-filter'
            aria-label={t('crm.tasks.activityTypeFilter')}
          >
            <SelectValue>
              {(value: unknown) => activityTypeLabel(String(value))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>
              {t('crm.tasks.allActivityTypes')}
            </SelectItem>
            {CRM_TASK_ACTIVITY_TYPES.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`crm.tasks.activityTypes.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </DataTableFilter>
    </>
  );
  const viewSwitch = (
    <Tabs
      value={view}
      onValueChange={(next: string) => {
        if (next === 'list' || next === 'kanban') setView(next);
      }}
    >
      <TabsList aria-label={t('crm.tasks.viewSwitch')}>
        <TabsTrigger value='list'>{t('crm.tasks.viewList')}</TabsTrigger>
        <TabsTrigger value='kanban'>{t('crm.tasks.viewKanban')}</TabsTrigger>
      </TabsList>
    </Tabs>
  );
  const clearFiltersButton = filtered ? (
    <Button type='button' variant='outline' onClick={clearFilters}>
      <X aria-hidden='true' />
      {t('crm.tasks.clearFilters')}
    </Button>
  ) : null;
  const countLabel = t('crm.tasks.filteredCount', {
    count: filteredRows.length,
  });
  const listState = error
    ? errorStatus === 403
      ? 'forbidden'
      : errorStatus === 401
        ? 'unauthenticated'
        : 'failed'
    : undefined;

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.tasks.title')}
        description={t('crm.tasks.pageDescription')}
        actions={
          canCreate ? (
            <Button onClick={() => setOpen(true)}>{t('crm.tasks.new')}</Button>
          ) : null
        }
      />
      {actionError ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            <span className='min-w-0 flex-1'>{actionError}</span>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              aria-label={t('crm.dismiss')}
              onClick={() => setActionError(null)}
            >
              <X aria-hidden='true' />
              {t('crm.dismiss')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {view === 'kanban' ? (
        <div className='flex min-w-0 flex-col gap-4'>
          <div className='flex flex-wrap items-center gap-2'>
            {isPhone ? (
              <DataTableFilterSheet count={filterCount}>
                {filterControls}
              </DataTableFilterSheet>
            ) : (
              filterControls
            )}
            {clearFiltersButton}
            <div className='ms-auto flex items-center gap-2'>
              <span className='hidden text-xs text-muted-foreground tabular-nums sm:inline'>
                {countLabel}
              </span>
              {viewSwitch}
            </div>
          </div>
          {error ? (
            <Alert variant='destructive'>
              <AlertDescription className='flex flex-wrap items-center gap-2'>
                <span className='min-w-0 flex-1'>{error}</span>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  onClick={() => void reload()}
                >
                  {t('crm.tasks.retry')}
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <TasksKanban
              rows={filteredRows}
              loading={loading}
              companyNames={companyNames}
              projectNames={projectNames}
              movingId={movingId}
              canMove={canEdit}
              canEdit={canEdit}
              onMove={(task, next) => void moveTask(task, next)}
              onView={setViewing}
              onEdit={startEdit}
            />
          )}
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filteredRows}
          loading={loading}
          listState={listState}
          onRetry={error ? () => void reload() : undefined}
          filters={filterControls}
          filterCount={filterCount}
          summary={countLabel}
          toolbar={() => viewSwitch}
          filtered={filtered}
          onClearFilters={clearFilters}
          emptyMessage={
            filtered ? t('crm.tasks.noResults') : t('crm.tasks.empty')
          }
          getColumnLabel={(column) =>
            column.id === 'subject'
              ? t('crm.tasks.subject')
              : column.id === 'activityType'
                ? t('crm.tasks.activityType')
                : column.id === 'status'
                  ? t('crm.tasks.status')
                  : column.id === 'dueAt'
                    ? t('crm.tasks.dueAt')
                    : column.id === 'companyId'
                      ? t('crm.tasks.company')
                      : column.id === 'projectId'
                        ? t('crm.tasks.project')
                        : column.id
          }
          renderCard={(row, card) => {
            const task = row.original;
            const due = formatTaskDueAt(task.dueAt, i18n.language);
            const overdue = isTaskOverdue(task);
            const company = task.companyId
              ? companyNames.get(task.companyId)
              : undefined;
            const project = task.projectId
              ? projectNames.get(task.projectId)
              : undefined;
            return (
              <div className='flex min-w-0 items-start gap-3 rounded-lg border p-3'>
                <div className='min-w-0 flex-1 space-y-2'>
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    className='h-auto max-w-full justify-start px-0 text-left font-medium whitespace-normal hover:bg-transparent'
                    onClick={() => setViewing(task)}
                  >
                    {task.subject}
                  </Button>
                  <div className='flex flex-wrap items-center gap-2'>
                    <StatusBadge tone={taskStatusTone(task.status)}>
                      {t(`crm.status.${task.status}`)}
                    </StatusBadge>
                    <StatusBadge tone='neutral'>
                      {t(`crm.tasks.activityTypes.${taskActivityType(task)}`, {
                        defaultValue: task.activityType ?? 'task',
                      })}
                    </StatusBadge>
                    {due ? (
                      <span
                        className={
                          overdue
                            ? 'text-xs font-medium text-(--status-warning)'
                            : 'text-xs text-muted-foreground'
                        }
                      >
                        {due}
                        {overdue ? ` · ${t('crm.tasks.overdue')}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <p className='truncate text-sm text-muted-foreground'>
                    {company ?? '—'}
                    {project ? ` · ${project}` : ''}
                  </p>
                </div>
                {card.actions}
              </div>
            );
          }}
        />
      )}
      <CrmFormDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setForm(EMPTY_FORM);
        }}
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
        <CrmDateField
          label={t('crm.tasks.dueAt')}
          name='dueAt'
          value={parseDateOnly(form.dueAt)}
          onChange={(date) => set('dueAt')(dateToDateOnly(date))}
          placeholder={t('crm.tasks.chooseDueDate')}
          clearLabel={t('crm.tasks.clearDueDate')}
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
        <CrmSelectField
          label={t('crm.tasks.project')}
          name='projectId'
          value={form.projectId}
          onChange={set('projectId')}
          options={projectOptions}
        />
        <CrmTextAreaField
          label={t('crm.tasks.description')}
          name='description'
          value={form.description}
          onChange={set('description')}
        />
      </CrmFormDialog>
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(next) => {
          if (!next) closeTask();
        }}
        title={viewing?.subject ?? ''}
        fields={
          viewing
            ? [
                {
                  label: t('crm.tasks.activityType'),
                  value: t(
                    `crm.tasks.activityTypes.${taskActivityType(viewing)}`,
                    { defaultValue: viewing.activityType ?? 'task' },
                  ),
                },
                {
                  label: t('crm.tasks.status'),
                  value: t(`crm.status.${viewing.status}`),
                },
                {
                  label: t('crm.tasks.dueAt'),
                  value: formatTaskDueAt(viewing.dueAt, i18n.language) ?? '',
                },
                {
                  label: t('crm.tasks.company'),
                  value: viewing.companyId
                    ? (companyNames.get(viewing.companyId) ?? '')
                    : '',
                },
                {
                  label: t('crm.tasks.opportunity'),
                  value: viewing.opportunityId
                    ? (opportunityNames.get(viewing.opportunityId) ?? '')
                    : '',
                },
                {
                  label: t('crm.tasks.project'),
                  value: viewing.projectId
                    ? (projectNames.get(viewing.projectId) ?? '')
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
          if (!next) setEditing(null);
        }}
        title={t('crm.tasks.editTitle')}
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
        <CrmSelectField
          label={t('crm.tasks.status')}
          name='edit-status'
          value={editForm.status}
          onChange={setEdit('status')}
          options={statusOptions}
        />
        <CrmDateField
          label={t('crm.tasks.dueAt')}
          name='edit-dueAt'
          value={parseDateOnly(editForm.dueAt)}
          onChange={(date) => setEdit('dueAt')(dateToDateOnly(date))}
          placeholder={t('crm.tasks.chooseDueDate')}
          clearLabel={t('crm.tasks.clearDueDate')}
        />
        <CrmSelectField
          label={t('crm.tasks.company')}
          name='edit-companyId'
          value={editForm.companyId}
          onChange={setEdit('companyId')}
          options={companyOptions}
        />
        <CrmSelectField
          label={t('crm.tasks.opportunity')}
          name='edit-opportunityId'
          value={editForm.opportunityId}
          onChange={setEdit('opportunityId')}
          options={opportunityOptions}
        />
        <CrmSelectField
          label={t('crm.tasks.project')}
          name='edit-projectId'
          value={editForm.projectId}
          onChange={setEdit('projectId')}
          options={projectOptions}
        />
        <CrmTextAreaField
          label={t('crm.tasks.description')}
          name='edit-description'
          value={editForm.description}
          onChange={setEdit('description')}
        />
      </CrmFormDialog>
    </PageContainer>
  );
}
