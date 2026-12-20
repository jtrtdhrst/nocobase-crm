import type { CrmProjectView } from './model.js';

/** One date in the interface language, or a dash for a missing or invalid value. */
export function formatProjectDateTime(
  value: string | null | undefined,
  locale: string,
): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

export interface ProjectClientLink {
  readonly label: string;
  readonly to: string;
}

/**
 * The client of a project as one link: the company when the project has one,
 * else the contact person. The list, the preview and the detail page all show
 * the same client through this helper and `crm.projects.client`.
 */
export function projectClient(
  view: Pick<CrmProjectView, 'company' | 'contact'>,
): ProjectClientLink | undefined {
  if (view.company) {
    return {
      label: view.company.name,
      to: `/crm/customers/company/${encodeURIComponent(view.company.id)}`,
    };
  }
  if (view.contact) {
    return {
      label: `${view.contact.firstName} ${view.contact.lastName}`,
      to: `/crm/customers/contact/${encodeURIComponent(view.contact.id)}`,
    };
  }
  return undefined;
}
