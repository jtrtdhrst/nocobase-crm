import type { ReactElement } from 'react';
import { Navigate } from 'react-router';

/**
 * The Inbox entry opens the leads workspace on its review queue: the same
 * data and actions, filtered to leads that still need a human decision.
 */
export default function CrmInboxPage(): ReactElement {
  return <Navigate to='/crm/leads?queue=inbox' replace />;
}
