import type { AiDataPrivacyGuardResource } from './en-US.js';

const resource: AiDataPrivacyGuardResource = {
  'settings.title': 'Protección de datos de IA',
  'settings.description':
    'Controla qué campos de CRM pueden recibir los agentes de IA empresariales.',
  'settings.sectionTitle': 'Privacidad de datos de IA',
  'admin.title': 'Protección de datos de IA',
  'admin.description':
    'Fields without a policy are hidden from AI. Confidential values are redacted server-side before any model sees them.',
  'admin.policiesTitle': 'Políticas de campos',
  'admin.collection': 'Colección',
  'admin.field': 'Campo',
  'admin.action': 'Acción',
  'admin.agentTool': 'Agent / tool',
  'admin.enabled': 'Enabled',
  'admin.yes': 'Yes',
  'admin.no': 'No',
  'admin.delete': 'Eliminar',
  'admin.addTitle': 'Añadir una política',
  'admin.add': 'Añadir',
  'admin.testTitle': 'Test with a synthetic record (JSON)',
  'admin.test': 'Run test',
  'admin.testFailed': 'Test denied. The collection may have no AI policy.',
  'admin.auditTitle': 'Eventos de auditoría recientes',
  'admin.actor': 'Actor',
  'admin.decision': 'Decision',
  'admin.correlation': 'Correlation ID',
  'admin.loadFailed': 'Could not load privacy policies.',
  'admin.saveFailed': 'Could not save the policy.',
};

export default resource;
