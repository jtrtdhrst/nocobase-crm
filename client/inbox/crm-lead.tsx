import { useApiClient, useToaster } from '@nocobase/app-client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  defineInboxRenderer,
  fetchInbox,
  type InboxSource,
} from '@nocobase/app-plugin-notification-in-app/client';
import { useSubmission } from '@nocobase/app-client';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '#components/ui/button';
import { PendingButton } from '#components/pending-button';
import { StatusBadge } from '#components/status-badge';
import { Mail } from 'lucide-react';
import { MAIL_REALTIME_TOPIC } from '@nocobase/app-plugin-mail/client';
import {
  convertCrmLead,
  getCrmLeadOptions,
  rejectCrmLead,
  type CrmLead,
} from '../pages/crm/model.js';

function unwrapRows<T>(body: unknown): T[] {
  if (Array.isArray(body)) return body as T[];
  const data = (body as { data?: unknown } | null)?.data;
  if (Array.isArray(data)) return data as T[];
  const nested = (data as { data?: unknown } | null)?.data;
  return Array.isArray(nested) ? (nested as T[]) : [];
}

async function fetchLeads(api: ReturnType<typeof useApiClient>): Promise<CrmLead[]> {
  const body = await api.request<unknown>({
    path: '/crmLeads/findMany',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return unwrapRows<CrmLead>(body);
}

export const crmLeadInboxSource: InboxSource = {
  id: 'crm-leads',
  notices: async (notificationIds, request) => {
    const leads = await fetchLeads(request.api as ReturnType<typeof useApiClient>);
    const byId = new Map(leads.map((lead) => [String(lead.id), lead]));
    let items: Awaited<ReturnType<typeof fetchInbox>>['data'] = [];
    try {
      const page = await fetchInbox(request.api as any, { pageSize: 100 });
      items = page.data;
    } catch {
      items = [];
    }
    const itemByNotification = new Map(items.map((item) => [item.notificationId, item]));
    return notificationIds.map((notificationId) => {
      const item = itemByNotification.get(notificationId);
      const lead = item?.sourceId ? byId.get(String(item.sourceId)) : undefined;
      const resolved = Boolean(lead?.convertedOpportunityId || lead?.rejectedAt);
      return {
        notificationId,
        source: 'crm-leads',
        kind: resolved ? 'info' : 'decision',
        type: 'mail-lead-captured',
        subject: null,
        decisionKey: resolved ? null : 'review',
        data: null,
        count: 1,
        resolvedAt: resolved ? new Date().toISOString() : null,
        outcome: lead?.convertedOpportunityId
          ? 'converted'
          : lead?.rejectedAt
            ? 'rejected'
            : null,
      };
    });
  },
  pending: async (request) => {
    const leads = await fetchLeads(request.api as ReturnType<typeof useApiClient>);
    const count = leads.filter(
      (lead) => !lead.convertedOpportunityId && !lead.rejectedAt && lead.sourceMailAccountId,
    ).length;
    return { decision: count };
  },
  refreshTopics: [MAIL_REALTIME_TOPIC],
};

export const crmLeadInboxRenderer = defineInboxRenderer<CrmLead | null>({
  kinds: ['crm.mail-lead-captured'],
  source: 'crm-leads',
  icon: () => Mail,
  useWording: () => ({
    label: () => 'Lead review',
    text: (entry, model) => ({
      title: model?.title ?? entry.item.title,
      sentence: model?.sourceMailSender ?? entry.item.body,
    }),
    outcome: (outcome) => (outcome === 'converted' ? 'Converted' : 'Rejected'),
  }),
  useModel: (entry) => {
    const api = useApiClient();
    const [lead, setLead] = useState<CrmLead | null>(null);
    useEffect(() => {
      const id = entry.item.sourceId;
      if (!id) return;
      let active = true;
      void fetchLeads(api).then((leads) => {
        if (!active) return;
        setLead(leads.find((item) => String(item.id) === String(id)) ?? null);
      });
      return () => {
        active = false;
      };
    }, [api, entry.item.sourceId]);
    return lead;
  },
  useCanAct: (_entry, model) => {
    if (!model) return { state: 'loading' };
    if (model.convertedOpportunityId || model.rejectedAt) {
      return { state: 'no', reason: 'Already decided.' };
    }
    return { state: 'yes' };
  },
  Actions: ({ model, onDecided }) => {
    const { t } = useTranslation();
    const api = useApiClient();
    const toaster = useToaster();
    const { session } = useAuthentication();
    const navigate = useNavigate();
    const userId = session?.user.id ? String(session.user.id) : '';
    const conversion = useSubmission({
      scope: `${userId || 'signed-in-user'}:crm.leads:convert:${model?.id ?? 'missing'}`,
    });
    const [rejecting, setRejecting] = useState(false);
    const leadId = model?.id;
    const convert = async () => {
      if (!leadId) return;
      try {
        await conversion.run({ leadId }, async (key, signal, input) => {
          await convertCrmLead(api, input.leadId, key, signal);
          return { saved: true };
        });
        onDecided();
        toaster.show({ type: 'success', title: t('crm.leads.conversionCreated') });
      } catch {
        toaster.show({ type: 'error', title: t('crm.leads.conversionFailed') });
      }
    };
    const reject = async () => {
      if (!leadId) return;
      setRejecting(true);
      try {
        await rejectCrmLead(api, leadId, `${Date.now()}.${crypto.randomUUID()}`, new AbortController().signal);
        onDecided();
        toaster.show({ type: 'success', title: t('crm.leads.rejected') });
      } catch {
        toaster.show({ type: 'error', title: t('crm.leads.rejectionFailed') });
      } finally {
        setRejecting(false);
      }
    };
    if (!leadId) return null;
    return (
      <div className='flex flex-wrap gap-2'>
        <Button
          type='button'
          size='sm'
          variant='outline'
          onClick={() => navigate(`/crm/opportunities/leads/${encodeURIComponent(leadId)}`)}
        >
          {t('crm.leads.editDetails')}
        </Button>
        <PendingButton type='button' size='sm' busy={conversion.submitting} disabled={!model?.companyId} onClick={() => void convert()}>
          {t('crm.leads.convert')}
        </PendingButton>
        <Button type='button' size='sm' variant='outline' disabled={rejecting} onClick={() => void reject()}>
          {rejecting ? t('crm.leads.rejecting') : t('crm.leads.reject')}
        </Button>
      </div>
    );
  },
  Body: ({ entry, model }) => {
    const { t } = useTranslation();
    return (
      <div className='grid gap-2 text-sm'>
        <div>{model?.sourceMailSender ?? '—'}</div>
        <div className='font-medium'>{model?.title ?? entry.item.title}</div>
        {model?.sourceMailReceivedAt ? (
          <div className='text-muted-foreground'>
            {new Date(model.sourceMailReceivedAt).toLocaleString()}
          </div>
        ) : null}
        <Link to='/mail' className='underline'>
          {t('crm.leads.openOriginalMail')}
        </Link>
      </div>
    );
  },
});
