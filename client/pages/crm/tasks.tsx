import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState, type ReactElement } from 'react';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { StatusBadge } from '#components/status-badge';
import { Button } from '#components/ui/button';
import {
  createCrmRecord,
  updateCrmRecord,
  useCrmRows,
  type CrmCompany,
  type CrmOpportunity,
  type CrmTask,
} from './model.js';
import { CrmDetailDialog, CrmFormDialog, CrmRowActionButtons, CrmSelectField, CrmTextField } from './shared.js';

const EMPTY = {
  subject: '',
  description: '',
  dueAt: '',
  companyId: '',
  opportunityId: '',
};

const STATUS_TONES: Readonly<Record<string, 'neutral' | 'info' | 'warning' | 'success'>> = {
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
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const set =
    (key: keyof typeof EMPTY) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));
  const [viewing, setViewing] = useState<CrmTask | null>(null);
  const [editing, setEditing] = useState<CrmTask | null>(null);
  const [editForm, setEditForm] = useState({ subject: '', description: '', dueAt: '', status: 'open' });
  const setEdit =
    (key: 'subject' | 'description' | 'dueAt' | 'status') =>
    (value: string): void =>
      setEditForm((current) => ({ ...current, [key]: value }));
  const startEdit = (task: CrmTask): void => {
    setEditForm({
      subject: task.subject ?? '',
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
    () => companies.rows.map((company) => ({ value: company.id, label: company.name })),
    [companies.rows],
  );
  const opportunityOptions = useMemo(
    () => opportunities.rows.map((opportunity) => ({ value: opportunity.id, label: opportunity.title })),
    [opportunities.rows],
  );
  const statusOptions = useMemo(
    () =>
      ['open', 'in_progress', 'done', 'cancelled'].map((status) => ({
        value: status,
        label: t(`crm.status.${status}`),
      })),
    [t],
  );

  const columns: ColumnDef<CrmTask>[] = [
    { accessorKey: 'subject', header: t('crm.tasks.subject') },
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
      cell: ({ row }) => (row.original.dueAt ? row.original.dueAt.slice(0, 10) : '—'),
    },
    {
      accessorKey: 'companyId',
      header: t('crm.tasks.company'),
      cell: ({ row }) =>
        row.original.companyId ? (companyNames.get(row.original.companyId) ?? '—') : '—',
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => (
        <CrmRowActionButtons
          onView={() => setViewing(row.original)}
          onEdit={() => startEdit(row.original)}
        />
      ),
    },
  ];

  const submit = async (): Promise<void> => {
    await createCrmRecord(api, 'crmTasks', {
      subject: form.subject,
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
        actions={<Button onClick={() => setOpen(true)}>{t('crm.tasks.new')}</Button>}
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmFormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('crm.tasks.new')}
        onSubmit={submit}
      >
        <CrmTextField label={t('crm.tasks.subject')} name='subject' required value={form.subject} onChange={set('subject')} />
        <CrmTextField label={t('crm.tasks.description')} name='description' value={form.description} onChange={set('description')} />
        <CrmTextField label={t('crm.tasks.dueAt')} name='dueAt' type='date' value={form.dueAt} onChange={set('dueAt')} />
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
            setViewing(null);
          }
        }}
        title={viewing?.subject ?? ''}
        fields={
          viewing
            ? [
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
                  value: viewing.companyId ? (companyNames.get(viewing.companyId) ?? '') : '',
                },
                { label: t('crm.tasks.description'), value: viewing.description ?? '' },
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
        <CrmTextField label={t('crm.tasks.subject')} name='edit-subject' required value={editForm.subject} onChange={setEdit('subject')} />
        <CrmTextField label={t('crm.tasks.description')} name='edit-description' value={editForm.description} onChange={setEdit('description')} />
        <CrmTextField label={t('crm.tasks.dueAt')} name='edit-dueAt' type='date' value={editForm.dueAt} onChange={setEdit('dueAt')} />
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
