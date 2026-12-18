import type { AppClientRegisteredRoute } from '@nocobase/app-client/plugins';
import { describe, expect, it } from 'vitest';

import {
  findNavigationItem,
  isShortcutTypingTarget,
  MAIN_NAVIGATION_SHORTCUTS,
  MORE_NAVIGATION_SHORTCUT,
  planNavigationShortcuts,
  shortcutDigit,
  type ShortcutKeyEvent,
} from '../../client/lib/navigation-shortcuts.js';
import type { RouteNavigationItem } from '../../client/routing/route-navigation.js';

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

function entry(
  name: string,
  children: readonly RouteNavigationItem[] = [],
): RouteNavigationItem {
  return { route: page(name), children };
}

function group(
  name: string,
  children: readonly RouteNavigationItem[],
): RouteNavigationItem {
  return { route: { ...page(name), componentLoader: undefined }, children };
}

/** The CRM menu in its registered order, with Clients as a heading over two pages. */
const menu: RouteNavigationItem[] = [
  entry('home', []),
  entry('crmInbox'),
  entry('crmLeads'),
  group('crmClients', [entry('crmCompanies'), entry('crmContacts')]),
  entry('crmMatters'),
  entry('crmOpportunities'),
  entry('crmTasks'),
  entry('crmLegalDeadlines'),
  entry('mail'),
  entry('knowledge'),
];

function names(items: readonly RouteNavigationItem[]): string[] {
  return items.map((item) => item.route.name);
}

function digitsOf(plan: ReturnType<typeof planNavigationShortcuts>) {
  return Object.fromEntries(
    plan.targets.map(({ digit, item }) => [item.route.name, digit]),
  );
}

