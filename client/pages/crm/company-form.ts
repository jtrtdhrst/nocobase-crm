import { nipValue, normalizeNip } from '#lib/nip';
import { companyRegistryPayload } from './company-registry.js';

/** Every editable company field as the form holds it, all text. */
export const EMPTY_COMPANY_FORM = {
  name: '',
  industry: '',
  email: '',
  phone: '',
  website: '',
  address: '',
  nip: '',
  regon: '',
  krs: '',
  legalForm: '',
  legalName: '',
  tradingName: '',
  businessStatus: '',
  businessStartDate: '',
  businessEndDate: '',
  primaryPkdCode: '',
  pkdCodes: '',
  activityAddresses: '',
  vatStatus: '',
  workingAddress: '',
  residenceAddress: '',
};

export type CompanyForm = typeof EMPTY_COMPANY_FORM;

/**
 * The create payload carries only what the user edited: a value filled by the
 * registry preview is not a manual entry, and the server's lookup fills it
 * again after the save. The name is required by the create contract.
 */
export function companyCreatePayload(
  values: CompanyForm,
  edited: ReadonlySet<string>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!edited.has(key) || !value) continue;
    if (key === 'pkdCodes' || key === 'activityAddresses') continue;
    payload[key] = key === 'nip' ? normalizeNip(value) : value;
  }
  const lists = companyRegistryPayload(values);
  if (edited.has('pkdCodes') && lists.pkdCodes.length) {
    payload.pkdCodes = lists.pkdCodes;
  }
  if (edited.has('activityAddresses') && lists.activityAddresses.length) {
    payload.activityAddresses = lists.activityAddresses;
  }
  if (values.name.trim()) payload.name = values.name.trim();
  return payload;
}

/**
 * The update payload carries only edited fields, so the server keeps its
 * provenance truthful. An emptied field is sent as null: clearing the NIP is
 * what clears its lookup-derived data.
 */
export function companyUpdatePayload(
  values: CompanyForm,
  edited: ReadonlySet<string>,
): Record<string, unknown> | null {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!edited.has(key)) continue;
    if (key === 'pkdCodes' || key === 'activityAddresses') continue;
    if (key === 'nip') {
      payload.nip = nipValue(value);
      continue;
    }
    payload[key] = value || null;
  }
  const lists = companyRegistryPayload(values);
  if (edited.has('pkdCodes')) payload.pkdCodes = lists.pkdCodes;
  if (edited.has('activityAddresses')) {
    payload.activityAddresses = lists.activityAddresses;
  }
  return Object.keys(payload).length ? payload : null;
}
