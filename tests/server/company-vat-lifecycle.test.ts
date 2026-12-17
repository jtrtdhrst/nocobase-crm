import { describe, expect, it, vi } from 'vitest';
import { createLifecycleTestKit } from '@nocobase/lifecycle/testing';

import {
  COMPANY_VAT_LIFECYCLE,
  companyVatLifecycle,
  registryClearValues,
  vatLookupInput,
} from '../../server/lifecycles/company-vat.js';
import {
  VatRegistryError,
  type VatRegistryLookup,
  type VatRegistryService,
} from '../../server/providers/vat-registry.js';

const NIP = '0100000005';
const NEXT_NIP = '0100001370';
const DATE = '2026-12-16';
const NOW = '2026-12-16T10:00:00Z';

function found(
  nip: string,
  overrides: Partial<VatRegistryLookup['subject'] & object> = {},
): VatRegistryLookup {
  return {
    kind: 'found',
    nip,
    date: DATE,
    completedAt: `${DATE}T10:00:01.000Z`,
    requestId: `req-${nip}`,
    subject: {
      nip,
      name: `Registry ${nip}`,
      regon: '1234567890',
      krs: '5260001245',
      statusVat: 'VAT REG',
      workingAddress: `Working ${nip}`,
      residenceAddress: `Residence ${nip}`,
      ...overrides,
    },
  };
}

function registryError(code: string, retryable: boolean): VatRegistryError {
  return new VatRegistryError(
    code,
    `The VAT registry returned ${code}.`,
    retryable,
    DATE,
    `${DATE}T10:00:01.000Z`,
  );
}

function setup(lookup: VatRegistryService['lookup']) {
  const registry: VatRegistryService = { lookup: vi.fn(lookup) };
  const kit = createLifecycleTestKit(companyVatLifecycle, {
    services: { registry },
    retries: 'immediate',
    now: NOW,
  });
  return { kit, registry };
}

async function started(
  kit: ReturnType<typeof setup>['kit'],
  values: Record<string, unknown> = {},
) {
  return kit.start({ nip: NIP, vatLookupGeneration: 0, ...values });
}

