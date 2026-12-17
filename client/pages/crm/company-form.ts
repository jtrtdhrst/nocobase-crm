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
 * Registry answers the company form may show, named like the form fields.
 * `address` is deliberately absent: the registry's working address belongs to
 * `workingAddress` and never replaces the CRM-owned address.
 */
export const REGISTRY_FORM_FIELDS = [
  'name',
  'regon',
  'krs',
  'vatStatus',
  'workingAddress',
  'residenceAddress',
] as const;

export type RegistryFormField = (typeof REGISTRY_FORM_FIELDS)[number];

/**
 * The create payload carries what the user edited, plus the required name: a
 * value filled by the registry preview is not a manual entry, and the server's
 * lookup fills it again after the save. Fields the preview filled without a
 * later edit travel as `registryFields`, so the server does not record them as
 * manual.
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
  const registryFields = REGISTRY_FORM_FIELDS.filter(
    (field) => payload[field] !== undefined && !edited.has(field),
  );
  if (registryFields.length) payload.registryFields = registryFields;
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
