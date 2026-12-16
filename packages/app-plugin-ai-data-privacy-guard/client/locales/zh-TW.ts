import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'AI 資料隱私保護',
  'settings.description': '控制業務 AI 代理可接收的 CRM 欄位。',
  'settings.sectionTitle': 'AI 資料隱私',
  'admin.title': 'AI 資料隱私保護',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': '欄位策略',
  'admin.collection': '集合',
  'admin.field': '欄位',
  'admin.action': '動作',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': '刪除',
  'admin.addTitle': '新增策略',
  'admin.add': '新增',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': '最近稽核事件',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
