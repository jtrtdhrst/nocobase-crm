import { useApiClient } from '@nocobase/app-client';
import { useCallback, useEffect, useRef, useState } from 'react';

import { isValidPolishNip, normalizeNip } from '#lib/nip';
import {
  REGISTRY_FORM_FIELDS,
  type RegistryFormField,
} from './company-form.js';

export type RegistryField = RegistryFormField;
export type RegistryPatch = Partial<Record<RegistryField, string>>;

export type NipLookupStatus =
  'idle' | 'fetching' | 'enriched' | 'notFound' | 'failed' | 'invalid';

/**
 * The fields a registry answer may fill: only values the source actually
 * returned (a missing field never blanks the form), only fields the user never
 * edited (typed before or during the request) and only fields unchanged since
 * the request started (a late answer cannot overwrite newer input).
 */
export function registryPatch(
  subject: unknown,
  current: Readonly<Record<string, string>>,
  started: Readonly<Record<string, string>>,
  edited: ReadonlySet<string> = new Set(),
): RegistryPatch {
  if (!subject || typeof subject !== 'object') return {};
  const answer = subject as Record<string, unknown>;
  const patch: Partial<Record<RegistryField, string>> = {};
  for (const field of REGISTRY_FORM_FIELDS) {
    const value = answer[field];
    if (typeof value !== 'string' || !value) continue;
    if (edited.has(field)) continue;
    if (current[field] !== started[field]) continue;
    patch[field] = value;
  }
  return patch;
}

export interface NipLookupOptions {
  /** The edited company; the server checks the caller may edit it. */
  readonly companyId?: string;
  /** Reads the form values as they are now, after any later user input. */
  readonly readValues: () => Readonly<Record<string, string>>;
  /** The fields the user edited, which a registry answer never replaces. */
  readonly editedFields?: () => ReadonlySet<string>;
  readonly onPatch: (patch: RegistryPatch) => void;
}

export interface NipLookup {
  readonly status: NipLookupStatus;
  /** Validates and previews one NIP; an empty NIP just resets the state. */
  lookup(nip: string): Promise<void>;
  /** Aborts any request in flight and returns to the idle state. */
  reset(): void;
}

/**
 * One registry preview per form dialog. The form is a preview only: the
 * server's VAT lifecycle owns what is persisted, so this hook never writes
 * through the API and only fills fields the user has not touched.
 */
export function useNipLookup({
  companyId,
  readValues,
  editedFields,
  onPatch,
}: NipLookupOptions): NipLookup {
  const api = useApiClient();
  const [status, setStatus] = useState<NipLookupStatus>('idle');
  const sequence = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    sequence.current += 1;
    controller.current?.abort();
    controller.current = null;
    setStatus('idle');
  }, []);

  useEffect(
    () => () => {
      sequence.current += 1;
      controller.current?.abort();
    },
    [],
  );

  const lookup = useCallback(
    async (rawNip: string): Promise<void> => {
      const nip = normalizeNip(rawNip);
      if (!nip) {
        reset();
        return;
      }
      if (!isValidPolishNip(nip)) {
        reset();
        setStatus('invalid');
        return;
      }
      sequence.current += 1;
      const seq = sequence.current;
      controller.current?.abort();
      const request = new AbortController();
      controller.current = request;
      const started = { ...readValues() };
      setStatus('fetching');
      try {
        const body = await api.request<{ data?: Record<string, unknown> }>({
          path: '/crmCompanies/lookupVat',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nip,
            ...(companyId ? { id: companyId } : {}),
          }),
          signal: request.signal,
        });
        if (seq !== sequence.current) return;
        const subject = body?.data?.subject;
        if (!subject) {
          setStatus('notFound');
          return;
        }
        onPatch(
          registryPatch(
            subject,
            readValues(),
            started,
            editedFields?.() ?? new Set(),
          ),
        );
        setStatus('enriched');
      } catch {
        if (seq !== sequence.current || request.signal.aborted) return;
        setStatus('failed');
      } finally {
        if (seq === sequence.current) controller.current = null;
      }
    },
    [api, companyId, editedFields, onPatch, readValues, reset],
  );

  return { status, lookup, reset };
}
