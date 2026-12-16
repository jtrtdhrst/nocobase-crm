import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'Protection des données IA',
  'settings.description':
    'Contrôle les champs CRM que les agents IA métier peuvent recevoir.',
  'settings.sectionTitle': 'Confidentialité des données IA',
  'admin.title': 'Protection des données IA',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'Politiques de champs',
  'admin.collection': 'Collection',
  'admin.field': 'Champ',
  'admin.action': 'Action',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': 'Supprimer',
  'admin.addTitle': 'Ajouter une politique',
  'admin.add': 'Ajouter',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': "Événements d'audit récents",
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
