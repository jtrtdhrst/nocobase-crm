/**
 * `pkdCodes` and `activityAddresses` are JSON lists on the company record.
 * The company form edits them as text: PKD codes one per line or
 * comma-separated, activity addresses one per line. These helpers convert
 * between the two representations in one place.
 */
export interface CompanyRegistryFormValues {
  readonly pkdCodes: string;
  readonly activityAddresses: string;
}

export interface CompanyRegistryLists {
  readonly pkdCodes: string[];
  readonly activityAddresses: string[];
}

function uniqueLines(value: string, separator: RegExp): string[] {
  return [
    ...new Set(
      value
        .split(separator)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

/** PKD codes accept one entry per line or a comma-separated list. */
export function parseRegistryCodes(value: string): string[] {
  return uniqueLines(value, /[\r\n,]+/);
}

/** Addresses may contain commas, so only line breaks separate them. */
export function parseActivityAddresses(value: string): string[] {
  return uniqueLines(value, /\r?\n/);
}

/** Renders a stored JSON list back into the form's text representation. */
export function registryListText(
  value: readonly string[] | null | undefined,
): string {
  return (value ?? []).join('\n');
}

/** Converts the text fields of the company form into the API's JSON lists. */
export function companyRegistryPayload(
  values: CompanyRegistryFormValues,
): CompanyRegistryLists {
  return {
    pkdCodes: parseRegistryCodes(values.pkdCodes),
    activityAddresses: parseActivityAddresses(values.activityAddresses),
  };
}