describe('company VAT lifecycle', () => {
  it('enriches mapped fields once and settles without further transitions', async () => {
    const { kit, registry } = setup(async (nip) => found(nip));
    const company = await started(kit, { name: 'Typed name' });
    expect(company.vatLookupStatus).toBe('notRequested');

    const enriched = await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>, [
        'name',
      ]),
    );

    expect(enriched.vatLookupStatus).toBe('enriched');
    // The name the user typed is kept; registry values fill the rest.
    expect(enriched.name).toBe('Typed name');
    expect(enriched.regon).toBe('1234567890');
    expect(enriched.krs).toBe('5260001245');
    expect(enriched.vatStatus).toBe('VAT REG');
    expect(enriched.workingAddress).toBe(`Working ${NIP}`);
    expect(enriched.residenceAddress).toBe(`Residence ${NIP}`);
    expect(enriched.vatLookupDate).toBe(DATE);
    expect(enriched.vatRequestId).toBe(`req-${NIP}`);
    expect(enriched.vatLookupCompletedAt).toBe(`${DATE}T10:00:01.000Z`);
    expect(enriched.vatLookupGeneration).toBe(1);

    // One registry call and no loop: the enrichment update does not request
    // another lookup or fire another transition.
    expect(registry.lookup).toHaveBeenCalledTimes(1);
    expect(await kit.history(company)).toEqual([
      '$create',
      'requestLookup',
      'startLookup',
      'completeLookup',
    ]);
    expect(enriched.vatLookupStatus).toBe('enriched');
  });

  it('retries a transient failure and applies the result once', async () => {
    let attempts = 0;
    const { kit, registry } = setup(async (nip) => {
      attempts += 1;
      if (attempts < 3) throw registryError('VAT_REGISTRY_HTTP_503', true);
      return found(nip);
    });
    const company = await started(kit);

    const enriched = await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );

    expect(enriched.vatLookupStatus).toBe('enriched');
    expect(enriched.name).toBe(`Registry ${NIP}`);
    expect(registry.lookup).toHaveBeenCalledTimes(3);
    const runs = await kit.effectRuns(company);
    expect(runs.map((run) => run.status)).toEqual(['succeeded', 'succeeded']);
    expect(runs.at(-1)?.attempts).toBe(3);
  });

  it('marks the lookup failed after retries are exhausted and keeps company data', async () => {
    const { kit, registry } = setup(async () => {
      throw registryError('VAT_REGISTRY_HTTP_429', true);
    });
    const company = await started(kit);

    const failed = await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );

    expect(failed.vatLookupStatus).toBe('failed');
    expect(failed.vatLookupError).toBe('VAT_REGISTRY_HTTP_429');
    // Nothing the registry did not return is overwritten.
    expect(failed.name).toBeUndefined();
    expect(failed.regon).toBeUndefined();
    expect(registry.lookup).toHaveBeenCalledTimes(3);
    expect((await kit.effectRuns(company)).at(-1)?.attempts).toBe(3);
  });

  it('does not retry a definitive failure', async () => {
    const { kit, registry } = setup(async () => {
      throw registryError('VAT_REGISTRY_HTTP_400', false);
    });
    const company = await started(kit);

    const failed = await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );

    expect(failed.vatLookupStatus).toBe('failed');
    expect(failed.vatLookupError).toBe('VAT_REGISTRY_HTTP_400');
    expect(registry.lookup).toHaveBeenCalledTimes(1);
  });

  it('rejects a stale result when the NIP changes mid-request', async () => {
    let releaseFirst!: (value: VatRegistryLookup) => void;
    let firstStarted!: () => void;
    const firstLookupStarted = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const firstResult = new Promise<VatRegistryLookup>((resolve) => {
      releaseFirst = resolve;
    });
    const calls: string[] = [];
    const { kit } = setup(async (nip) => {
      calls.push(nip);
      if (nip === NIP) {
        firstStarted();
        return firstResult;
      }
      return found(nip);
    });
    const company = await started(kit);

    const pendingFirst = kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );
    await firstLookupStarted;

    kit.update(company, { nip: NEXT_NIP });
    const second = await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(
        NEXT_NIP,
        kit.get(company) as unknown as Record<string, unknown>,
      ),
    );
    expect(second.vatLookupStatus).toBe('enriched');
    expect(second.nip).toBe(NEXT_NIP);

    // The first request answers after the company moved on; its values must
    // not be applied and must not start another lookup.
    releaseFirst(found(NIP, { name: 'Stale name' }));
    await pendingFirst;

    const settled = kit.get(company);
    expect(settled.nip).toBe(NEXT_NIP);
    expect(settled.name).toBe(`Registry ${NEXT_NIP}`);
    expect(settled.vatLookupStatus).toBe('enriched');
    expect(calls).toEqual([NIP, NEXT_NIP]);
    expect(settled.vatLookupGeneration).toBe(2);
  });

  it('keeps a field edited by the user after the last registry write', async () => {
    const { kit } = setup(async (nip) =>
      found(nip, { name: 'Registry name', regon: '1111111111' }),
    );
    const company = await started(kit);
    await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );
    expect(kit.get(company).name).toBe('Registry name');

    kit.update(company, { name: 'User edited', regon: '2222222222' });
    const refreshed = await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(
        NIP,
        kit.get(company) as unknown as Record<string, unknown>,
      ),
    );

    expect(refreshed.name).toBe('User edited');
    expect(refreshed.regon).toBe('2222222222');
  });

  it('refuses to start a lookup for an invalid NIP without calling the registry', async () => {
    const { kit, registry } = setup(async (nip) => found(nip));
    const company = await started(kit);

    await expect(
      kit.fire(company, 'requestLookup', { requestedNip: '1234567890' }),
    ).rejects.toThrow();
    expect(registry.lookup).not.toHaveBeenCalled();
    expect(kit.get(company).vatLookupStatus).toBe('notRequested');
  });

  it('clears an emptied NIP back to notRequested', async () => {
    const { kit } = setup(async (nip) => found(nip));
    const company = await started(kit);
    await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );

    kit.update(company, { nip: null });
    const cleared = await kit.fire(company, 'clearNip', {});

    expect(cleared.vatLookupStatus).toBe('notRequested');
    expect(cleared.nip).toBeNull();
  });

  it('registers one lifecycle definition named for the companies collection', () => {
    expect(companyVatLifecycle.name).toBe(COMPANY_VAT_LIFECYCLE);
    expect(companyVatLifecycle.collection).toBe('crmCompanies');
    expect(companyVatLifecycle.initial).toBe('notRequested');
  });

  it('validates the NIP through the create check', async () => {
    const { kit } = setup(async (nip) => found(nip));
    await expect(
      kit.start({ nip: '1234567890', vatLookupGeneration: 0 }),
    ).rejects.toThrow();
  });

  it('clears only registry-derived values when the NIP is removed', async () => {
    const { kit } = setup(async (nip) => found(nip));
    const company = await started(kit, { name: 'Typed name' });
    await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );
    expect(kit.get(company).regon).toBe('1234567890');

    // A person edits a mapped field after the lookup wrote it; another
    // module owns a field the registry never touches.
    kit.update(company, { name: 'Manual name', legalName: 'Other source' });
    kit.update(company, { nip: null });
    const cleared = await kit.fire(company, 'clearNip', {});

    expect(cleared.regon).toBeNull();
    expect(cleared.krs).toBeNull();
    expect(cleared.vatStatus).toBeNull();
    expect(cleared.workingAddress).toBeNull();
    expect(cleared.residenceAddress).toBeNull();
    expect(cleared.name).toBe('Manual name');
    expect(cleared.legalName).toBe('Other source');
    expect(cleared.vatLookupSnapshot).toBeNull();
    expect(cleared.vatLookupDate).toBeNull();
    expect(cleared.vatLookupCompletedAt).toBeNull();
    expect(cleared.vatRequestId).toBeNull();
  });

  it('does not erase a value when a later registry answer omits the field', async () => {
    let answer = found(NIP);
    const { kit } = setup(async () => answer);
    const company = await started(kit);
    await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );
    expect(kit.get(company).regon).toBe('1234567890');

    answer = found(NIP, { regon: undefined });
    const second = await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(
        NIP,
        kit.get(company) as unknown as Record<string, unknown>,
      ),
    );

    expect(second.regon).toBe('1234567890');
  });

  it('clears the previous company values before a NIP change fills new ones', async () => {
    const { kit } = setup(async (nip) =>
      nip === NEXT_NIP
        ? found(NEXT_NIP, { regon: '3333333333', krs: '4444444444' })
        : found(nip, { regon: '1111111111', krs: '2222222222' }),
    );
    const company = await started(kit);
    await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );
    expect(kit.get(company).regon).toBe('1111111111');

    kit.update(company, { nip: NEXT_NIP });
    const current = kit.get(company) as unknown as Record<string, unknown>;
    const nextRecord = {
      ...current,
      ...registryClearValues(current),
      vatLookupSnapshot: null,
    };
    const changed = await kit.fire(company, 'requestLookup', {
      ...vatLookupInput(NEXT_NIP, nextRecord),
      clearPrevious: true,
    });

    expect(changed.nip).toBe(NEXT_NIP);
    expect(changed.regon).toBe('3333333333');
    expect(changed.krs).toBe('4444444444');
  });

  it('leaves no previous registry data when the new NIP is not found', async () => {
    const { kit } = setup(async (nip) =>
      nip === NEXT_NIP
        ? { ...found(nip), kind: 'notFound', subject: undefined }
        : found(nip),
    );
    const company = await started(kit);
    await kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );
    expect(kit.get(company).regon).toBe('1234567890');

    kit.update(company, { nip: NEXT_NIP });
    const current = kit.get(company) as unknown as Record<string, unknown>;
    const nextRecord = {
      ...current,
      ...registryClearValues(current),
      vatLookupSnapshot: null,
    };
    const changed = await kit.fire(company, 'requestLookup', {
      ...vatLookupInput(NEXT_NIP, nextRecord),
      clearPrevious: true,
    });

    expect(changed.vatLookupStatus).toBe('notFound');
    expect(changed.regon).toBeNull();
    expect(changed.krs).toBeNull();
    expect(changed.vatStatus).toBeNull();
  });

  it('discards an answer that arrives after the NIP was cleared', async () => {
    let release!: (value: VatRegistryLookup) => void;
    let startedLookup!: () => void;
    const lookupStarted = new Promise<void>((resolve) => {
      startedLookup = resolve;
    });
    const answer = new Promise<VatRegistryLookup>((resolve) => {
      release = resolve;
    });
    const { kit } = setup(async (nip) => {
      if (nip !== NIP) return found(nip);
      startedLookup();
      return answer;
    });
    const company = await started(kit, { name: 'Typed name' });

    const pending = kit.fire(
      company,
      'requestLookup',
      vatLookupInput(NIP, company as unknown as Record<string, unknown>),
    );
    await lookupStarted;

    // The clearing write is started while the lookup is still in flight; the
    // kit serializes record transitions, so the answer is released first and
    // both settle afterwards.
    kit.update(company, { nip: null });
    const clearing = kit.fire(company, 'clearNip', {});
    release(found(NIP, { name: 'Late name' }));
    await pending;
    await clearing;

    const settled = kit.get(company);
    expect(settled.nip).toBeNull();
    expect(settled.name).toBe('Typed name');
    expect(settled.regon).toBeUndefined();
    expect(settled.vatLookupStatus).toBe('notRequested');
  });
});
