import type { LocaleResource } from '@nocobase/i18n';

const enUS = {
  'settings.title': 'AI Data Privacy Guard',
  'settings.description':
    'Control which CRM fields business AI agents may receive.',
  'settings.sectionTitle': 'AI data privacy',
  'admin.title': 'AI Data Privacy Guard',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'Field policies',
  'admin.collection': 'Collection',
  'admin.field': 'Field',
  'admin.action': 'Action',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': 'Delete',
  'admin.addTitle': 'Add a policy',
  'admin.add': 'Add',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': 'Recent audit events',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};
/** English is the source of truth for this plugin's locale shape. */
export type AiDataPrivacyGuardResource = LocaleResource<typeof enUS>;

export default enUS;
