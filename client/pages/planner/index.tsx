import { useApiClient, useToaster } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { UsersClient } from '@nocobase/app-plugin-users/client/user-client';
import { useLocale, useTranslation } from '@nocobase/i18n/client';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { Alert, AlertDescription } from '#components/ui/alert';
import { Button } from '#components/ui/button';
import { BacklogPanel } from './backlog-panel.js';
import {
  BlockDialog,
  CreateTaskDialog,
  TaskPreviewDialog,
  type PersonOption,
} from './planner-dialogs.js';
import {
  createPlannerTask,
  deletePlannerBlock,
  errorMessage,
  getPlannerBoard,
  getPlannerOptions,
  isPermissionError,
  isVersionConflict,
  movePlannerBlock,
  schedulePlannerTask,
  type PlannerBlock,
  type PlannerBlockResult,
  type PlannerOptions,
  type PlannerTask,
  type PlannerTaskInput,
} from './model.js';
import { WeekGrid } from './week-grid.js';
import {
  DEFAULT_BLOCK_MINUTES,
  SNAP_MINUTES,
  addDays,
  addMinutes,
  browserTimeZone,
  formatWeekRange,
  overlaps,
  snapMinutes,
  startOfWeek,
} from './week.js';

const EMPTY_OPTIONS: PlannerOptions = {
  companies: [],
  opportunities: [],
  contacts: [],
};

interface BlockDialogState {
  readonly task: PlannerTask;
  readonly block: PlannerBlock | null;
  readonly defaultStart: Date | null;
}

