import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'KI-Datenschutz',
  'settings.description':
    'Steuert, welche CRM-Felder geschäftliche KI-Agenten erhalten dürfen.',
  'settings.sectionTitle': 'KI-Datenschutz',
  'admin.title': 'KI-Datenschutz',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'Feldrichtlinien',
  'admin.collection': 'Collection',
  'admin.field': 'Feld',
  'admin.action': 'Aktion',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': 'Löschen',
  'admin.addTitle': 'Richtlinie hinzufügen',
  'admin.add': 'Hinzufügen',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': 'Aktuelle Prüfereignisse',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
