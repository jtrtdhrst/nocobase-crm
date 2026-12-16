import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'Proteção de dados de IA',
  'settings.description':
    'Controle quais campos do CRM agentes de IA empresariais podem receber.',
  'settings.sectionTitle': 'Privacidade de dados de IA',
  'admin.title': 'Proteção de dados de IA',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'Políticas de campos',
  'admin.collection': 'Coleção',
  'admin.field': 'Campo',
  'admin.action': 'Ação',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': 'Excluir',
  'admin.addTitle': 'Adicionar uma política',
  'admin.add': 'Adicionar',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': 'Eventos de auditoria recentes',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