export default function PlannerPage(): ReactElement {
  const { t } = useTranslation();
  const { locale } = useLocale();
  const api = useApiClient();
  const toaster = useToaster();
  const { can: canSchedule } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'schedule',
  });
  const { can: canCreate } = useCan({
    resource: { type: 'composite', id: 'crm.tasks' },
    action: 'create',
  });

  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [tasks, setTasks] = useState<readonly PlannerTask[]>([]);
  const [blocks, setBlocks] = useState<readonly PlannerBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('all');
  const [people, setPeople] = useState<readonly PersonOption[]>([]);
  const [options, setOptions] = useState<PlannerOptions>(EMPTY_OPTIONS);
  const [createSlot, setCreateSlot] = useState<Date | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [previewTask, setPreviewTask] = useState<PlannerTask | null>(null);
  const [blockDialog, setBlockDialog] = useState<BlockDialogState | null>(null);
  const [blockSaving, setBlockSaving] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);
  const timezone = useMemo(() => browserTimeZone(), []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getPlannerBoard(
        api,
        addDays(weekStart, -45).toISOString(),
        addDays(weekStart, 46).toISOString(),
      );
      setTasks(data.tasks);
      setBlocks(data.blocks);
      setError(null);
    } catch (cause) {
      setError(
        isPermissionError(cause)
          ? t('crm.planner.permissionDenied')
          : t('crm.planner.loadFailed'),
      );
    } finally {
      setLoading(false);
    }
  }, [api, t, weekStart]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Loading the visible week is the effect's job.
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void new UsersClient(api).listScopeCandidates({ pageSize: 100 }).then(
      (page) => {
        if (active) {
          setPeople(page.items.map(({ id, name }) => ({ id, name })));
        }
      },
      () => {
        if (active) setPeople([]);
      },
    );
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    if (!canSchedule) return;
    let active = true;
    void getPlannerOptions(api).then(
      (data) => {
        if (active) setOptions(data);
      },
      () => {
        if (active) setOptions(EMPTY_OPTIONS);
      },
    );
    return () => {
      active = false;
    };
  }, [api, canSchedule]);

  const taskById = useMemo(
    () => new Map(tasks.map((task) => [task.id, task])),
    [tasks],
  );
  const scheduledTaskIds = useMemo(
    () => new Set(blocks.map((block) => block.taskId)),
    [blocks],
  );
  const backlog = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return tasks.filter(
      (task) =>
        task.status !== 'done' &&
        task.status !== 'cancelled' &&
        !scheduledTaskIds.has(task.id) &&
        (priority === 'all' || task.priority === priority) &&
        (needle.length === 0 ||
          task.subject.toLocaleLowerCase().includes(needle)),
    );
  }, [priority, scheduledTaskIds, search, tasks]);
  const weekBlocks = useMemo(
    () =>
      blocks.filter((block) =>
        overlaps(block.startAt, block.endAt, weekStart, addDays(weekStart, 7)),
      ),
    [blocks, weekStart],
  );
  const previewBlocks = useMemo(
    () =>
      previewTask
        ? blocks.filter((block) => block.taskId === previewTask.id)
        : [],
    [blocks, previewTask],
  );

  const replaceBlock = useCallback((next: PlannerBlock) => {
    setBlocks((current) =>
      current.map((block) => (block.id === next.id ? next : block)),
    );
  }, []);

  const persistBlock = useCallback(
    async (
      block: PlannerBlock,
      optimistic: { startAt: string; endAt: string },
      save: () => Promise<PlannerBlockResult>,
    ) => {
      const previous = block;
      setBlocks((current) =>
        current.map((row) =>
          row.id === block.id ? { ...row, ...optimistic } : row,
        ),
      );
      try {
        const result = await save();
        replaceBlock(result.block);
        if (result.overlaps.length > 0) {
          setNotice(
            t('crm.planner.overlapWarning', { count: result.overlaps.length }),
          );
        }
      } catch (cause) {
        setBlocks((current) =>
          current.map((row) => (row.id === block.id ? previous : row)),
        );
        setNotice(
          isVersionConflict(cause)
            ? t('crm.planner.versionConflict')
            : t('crm.planner.saveFailed'),
        );
        if (isVersionConflict(cause)) void load();
      }
    },
    [load, replaceBlock, t],
  );

  const moveBlock = useCallback(
    (block: PlannerBlock, start: Date) => {
      const duration = Date.parse(block.endAt) - Date.parse(block.startAt);
      const endAt = new Date(start.getTime() + duration);
      const startAt = start.toISOString();
      const endIso = endAt.toISOString();
      void persistBlock(block, { startAt, endAt: endIso }, () =>
        movePlannerBlock(api, block.id, {
          startAt,
          endAt: endIso,
          version: block.version,
        }),
      );
    },
    [api, persistBlock],
  );

  const resizeBlock = useCallback(
    (block: PlannerBlock, start: Date, end: Date) => {
      const startAt = start.toISOString();
      const endAt = end.toISOString();
      void persistBlock(block, { startAt, endAt }, () =>
        movePlannerBlock(api, block.id, {
          startAt,
          endAt,
          version: block.version,
        }),
      );
    },
    [api, persistBlock],
  );

  const dropTask = useCallback(
    async (taskId: string, start: Date) => {
      const task = taskById.get(taskId);
      const minutes = task?.timeEstimateMinutes ?? DEFAULT_BLOCK_MINUTES;
      try {
        const result = await schedulePlannerTask(api, {
          taskId,
          startAt: start.toISOString(),
          endAt: addMinutes(start, minutes).toISOString(),
          timezone,
        });
        setBlocks((current) => [...current, result.block]);
        if (result.overlaps.length > 0) {
          setNotice(
            t('crm.planner.overlapWarning', { count: result.overlaps.length }),
          );
        }
      } catch (cause) {
        setNotice(
          isPermissionError(cause)
            ? t('crm.planner.permissionDenied')
            : t('crm.planner.saveFailed'),
        );
      }
    },
    [api, taskById, timezone, t],
  );

  const openCreate = (slot: Date | null) => {
    setCreateSlot(slot);
    setCreateError(null);
    setCreateOpen(true);
  };

  const submitCreate = async (input: PlannerTaskInput): Promise<void> => {
    setCreating(true);
    setCreateError(null);
    try {
      const result = await createPlannerTask(api, input);
      setTasks((current) => [result.task, ...current]);
      const block = result.block;
      if (block) setBlocks((current) => [...current, block]);
      setCreateOpen(false);
      toaster.show({ type: 'success', title: t('crm.planner.taskCreated') });
    } catch (cause) {
      setCreateError(errorMessage(cause) || t('crm.planner.taskCreateFailed'));
    } finally {
      setCreating(false);
    }
  };

  const openBlockCreate = (task: PlannerTask) => {
    const next = new Date();
    next.setMinutes(snapMinutes(next.getMinutes()) + SNAP_MINUTES, 0, 0);
    setBlockError(null);
    setBlockDialog({ task, block: null, defaultStart: next });
  };

  const openBlockEdit = (block: PlannerBlock) => {
    const task = taskById.get(block.taskId);
    if (!task) return;
    setBlockError(null);
    setBlockDialog({ task, block, defaultStart: null });
  };

  const saveBlock = async (start: Date, end: Date): Promise<void> => {
    if (!blockDialog) return;
    setBlockSaving(true);
    setBlockError(null);
    try {
      if (blockDialog.block) {
        const result = await movePlannerBlock(api, blockDialog.block.id, {
          startAt: start.toISOString(),
          endAt: end.toISOString(),
          version: blockDialog.block.version,
        });
        replaceBlock(result.block);
      } else {
        const result = await schedulePlannerTask(api, {
          taskId: blockDialog.task.id,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
          timezone,
        });
        setBlocks((current) => [...current, result.block]);
        if (result.overlaps.length > 0) {
          setNotice(
            t('crm.planner.overlapWarning', { count: result.overlaps.length }),
          );
        }
      }
      setBlockDialog(null);
      toaster.show({ type: 'success', title: t('crm.planner.blockSaved') });
    } catch (cause) {
      setBlockError(
        isVersionConflict(cause)
          ? t('crm.planner.versionConflict')
          : errorMessage(cause) || t('crm.planner.saveFailed'),
      );
    } finally {
      setBlockSaving(false);
    }
  };

  const removeBlock = async (): Promise<void> => {
    if (!blockDialog?.block) return;
    setBlockSaving(true);
    setBlockError(null);
    try {
      await deletePlannerBlock(api, blockDialog.block.id);
      setBlocks((current) =>
        current.filter((block) => block.id !== blockDialog.block?.id),
      );
      setBlockDialog(null);
      toaster.show({ type: 'success', title: t('crm.planner.blockDeleted') });
    } catch (cause) {
      setBlockError(errorMessage(cause) || t('crm.planner.deleteFailed'));
    } finally {
      setBlockSaving(false);
    }
  };

  const assigneeName = (task: PlannerTask): string =>
    people.find((person) => person.id === task.assigneeId)?.name ?? '';
  const companyName = (task: PlannerTask): string =>
    options.companies.find((company) => company.id === task.companyId)?.name ??
    '';

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.planner.title')}
        description={t('crm.planner.description')}
        actions={
          canCreate ? (
            <Button onClick={() => openCreate(null)}>
              <Plus data-icon='inline-start' />
              {t('crm.planner.newTask')}
            </Button>
          ) : null
        }
      />
      {error ? (
        <Alert variant='destructive' role='alert'>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            {error}
            <Button variant='outline' size='sm' onClick={() => void load()}>
              {t('crm.planner.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <Alert role='status'>
          <AlertDescription className='flex flex-wrap items-center gap-2'>
            {notice}
            <Button variant='ghost' size='sm' onClick={() => setNotice(null)}>
              {t('crm.dismiss')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className='flex min-w-0 flex-col gap-4 lg:flex-row'>
        <BacklogPanel
          tasks={backlog}
          search={search}
          priority={priority}
          canSchedule={canSchedule}
          onSearch={setSearch}
          onPriority={setPriority}
          onOpenTask={setPreviewTask}
          onScheduleTask={openBlockCreate}
        />
        <section className='min-w-0 flex-1 space-y-3'>
          <div className='flex flex-wrap items-center gap-2'>
            <Button
              variant='outline'
              size='icon-sm'
              aria-label={t('crm.planner.previousWeek')}
              title={t('crm.planner.previousWeek')}
              onClick={() => setWeekStart((current) => addDays(current, -7))}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant='outline'
              size='sm'
              onClick={() => setWeekStart(startOfWeek(new Date()))}
            >
              {t('crm.planner.today')}
            </Button>
            <Button
              variant='outline'
              size='icon-sm'
              aria-label={t('crm.planner.nextWeek')}
              title={t('crm.planner.nextWeek')}
              onClick={() => setWeekStart((current) => addDays(current, 7))}
            >
              <ChevronRight />
            </Button>
            <h2 className='flex items-center gap-1 text-sm font-semibold'>
              <CalendarDays aria-hidden='true' className='size-4' />
              {formatWeekRange(weekStart, locale)}
            </h2>
            <span className='text-xs text-muted-foreground'>
              {t('crm.planner.timezone', { timezone })}
            </span>
          </div>
          {loading ? (
            <p className='text-sm text-muted-foreground'>
              {t('crm.planner.loading')}
            </p>
          ) : null}
          <WeekGrid
            weekStart={weekStart}
            locale={locale}
            now={now}
            blocks={weekBlocks}
            taskById={taskById}
            canCreate={canCreate}
            canSchedule={canSchedule}
            onCreateAt={openCreate}
            onOpenBlock={(block) => {
              // A block is a reference to its task: the click opens the task
              // preview, where every block of the task is listed and edited.
              const task = taskById.get(block.taskId);
              if (task) setPreviewTask(task);
            }}
            onDropTask={(taskId, start) => void dropTask(taskId, start)}
            onMoveBlock={moveBlock}
            onResizeBlock={resizeBlock}
          />
        </section>
      </div>
      {createOpen ? (
        <CreateTaskDialog
          key={createSlot?.toISOString() ?? 'no-slot'}
          open={createOpen}
          onOpenChange={setCreateOpen}
          slot={createSlot}
          people={people}
          companies={options.companies}
          opportunities={options.opportunities}
          contacts={options.contacts}
          error={createError}
          submitting={creating}
          locale={locale}
          onSubmit={submitCreate}
        />
      ) : null}
      <TaskPreviewDialog
        open={previewTask !== null}
        onOpenChange={(next) => {
          if (!next) setPreviewTask(null);
        }}
        task={previewTask}
        blocks={previewBlocks}
        assigneeName={previewTask ? assigneeName(previewTask) : ''}
        companyName={previewTask ? companyName(previewTask) : ''}
        locale={locale}
        canSchedule={canSchedule}
        onOpenBlock={(block) => {
          setPreviewTask(null);
          openBlockEdit(block);
        }}
        onSchedule={() => {
          if (!previewTask) return;
          const task = previewTask;
          setPreviewTask(null);
          openBlockCreate(task);
        }}
      />
      {blockDialog ? (
        <BlockDialog
          key={`${blockDialog.task.id}-${blockDialog.block?.id ?? blockDialog.defaultStart?.toISOString() ?? ''}`}
          open
          onOpenChange={(next) => {
            if (!next) setBlockDialog(null);
          }}
          task={blockDialog.task}
          block={blockDialog.block}
          defaultStart={blockDialog.defaultStart}
          error={blockError}
          saving={blockSaving}
          locale={locale}
          onSave={saveBlock}
          {...(blockDialog.block ? { onDelete: removeBlock } : {})}
        />
      ) : null}
    </PageContainer>
  );
}
