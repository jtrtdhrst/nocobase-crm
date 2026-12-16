import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'AI データプライバシーガード',
  'settings.description':
    'ビジネス AI エージェントが受け取る CRM フィールドを制御します。',
  'settings.sectionTitle': 'AI データプライバシー',
  'admin.title': 'AI データプライバシーガード',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'フィールドポリシー',
  'admin.collection': 'コレクション',
  'admin.field': 'フィールド',
  'admin.action': 'アクション',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': '削除',
  'admin.addTitle': 'ポリシーを追加',
  'admin.add': '追加',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': '最近の監査イベント',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
