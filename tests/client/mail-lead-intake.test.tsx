import { apiClientToken } from '@nocobase/app-client';
import {
  AuthorizationClient,
  authorizationClientToken,
} from '@nocobase/app-plugin-authorization/client';
import {
  mailClientToken,
  type MailClient,
  type MailMessageSummary,
} from '@nocobase/app-plugin-mail/client';
import { answerApi, renderWithApp } from '@nocobase/app-testing/client';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MailLeadIntake } from '../../client/pages/crm/mail-lead-intake.js';
import enUS from '../../client/locales/en-US.js';
import locales from '../../client/locales/index.js';
import packageMetadata from '../../package.json' with { type: 'json' };

const listAccounts = vi.fn(async () => [{ id: 'account-1' }]);
const listMessages = vi.fn();
const onCaptured = vi.fn(async () => {});

function message(
  overrides: Partial<MailMessageSummary> = {},
): MailMessageSummary {
  return {
    id: 'message-1',
    accountId: 'account-1',
    providerMessageId: 'provider-1',
    folderIds: [],
    labelIds: [],
    from: { address: 'sender@example.test', name: 'Sender' },
    to: [],
    cc: [],
    bcc: [],
    subject: 'Interested in your services',
    read: false,
    starred: false,
    draft: false,
    hasAttachments: false,
    todo: false,
    ...overrides,
  };
}

async function renderIntake() {
  return renderWithApp(<MailLeadIntake leads={[]} onCaptured={onCaptured} />, {
    namespace: packageMetadata.name,
    namespaces: { [packageMetadata.name]: locales },
    fetch: answerApi(({ method, path }) => {
      if (
        method === 'GET' &&
        path.replace(/^\//u, '') === 'authorization/permissions'
      )
        return { data: { unrestricted: false, permissions: [] } };
      return new Response(null, { status: 404 });
    }),
    services: (app) => {
      app.container.singleton(
        authorizationClientToken,
        (resolver) => new AuthorizationClient(resolver.resolve(apiClientToken)),
      );
      app.container.instance(mailClientToken, {
        listAccounts,
        listMessages,
      } as unknown as MailClient);
    },
  });
}

const copy = enUS.crm.leads.mailIntake;

describe('MailLeadIntake', () => {
  beforeEach(() => {
    listAccounts.mockClear();
    listMessages.mockReset();
    onCaptured.mockClear();
  });

  it('shows the inbox error when the first page cannot be loaded', async () => {
    listMessages.mockRejectedValueOnce(new Error('Inbox unavailable'));
    await renderIntake();

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.loadFailed);
    expect(screen.queryByText(copy.loadMoreFailed)).not.toBeInTheDocument();
  });

  it('reports a failed page load next to Load more without hiding the inbox', async () => {
    listMessages
      .mockResolvedValueOnce({
        items: [message()],
        nextCursor: 'cursor-1',
      })
      .mockRejectedValueOnce(new Error('Page two unavailable'))
      .mockResolvedValueOnce({
        items: [message({ id: 'message-2', subject: 'Second message' })],
      });
    await renderIntake();

    expect(
      await screen.findByText('Interested in your services'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: copy.loadMore }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(copy.loadMoreFailed);
    expect(alert).toHaveTextContent('Page two unavailable');
    expect(alert).not.toHaveTextContent(copy.loadFailed);
    // The already loaded messages stay visible.
    expect(screen.getByText('Interested in your services')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: copy.loadMore }));
    expect(await screen.findByText('Second message')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
