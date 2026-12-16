import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'Bảo vệ dữ liệu AI',
  'settings.description':
    'Kiểm soát trường CRM nào tác nhân AI nghiệp vụ được nhận.',
  'settings.sectionTitle': 'Quyền riêng tư dữ liệu AI',
  'admin.title': 'Bảo vệ dữ liệu AI',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'Chính sách trường',
  'admin.collection': 'Bộ sưu tập',
  'admin.field': 'Trường',
  'admin.action': 'Hành động',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': 'Xóa',
  'admin.addTitle': 'Thêm chính sách',
  'admin.add': 'Thêm',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': 'Sự kiện kiểm toán gần đây',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
