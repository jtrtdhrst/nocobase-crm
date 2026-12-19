import type { AppClientRegisteredRoute } from '@nocobase/app-client/plugins';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { useNavigationShortcuts } from '../../client/layouts/use-navigation-shortcuts.js';
import type { RouteNavigationItem } from '../../client/routing/route-navigation.js';
import type { ReactElement } from 'react';

function registered(name: string, path: string): AppClientRegisteredRoute {
  return {
    name,
    id: name,
    path,
    auth: 'required',
    authz: 'skip',
    packageName: 'test',
    source: 'application',
    navigation: { title: name },
    componentLoader: async () => ({ default: () => null }),
  };
}

const pages = [
  registered('home', '/'),
  registered('crmInbox', '/crm/inbox'),
  registered('crmLeads', '/crm/leads'),
  registered('crmCompanies', '/crm/companies'),
  registered('crmContacts', '/crm/contacts'),
  registered('crmMatters', '/crm/matters'),
  registered('crmOpportunities', '/crm/opportunities'),
  registered('crmTasks', '/crm/tasks'),
  registered('crmLegalDeadlines', '/crm/legal-deadlines'),
  registered('mail', '/mail'),
  registered('knowledge', '/knowledge'),
];

const items: RouteNavigationItem[] = pages.map((route) => ({
  route,
  children: [],
}));

function Harness({
  enabled = true,
  menu = items,
  routes = pages,
}: {
  readonly enabled?: boolean;
  readonly menu?: RouteNavigationItem[];
  readonly routes?: AppClientRegisteredRoute[];
}): ReactElement {
  const shortcuts = useNavigationShortcuts({
    items: menu,
    routes,
    access: { denied: new Set(), loading: false },
    enabled,
  });
  const location = useLocation();
  return (
    <>
      <output aria-label='location'>{location.pathname}</output>
      <output aria-label='more'>
        {shortcuts.moreOpen ? 'open' : 'closed'}
      </output>
      <input aria-label='search' />
      <button type='button'>plain</button>
      <div role='dialog' aria-label='dialog'>
        <button type='button'>dialog action</button>
      </div>
    </>
  );
}

function show(options: Parameters<typeof Harness>[0] = {}) {
  return render(
    <MemoryRouter>
      <Harness {...options} />
    </MemoryRouter>,
  );
}

function location(): string {
  return screen.getByRole('status', { name: 'location' }).textContent ?? '';
}

function more(): string {
  return screen.getByRole('status', { name: 'more' }).textContent ?? '';
}

afterEach(() => vi.restoreAllMocks());

it('opens the mapped sections with their digits', async () => {
  const user = userEvent.setup();
  show();
  await user.keyboard('2');
  expect(location()).toBe('/crm/inbox');
  await user.keyboard('5');
  expect(location()).toBe('/crm/contacts');
  await user.keyboard('8');
  expect(location()).toBe('/crm/tasks');
});

it('opens and closes More with 9', async () => {
  const user = userEvent.setup();
  show();
  expect(more()).toBe('closed');
  await user.keyboard('9');
  expect(more()).toBe('open');
  await user.keyboard('9');
  expect(more()).toBe('closed');
});

it('does not open More when it has no entries', async () => {
  const user = userEvent.setup();
  show({ menu: items.slice(0, 8) });
  await user.keyboard('9');
  expect(more()).toBe('closed');
});

it('keeps a digit without a visible entry unreachable', async () => {
  const user = userEvent.setup();
  show({ menu: items.filter((item) => item.route.name !== 'crmTasks') });
  await user.keyboard('8');
  expect(location()).toBe('/');
});

it('ignores digits while typing in a field', async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole('textbox', { name: 'search' }));
  await user.keyboard('2');
  expect(screen.getByRole('textbox', { name: 'search' })).toHaveValue('2');
  expect(location()).toBe('/');
});

it('ignores digits from a control inside a dialog', async () => {
  const user = userEvent.setup();
  show();
  screen.getByRole('button', { name: 'dialog action' }).focus();
  await user.keyboard('3');
  expect(location()).toBe('/');
});

it('ignores modified, repeated, composing and handled events', async () => {
  const user = userEvent.setup();
  show();
  await user.keyboard('{Control>}2{/Control}');
  expect(location()).toBe('/');
  fireEvent.keyDown(document.body, { key: '2', repeat: true });
  expect(location()).toBe('/');
  fireEvent.keyDown(document.body, { key: '2', isComposing: true });
  expect(location()).toBe('/');
  const handled = new KeyboardEvent('keydown', {
    key: '2',
    bubbles: true,
    cancelable: true,
  });
  handled.preventDefault();
  document.body.dispatchEvent(handled);
  expect(location()).toBe('/');
});

it('does nothing while disabled, and keeps More closed', async () => {
  const user = userEvent.setup();
  const view = show({ enabled: false });
  await user.keyboard('2');
  expect(location()).toBe('/');
  await user.keyboard('9');
  expect(more()).toBe('closed');
  view.rerender(
    <MemoryRouter>
      <Harness enabled />
    </MemoryRouter>,
  );
  await user.keyboard('2');
  expect(location()).toBe('/crm/inbox');
});

it('keeps 2 opening the Inbox after the consolidation removed its menu entry', async () => {
  const user = userEvent.setup();
  const routes = pages.map((route) =>
    route.name === 'crmInbox' ? { ...route, navigation: undefined } : route,
  );
  show({
    menu: items.filter((item) => item.route.name !== 'crmInbox'),
    routes,
  });
  await user.keyboard('2');
  expect(location()).toBe('/crm/inbox');
});

it('registers one listener and keeps it across navigation', async () => {
  const added = vi.spyOn(document, 'addEventListener');
  const user = userEvent.setup();
  show();
  const keydown = added.mock.calls.filter(([type]) => type === 'keydown');
  expect(keydown).toHaveLength(1);
  await user.keyboard('2');
  await user.keyboard('3');
  expect(location()).toBe('/crm/leads');
  expect(added.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(
    1,
  );
});
