import type { CrmContact, CrmProject, CrmProjectView } from './model.js';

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

function clientLink(
  company: { readonly id: string; readonly name: string } | null | undefined,
  contact:
    | {
        readonly id: string;
        readonly firstName: string;
        readonly lastName: string;
      }
    | null
    | undefined,
): ProjectClientLink | undefined {
  if (company?.name) {
    return {
      label: company.name,
      to: `/crm/customers/company/${encodeURIComponent(company.id)}`,
    };
  }
  if (contact) {
    return {
      label: `${contact.firstName} ${contact.lastName}`,
      to: `/crm/customers/contact/${encodeURIComponent(contact.id)}`,
    };
  }
  return undefined;
}

/**
 * The client of a project as one link: the company when the project has one,
 * else the contact person. The list, the preview and the detail page all show
 * the same client through this helper and `crm.projects.client`.
 */
export function projectClient(
  view: Pick<CrmProjectView, 'company' | 'contact'>,
): ProjectClientLink | undefined {
  return clientLink(view.company, view.contact);
}

/**
 * The same client fallback for a list row, whose company and contact arrive as
 * separate name collections instead of nested on the project.
 */
export function projectClientFromNames(
  project: Pick<CrmProject, 'companyId' | 'contactId'>,
  companyNames: ReadonlyMap<string, string>,
  contactNames: ReadonlyMap<string, Pick<CrmContact, 'firstName' | 'lastName'>>,
): ProjectClientLink | undefined {
  const companyId = project.companyId;
  const contactId = project.contactId;
  const contact = contactId ? contactNames.get(contactId) : undefined;
  return clientLink(
    companyId
      ? { id: companyId, name: companyNames.get(companyId) ?? '' }
      : null,
    contactId && contact ? { id: contactId, ...contact } : null,
  );
}
