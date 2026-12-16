import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'Perlindungan Data AI',
  'settings.description':
    'Kontrol bidang CRM mana yang boleh diterima agen AI bisnis.',
  'settings.sectionTitle': 'Privasi data AI',
  'admin.title': 'Perlindungan Data AI',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'Kebijakan bidang',
  'admin.collection': 'Koleksi',
  'admin.field': 'Bidang',
  'admin.action': 'Tindakan',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': 'Hapus',
  'admin.addTitle': 'Tambahkan kebijakan',
  'admin.add': 'Tambah',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': 'Acara audit terkini',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
