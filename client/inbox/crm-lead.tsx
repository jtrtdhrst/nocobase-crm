import { useApiClient, useToaster } from '@nocobase/app-client';
import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useCan } from '@nocobase/app-plugin-authorization/client';
import { useTranslation } from '@nocobase/i18n/client';
import {
  defineInboxRenderer,
  fetchInbox,
  type InboxItem,
  type InboxSource,
} from '@nocobase/app-plugin-notification-in-app/client';
import { useSubmission, createUuid } from '@nocobase/app-client';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '#components/ui/button';
import { PendingButton } from '#components/pending-button';
import { Mail } from 'lucide-react';
import { MAIL_REALTIME_TOPIC } from '@nocobase/app-plugin-mail/client';
import {
  convertCrmLead,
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

async function fetchLeads(
  api: ReturnType<typeof useApiClient>,
): Promise<CrmLead[]> {
  const body = await api.request<unknown>({
    path: '/crmLeads/findMany',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return unwrapRows<CrmLead>(body);
}

async function fetchInboxItems(
  api: ReturnType<typeof useApiClient>,
): Promise<readonly InboxItem[]> {
  // The inbox pages its items; a notice can be on any later page, so
  // collect every page before matching notification ids.
  const items: InboxItem[] = [];
  let token: string | undefined;
  do {
    const page = await fetchInbox(api, {
      pageSize: 100,
      ...(token ? { pageToken: token } : {}),
    });
    items.push(...page.data);
    token = page.nextPageToken;
  } while (token);
  return items;
}

export const crmLeadInboxSource: InboxSource = {
  id: 'crm-leads',
  notices: async (notificationIds, request) => {
    const leads = await fetchLeads(request.api);
    const byId = new Map(leads.map((lead) => [String(lead.id), lead]));
    const items = await fetchInboxItems(request.api).catch(
      () => [] as readonly InboxItem[],
    );
    const itemByNotification = new Map(
      items.map((item) => [item.notificationId, item]),
    );
    return notificationIds.map((notificationId) => {
      const item = itemByNotification.get(notificationId);
      const lead = item?.sourceId ? byId.get(String(item.sourceId)) : undefined;
      const resolved = Boolean(
        lead?.convertedOpportunityId || lead?.rejectedAt,
      );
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
    const leads = await fetchLeads(request.api);
    const count = leads.filter(
      (lead) =>
        !lead.convertedOpportunityId &&
        !lead.rejectedAt &&
        lead.sourceMailAccountId,
    ).length;
    return { decision: count };
  },
  refreshTopics: [MAIL_REALTIME_TOPIC],
};

export const crmLeadInboxRenderer = defineInboxRenderer<CrmLead | null>({
  kinds: ['crm.mail-lead-captured'],
  source: 'crm-leads',
  icon: () => Mail,
  useWording: () => {
    const { t } = useTranslation();
    return {
      label: () => t('crm.inbox.leadReviewLabel'),
      text: (entry, model) => ({
        title: model?.title ?? entry.item.title,
        sentence: model?.sourceMailSender ?? entry.item.body,
      }),
      outcome: (outcome) =>
        outcome === 'converted'
          ? t('crm.inbox.leadOutcomeConverted')
          : t('crm.inbox.leadOutcomeRejected'),
    };
  },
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
    const { t } = useTranslation();
    if (!model) return { state: 'loading' };
    if (model.convertedOpportunityId || model.rejectedAt) {
      return { state: 'no', reason: t('crm.inbox.alreadyDecided') };
    }
    return { state: 'yes' };
  },
  Actions: ({ model, onDecided }) => {
    const { t } = useTranslation();
    const api = useApiClient();
    const toaster = useToaster();
    const { session } = useAuthentication();
    const navigate = useNavigate();
    const { can: canEditLead } = useCan({
      resource: { type: 'composite', id: 'crm.leads' },
      action: 'edit',
    });
    const { can: canConvertLead } = useCan({
      resource: { type: 'composite', id: 'crm.leads' },
      action: 'convert',
    });
    const { can: canCreateOpportunity } = useCan({
      resource: { type: 'composite', id: 'crm.opportunities' },
      action: 'create',
    });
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
        toaster.show({
          type: 'success',
          title: t('crm.leads.conversionCreated'),
        });
      } catch {
        toaster.show({ type: 'error', title: t('crm.leads.conversionFailed') });
      }
    };
    const reject = async () => {
      if (!leadId) return;
      setRejecting(true);
      try {
        await rejectCrmLead(
          api,
          leadId,
          `${Date.now()}.${createUuid()}`,
          new AbortController().signal,
        );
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
        {canEditLead ? (
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={() => {
              void navigate(`/crm/leads/${encodeURIComponent(leadId)}`);
            }}
          >
            {t('crm.leads.editDetails')}
          </Button>
        ) : null}
        {canConvertLead && canCreateOpportunity ? (
          <PendingButton
            type='button'
            size='sm'
            busy={conversion.submitting}
            disabled={!model?.companyId}
            onClick={() => void convert()}
          >
            {t('crm.leads.convert')}
          </PendingButton>
        ) : null}
        {canEditLead ? (
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={rejecting}
            onClick={() => void reject()}
          >
            {rejecting ? t('crm.leads.rejecting') : t('crm.leads.reject')}
          </Button>
        ) : null}
      </div>
    );
  },
  Body: ({ entry, model }) => {
    const { t } = useTranslation();
    return (
      <div className='grid gap-2 text-sm'>
        <div>{model?.sourceMailSender ?? t('crm.leads.emptyValue')}</div>
        <div className='font-medium'>{model?.title ?? entry.item.title}</div>
        {model?.sourceMailReceivedAt ? (
          <div className='text-muted-foreground'>
            {t('crm.leads.sourceReceivedAt')}:{' '}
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
