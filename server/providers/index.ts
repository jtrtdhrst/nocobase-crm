import CliActionGateProvider from './cli-action-gate.js';
import ConversationSharingProvider from './conversation-sharing.js';
import CrmProvider from './crm.js';
import SubmissionProvider from './submission.js';
import ContactPrivateDataProvider from './contact-private-data.js';
import type { ApplicationServiceProviderConstructor } from '@nocobase/app-server/application';

const serviceProviders: readonly ApplicationServiceProviderConstructor[] = [
  SubmissionProvider,
  ConversationSharingProvider,
  CliActionGateProvider,
  CrmProvider,
  ContactPrivateDataProvider,
];

export default serviceProviders;