describe('planNavigationShortcuts', () => {
  it('maps 1-8 to the CRM sections in Pipedrive order', () => {
    const plan = planNavigationShortcuts(menu);
    expect(plan.targets.map(({ digit }) => digit)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(digitsOf(plan)).toEqual({
      home: 1,
      crmInbox: 2,
      crmLeads: 3,
      crmCompanies: 4,
      crmContacts: 5,
      crmMatters: 6,
      crmOpportunities: 7,
      crmTasks: 8,
    });
    expect(MORE_NAVIGATION_SHORTCUT).toBe(9);
  });

  it('keeps the Clients heading in the main menu without giving it a number', () => {
    const plan = planNavigationShortcuts(menu);
    // Clients groups Companies and Contacts, which are numbered separately.
    expect(names(plan.main)).toContain('crmClients');
    expect(names(plan.main)).not.toContain('crmCompanies');
    expect(plan.digits.has('test:/crmClients:crmClients')).toBe(false);
    expect(plan.more.map((item) => item.route.name)).not.toContain(
      'crmClients',
    );
  });

  it('moves the remaining entries to More in their existing order', () => {
    const plan = planNavigationShortcuts(menu);
    expect(plan.more.map((item) => item.route.name)).toEqual([
      'crmLegalDeadlines',
      'mail',
      'knowledge',
    ]);
    expect(names(plan.main)).toEqual([
      'home',
      'crmInbox',
      'crmLeads',
      'crmClients',
      'crmMatters',
      'crmOpportunities',
      'crmTasks',
    ]);
  });

  it('sends a future entry without an explicit number to More', () => {
    const plan = planNavigationShortcuts([...menu, entry('crmCampaigns')]);
    expect(plan.more.at(-1)?.route.name).toBe('crmCampaigns');
    expect(plan.targets).toHaveLength(8);
  });

  it('leaves a menu with no numbered entry exactly as it is', () => {
    const plan = planNavigationShortcuts([entry('orders'), entry('reports')]);
    expect(names(plan.main)).toEqual(['orders', 'reports']);
    expect(plan.more).toEqual([]);
    expect(plan.targets).toEqual([]);
  });

  it('leaves a hidden entry unreachable and never shifts the other numbers', () => {
    const visible = menu.filter((item) => item.route.name !== 'crmTasks');
    const plan = planNavigationShortcuts(visible);
    const complete = planNavigationShortcuts(menu);
    expect(digitsOf(plan)).toEqual({
      home: 1,
      crmInbox: 2,
      crmLeads: 3,
      crmCompanies: 4,
      crmContacts: 5,
      crmMatters: 6,
      crmOpportunities: 7,
    });
    expect(digitsOf(complete).crmOpportunities).toBe(7);
    expect(digitsOf(complete).crmLegalDeadlines).toBeUndefined();
    expect(plan.more.map((item) => item.route.name)).toEqual([
      'crmLegalDeadlines',
      'mail',
      'knowledge',
    ]);
  });

  it('keeps a digit for an entry that left the menu but stays registered', () => {
    const menuWithoutInbox = menu.filter(
      (item) => item.route.name !== 'crmInbox',
    );
    const inbox = {
      route: { ...page('crmInbox'), navigation: undefined },
      children: [],
    };
    const plan = planNavigationShortcuts(menuWithoutInbox, [inbox]);
    // 2 still opens the Inbox view, but it has no menu row to badge.
    expect(plan.targets.find(({ digit }) => digit === 2)?.item.route.name).toBe(
      'crmInbox',
    );
    expect(plan.digits.has('test:/crmInbox:crmInbox')).toBe(false);
    expect(names(plan.main)).not.toContain('crmInbox');
    expect(plan.more.map((item) => item.route.name)).not.toContain('crmInbox');
  });

  it('finds an entry at any depth', () => {
    const nested = [group('outer', [group('inner', [entry('crmTasks')])])];
    expect(
      findNavigationItem(nested, (item) => item.route.name === 'crmTasks')
        ?.route.path,
    ).toBe('/crmTasks');
  });
});

describe('shortcutDigit', () => {
  const plain = {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    defaultPrevented: false,
  } satisfies Omit<ShortcutKeyEvent, 'key'>;

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'accepts %i from the top row',
    (digit) => {
      expect(shortcutDigit({ ...plain, key: String(digit) })).toBe(digit);
    },
  );

  it('accepts the numeric keypad, which reports the same key', () => {
    // The keypad's 4 arrives as key "4" exactly like the top row's, NumLock included.
    expect(shortcutDigit({ ...plain, key: '4' })).toBe(4);
  });

  it.each([
    ['a modifier', { key: '2', ctrlKey: true }],
    ['Cmd/Meta', { key: '2', metaKey: true }],
    ['Alt', { key: '2', altKey: true }],
    ['Shift', { key: '2', shiftKey: true }],
    ['a repeated key', { key: '2', repeat: true }],
    ['an already handled event', { key: '2', defaultPrevented: true }],
    ['a composition', { key: '2', isComposing: true }],
    ['the legacy IME marker', { key: '2', keyCode: 229 }],
    ['a letter', { key: 'a' }],
    ['zero', { key: '0' }],
    ['a multi-digit key', { key: '12' }],
    ['an empty key', { key: '' }],
  ])('ignores %s', (_title, event) => {
    expect(shortcutDigit({ ...plain, ...event })).toBeUndefined();
  });
});

describe('isShortcutTypingTarget', () => {
  it.each([
    ['an input', '<input />', 'input'],
    ['a search input', '<input type="search" />', 'input'],
    ['a textarea', '<textarea></textarea>', 'textarea'],
    ['a select', '<select><option>one</option></select>', 'select'],
    ['a contenteditable', '<div contenteditable="true"></div>', 'div'],
    ['a textbox role', '<div role="textbox"></div>', 'div'],
    ['a searchbox role', '<div role="searchbox"></div>', 'div'],
    ['a code editor', '<div class="cm-editor"></div>', 'div'],
    [
      'a dialog control',
      '<div role="dialog"><button>inside</button></div>',
      'button',
    ],
  ])('owns digits in %s', (_title, html, selector) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.append(root);
    try {
      expect(isShortcutTypingTarget(root.querySelector(selector))).toBe(true);
    } finally {
      root.remove();
    }
  });

  it.each([
    ['a plain button', '<button>Go</button>'],
    ['a link', '<a href="/crm">CRM</a>'],
  ])('leaves digits alone outside %s', (_title, html) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.append(root);
    try {
      expect(isShortcutTypingTarget(root.firstElementChild)).toBe(false);
    } finally {
      root.remove();
    }
  });

  it('treats a non-element target as not typing', () => {
    expect(isShortcutTypingTarget(null)).toBe(false);
    expect(isShortcutTypingTarget(document)).toBe(false);
  });
});

it('numbers only the main entries the map names', () => {
  expect(MAIN_NAVIGATION_SHORTCUTS.map(({ digit }) => digit)).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8,
  ]);
});
