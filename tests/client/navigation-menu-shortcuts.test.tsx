import type { AppClientRegisteredRoute } from '@nocobase/app-client/plugins';
import {
  TestI18nProvider,
  createTestI18nRuntime,
} from '@nocobase/i18n/testing';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement, type ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AppSidebar,
  AppSidebarProvider,
} from '../../client/layouts/components/app-sidebar.js';
import { NavigationMenu } from '../../client/layouts/components/navigation-menu.js';
import {
  createAppSidebarPreferenceStore,
  SidebarPreferenceProvider,
} from '../../client/layouts/use-sidebar-preference.js';
import { planNavigationShortcuts } from '../../client/lib/navigation-shortcuts.js';
import type { RouteNavigationItem } from '../../client/routing/route-navigation.js';

const runtime = await createTestI18nRuntime({ strict: false });

function I18n({ children }: { readonly children: ReactNode }) {
  return <TestI18nProvider runtime={runtime}>{children}</TestI18nProvider>;
}

function page(name: string, path = `/${name}`): AppClientRegisteredRoute {
  return {
    name,
    id: name,
    path,
    auth: 'required',
    packageName: 'test',
    source: 'application',
    navigation: { title: name },
    componentLoader: async () => ({ default: () => null }),
  };
}

function entry(name: string, path?: string): RouteNavigationItem {
  return { route: page(name, path), children: [] };
}

const clients: RouteNavigationItem = {
  route: { ...page('crmClients'), componentLoader: undefined },
  children: [entry('crmCompanies'), entry('crmContacts')],
};

const menu: RouteNavigationItem[] = [
  entry('home', '/'),
  entry('crmInbox'),
  entry('crmLeads'),
  clients,
  entry('crmMatters'),
  entry('crmOpportunities'),
  entry('crmTasks'),
  entry('crmLegalDeadlines'),
  entry('mail'),
  entry('knowledge'),
];

const plan = planNavigationShortcuts(menu);
const sidebarPreference = createAppSidebarPreferenceStore('/main');
const preferenceKey = 'nocobase:sidebar:collapsed:app:/main';

function setCollapsed(collapsed: boolean) {
  localStorage.setItem(preferenceKey, String(collapsed));
  window.dispatchEvent(
    new Event('nocobase:sidebar-preference-change:app:/main'),
  );
}

function Location(): ReactElement {
  return <output aria-label='location'>{useLocation().pathname}</output>;
}

function ShortcutShell({
  shortcuts = true,
}: {
  readonly shortcuts?: boolean;
}): ReactElement {
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <MemoryRouter>
      <SidebarPreferenceProvider value={sidebarPreference}>
        <AppSidebarProvider>
          <AppSidebar label='Navigation'>
            <NavigationMenu
              items={shortcuts ? plan.main : menu}
              label='Menu'
              selectedKey={undefined}
              shortcuts={
                shortcuts
                  ? {
                      digits: plan.digits,
                      more: plan.more,
                      moreOpen,
                      onMoreOpenChange: setMoreOpen,
                    }
                  : undefined
              }
            />
          </AppSidebar>
          <Location />
        </AppSidebarProvider>
      </SidebarPreferenceProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

describe('numeric shortcuts in the menu', () => {
  it('shows each main digit beside its entry and 9 on More', () => {
    render(<ShortcutShell />, { wrapper: I18n });
    const expected: [string, number][] = [
      ['home', 1],
      ['crmInbox', 2],
      ['crmLeads', 3],
      ['crmCompanies', 4],
      ['crmContacts', 5],
      ['crmMatters', 6],
      ['crmOpportunities', 7],
      ['crmTasks', 8],
    ];
    for (const [name, digit] of expected) {
      // The Clients heading takes no number; its two pages are numbered separately.
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('aria-keyshortcuts', String(digit));
      expect(within(link).getByText(String(digit))).toHaveAttribute(
        'data-slot',
        'kbd',
      );
    }
    expect(
      screen.queryByRole('link', { name: 'crmClients' }),
    ).not.toBeInTheDocument();
    const more = screen.getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-keyshortcuts', '9');
    expect(within(more).getByText('9')).toBeVisible();
    expect(screen.getByText('Shortcuts: 1–8 · 9 More')).toBeInTheDocument();
  });

  it('shows the digit in the collapsed sidebar tooltip', async () => {
    setCollapsed(true);
    const user = userEvent.setup();
    render(<ShortcutShell />, { wrapper: I18n });
    await user.hover(screen.getByRole('link', { name: 'home' }));
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('home');
    expect(within(tooltip).getByText('1')).toBeVisible();
  });

  it('opens the remaining entries in More and closes with Escape', async () => {
    const user = userEvent.setup();
    render(<ShortcutShell />, { wrapper: I18n });
    const more = screen.getByRole('button', { name: 'More' });
    await user.click(more);
    const menuPopup = await screen.findByRole('menu');
    expect(
      within(menuPopup)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['crmLegalDeadlines', 'mail', 'knowledge']);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });

  it('navigates from a More entry without leaving the client router', async () => {
    const user = userEvent.setup();
    render(<ShortcutShell />, { wrapper: I18n });
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: 'mail',
      }),
    );
    expect(screen.getByRole('status', { name: 'location' })).toHaveTextContent(
      '/mail',
    );
  });

  it('draws no digits or hint where shortcuts do not apply', () => {
    render(<ShortcutShell shortcuts={false} />, { wrapper: I18n });
    expect(document.querySelector('[aria-keyshortcuts]')).toBeNull();
    expect(screen.queryByText(/Shortcuts:/u)).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});
