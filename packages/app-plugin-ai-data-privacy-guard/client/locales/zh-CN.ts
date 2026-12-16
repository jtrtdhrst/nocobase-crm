import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'AI 数据隐私保护',
  'settings.description': '控制业务 AI 代理可接收的 CRM 字段。',
  'settings.sectionTitle': 'AI 数据隐私',
  'admin.title': 'AI 数据隐私保护',
  'admin.description':
    '没有策略的字段不会提供给 AI。机密值在任何模型看到之前已在服务器端脱敏。',
  'admin.policiesTitle': '字段策略',
  'admin.collection': '集合',
  'admin.field': '字段',
  'admin.action': '操作',
  'admin.agentTool': '代理 / 工具',
  'admin.enabled': '已启用',
  'admin.yes': '是',
  'admin.no': '否',
  'admin.delete': '删除',
  'admin.addTitle': '添加策略',
  'admin.add': '添加',
  'admin.testTitle': '使用合成记录测试 (JSON)',
  'admin.test': '运行测试',
  'admin.testFailed': '测试被拒绝。该集合可能没有 AI 策略。',
  'admin.auditTitle': '最近审计事件',
  'admin.actor': '操作者',
  'admin.decision': '决策',
  'admin.correlation': '关联 ID',
  'admin.loadFailed': '无法加载隐私策略。',
  'admin.saveFailed': '无法保存策略。',
};

export default resource;
