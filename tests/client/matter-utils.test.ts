import { describe, expect, it } from 'vitest';
import type {
  CrmLead,
  CrmMatter,
  CrmOpportunity,
} from '../../client/pages/crm/model.js';
import {
  formatMatterDate,
  matterClientLabel,
  matterStatusTone,
  resolveMatterClient,
  resolveMatterClosedAt,
} from '../../client/pages/crm/matter-utils.js';

const lead: CrmLead = {
  id: 'lead-1',
  title: 'Contract dispute',
  companyId: 'company-b',
  contactId: 'contact-b',
  labels: [],
  ownerId: 'user-1',
};

const opportunity: CrmOpportunity = {
  id: 'opportunity-1',
  title: 'Retainer',
  companyId: 'company-c',
  contactId: 'contact-c',
  stage: 'qualification',
  lifecycleVersion: 1,
  ownerId: 'user-1',
};

function matter(overrides: Partial<CrmMatter> = {}): CrmMatter {
  return {
    id: 'matter-1',
    matterNumber: 'M-1',
    title: 'Trademark filing',
    status: 'open',
    ownerId: 'user-1',
    openedAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

describe('matter status tone', () => {
  it('maps every known status and keeps an unknown one neutral', () => {
    expect(matterStatusTone('open')).toBe('info');
    expect(matterStatusTone('pending')).toBe('warning');
    expect(matterStatusTone('closed')).toBe('success');
    expect(matterStatusTone('archived')).toBe('neutral');
    expect(matterStatusTone(undefined)).toBe('neutral');
  });
});

describe('matter client inheritance', () => {
  it('keeps the client the matter owns', () => {
    expect(
      resolveMatterClient(
        {
          clientCompanyId: 'company-a',
          clientContactId: 'contact-a',
          leadId: 'lead-1',
        },
        lead,
        opportunity,
      ),
    ).toEqual({ clientCompanyId: 'company-a', clientContactId: 'contact-a' });
  });

  it('fills a missing client from the lead', () => {
    expect(resolveMatterClient({ leadId: 'lead-1' }, lead, undefined)).toEqual({
      clientCompanyId: 'company-b',
      clientContactId: 'contact-b',
      inheritedFrom: 'lead',
    });
  });

  it('prefers the lead and fills only the missing part', () => {
    expect(
      resolveMatterClient(
        { opportunityId: 'opportunity-1' },
        lead,
        opportunity,
      ),
    ).toMatchObject({
      clientCompanyId: 'company-b',
      clientContactId: 'contact-b',
    });
    expect(
      resolveMatterClient(
        { clientCompanyId: 'company-a', opportunityId: 'opportunity-1' },
        undefined,
        opportunity,
      ),
    ).toEqual({
      clientCompanyId: 'company-a',
      clientContactId: 'contact-c',
      inheritedFrom: 'opportunity',
    });
  });

  it('has nothing to inherit without a link', () => {
    expect(resolveMatterClient({}, undefined, undefined)).toEqual({
      clientCompanyId: '',
      clientContactId: '',
    });
  });
});

describe('matter client label', () => {
  const names = {
    companyNames: new Map([['company-b', 'Beta Sp. z o.o.']]),
    contactNames: new Map([['contact-b', 'Ada Nowak']]),
  };

  it('names both parts and marks an inherited client', () => {
    expect(
      matterClientLabel(
        matter({ leadId: 'lead-1' }),
        names,
        new Map([['lead-1', lead]]),
        new Map(),
      ),
    ).toEqual({
      label: 'Beta Sp. z o.o. · Ada Nowak',
      inheritedFrom: 'lead',
    });
  });

  it('is empty when there is no client', () => {
    expect(
      matterClientLabel(
        matter(),
        { companyNames: new Map(), contactNames: new Map() },
        new Map(),
        new Map(),
      ),
    ).toEqual({ label: '' });
  });
});

describe('matter closed date', () => {
  const now = '2026-12-20T12:00:00.000Z';
  const closedAt = '2026-01-02T03:04:05.000Z';

  it('keeps the date of a matter that was already closed', () => {
    expect(
      resolveMatterClosedAt({ status: 'closed', closedAt }, 'closed', now),
    ).toBe(closedAt);
    expect(
      resolveMatterClosedAt({ status: 'closed' }, 'closed', now),
    ).toBeNull();
  });

  it('sets the date only when the matter becomes closed', () => {
    expect(
      resolveMatterClosedAt({ status: 'open', closedAt: null }, 'closed', now),
    ).toBe(now);
    expect(resolveMatterClosedAt({ status: 'pending' }, 'closed', now)).toBe(
      now,
    );
  });

  it('clears the date when the matter reopens', () => {
    expect(
      resolveMatterClosedAt({ status: 'closed', closedAt }, 'open', now),
    ).toBeNull();
    expect(
      resolveMatterClosedAt({ status: 'closed', closedAt }, 'pending', now),
    ).toBeNull();
  });
});

describe('matter date formatting', () => {
  it('formats a stored date and hides an invalid one', () => {
    expect(formatMatterDate('2026-12-01T08:00:00.000Z', 'en-US')).not.toBe('');
    expect(formatMatterDate('not-a-date', 'en-US')).toBe('');
    expect(formatMatterDate(null, 'en-US')).toBe('');
  });
});
