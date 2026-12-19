import { useTranslation } from '@nocobase/i18n/client';
import type { ColumnDef } from '@tanstack/react-table';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DataTable } from '#components/data-table';
import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { RecordLink } from '#components/record-link';
import { RowActions } from '#components/row-actions';
import { StatusBadge } from '#components/status-badge';
import {
  useCrmRows,
  type CrmCompany,
  type CrmContact,
  type CrmOpportunity,
  type CrmProject,
} from './model.js';
import { CrmDetailDialog } from './shared.js';

const STATUS_TONES: Readonly<
  Record<string, 'neutral' | 'info' | 'warning' | 'success'>
> = {
  planned: 'info',
  in_progress: 'warning',
  on_hold: 'warning',
  completed: 'success',
  cancelled: 'neutral',
};

export default function CrmProjectsPage(): ReactElement {
  const { t } = useTranslation();
  const { rows, loading, error } = useCrmRows<CrmProject>('crmProjects');
  const companies = useCrmRows<CrmCompany>('crmCompanies');
  const contacts = useCrmRows<CrmContact>('crmContacts');
  const opportunities = useCrmRows<CrmOpportunity>('crmOpportunities');
  const [searchParams] = useSearchParams();
  const [viewing, setViewing] = useState<CrmProject | null>(null);

  const companyNames = useMemo(
    () => new Map(companies.rows.map((company) => [company.id, company.name])),
    [companies.rows],
  );
  const contactNames = useMemo(
    () =>
      new Map(
        contacts.rows.map((contact) => [
          contact.id,
          [contact.firstName, contact.lastName].filter(Boolean).join(' '),
        ]),
      ),
    [contacts.rows],
  );
  const opportunityTitles = useMemo(
    () =>
      new Map(
        opportunities.rows.map((opportunity) => [
          opportunity.id,
          opportunity.title,
        ]),
      ),
    [opportunities.rows],
  );

  const requestedId = searchParams.get('projectId');
  useEffect(() => {
    if (!requestedId) return;
    const requested = rows.find((row) => row.id === requestedId);
    // oxlint-disable-next-line react/set-state-in-effect -- Opening the linked record follows the rows loading.
    if (requested) setViewing(requested);
  }, [requestedId, rows]);

  const columns: ColumnDef<CrmProject>[] = [
    {
      accessorKey: 'title',
      header: t('crm.projects.name'),
      cell: ({ row }) => (
        <RecordLink to={`/crm/projects?projectId=${row.original.id}`}>
          {row.original.title}
        </RecordLink>
      ),
    },
    {
      id: 'client',
      header: t('crm.projects.client'),
      cell: ({ row }) =>
        (row.original.companyId && companyNames.get(row.original.companyId)) ||
        (row.original.contactId && contactNames.get(row.original.contactId)) ||
        '—',
    },
    {
      id: 'sourceOpportunity',
      header: t('crm.projects.sourceOpportunity'),
      cell: ({ row }) =>
        opportunityTitles.get(row.original.sourceOpportunityId) ??
        row.original.sourceOpportunityId,
    },
    {
      accessorKey: 'status',
      header: t('crm.projects.status'),
      cell: ({ row }) => (
        <StatusBadge tone={STATUS_TONES[row.original.status] ?? 'neutral'}>
          {t(`crm.projects.statuses.${row.original.status}`)}
        </StatusBadge>
      ),
    },
    {
      id: 'actions',
      header: () => <span className='sr-only'>{t('crm.actions')}</span>,
      cell: ({ row }) => (
        <RowActions
          label={t('crm.actionsFor', { subject: row.original.title })}
          actions={[
            {
              key: 'view',
              label: t('crm.view'),
              onClick: () => setViewing(row.original),
            },
            {
              key: 'opportunity',
              label: t('crm.projects.sourceOpportunity'),
              render: (
                <Link
                  to={`/crm/opportunities/${encodeURIComponent(row.original.sourceOpportunityId)}/drawer`}
                />
              ),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('crm.projects.title')}
        description={t('crm.projects.description')}
      />
      {error ? <p className='text-sm text-destructive'>{error}</p> : null}
      <DataTable columns={columns} data={rows} loading={loading} />
      <CrmDetailDialog
        open={viewing !== null}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
        title={viewing?.title ?? ''}
        fields={
          viewing
            ? [
                {
                  label: t('crm.projects.client'),
                  value:
                    (viewing.companyId &&
                      companyNames.get(viewing.companyId)) ||
                    (viewing.contactId &&
                      contactNames.get(viewing.contactId)) ||
                    '',
                },
                {
                  label: t('crm.projects.sourceOpportunity'),
                  value:
                    opportunityTitles.get(viewing.sourceOpportunityId) ??
                    viewing.sourceOpportunityId,
                },
                {
                  label: t('crm.projects.status'),
                  value: t(`crm.projects.statuses.${viewing.status}`),
                },
                {
                  label: t('crm.projects.description'),
                  value: viewing.description ?? '',
                },
                {
                  label: t('crm.projects.createdAt'),
                  value: viewing.createdAt ?? '',
                },
              ]
            : []
        }
      />
    </PageContainer>
  );
}
