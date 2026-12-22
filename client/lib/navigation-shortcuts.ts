import type { RouteNavigationItem } from '../routing/route-navigation.js';
import { routeKey } from '../routing/route-navigation.js';

/**
 * The CRM sections a top-row digit opens, in Pipedrive's order. The numbers are fixed by
 * `docs/keyboard-number-navigation.md`: hiding one entry (no permission) never shifts another, and the
 * "Clients" heading is a group rather than a page, so it takes no number.
 */
export const MAIN_NAVIGATION_SHORTCUTS = [
  { digit: 1, name: 'home' },
  { digit: 2, name: 'crmInbox' },
  { digit: 3, name: 'crmLeads' },
  { digit: 4, name: 'crmCompanies' },
  { digit: 5, name: 'crmContacts' },
  { digit: 6, name: 'crmMatters' },
  { digit: 7, name: 'crmOpportunities' },
  { digit: 8, name: 'crmTasks' },
] as const;

/** The digit that opens the overflow menu. */
export const MORE_NAVIGATION_SHORTCUT = 9;

export interface NavigationShortcutTarget {
  readonly digit: number;
  readonly item: RouteNavigationItem;
}

export interface NavigationShortcutPlan {
  /** The entries the main menu keeps: every item a digit opens, and the groups holding them. */
  readonly main: readonly RouteNavigationItem[];
  /** The entries a digit opens, in digit order; a route the viewer cannot see is left out. */
  readonly targets: readonly NavigationShortcutTarget[];
  /** Digit by the `routeKey` of the entry it opens, for the badges the menu draws. */
  readonly digits: ReadonlyMap<string, number>;
  /** The top-level entries no main digit opens, in menu order, for the More menu. */
  readonly more: readonly RouteNavigationItem[];
}

/**
 * Splits the permission-filtered menu into the entries the digits open and the overflow More holds.
 * Groups stay in the main menu so their entries remain reachable: the "Clients" heading stays with
 * Companies and Contacts, while Legal deadlines, Mail, Knowledge and any future top-level page without
 * an explicit number move to More, in their existing order.
 *
 * `fallback` holds authorized registered entries that left the menu but keep their digit: after the
 * Inbox became a view of Leads it is no longer a menu entry, yet `2` still opens it. A fallback entry
 * never joins the menu or gets a badge; the destination is still resolved against the route tree, so
 * an unauthorized page stays unreachable.
 */
export function planNavigationShortcuts(
  items: readonly RouteNavigationItem[],
  fallback: readonly RouteNavigationItem[] = [],
): NavigationShortcutPlan {
  const targets: NavigationShortcutTarget[] = [];
  const digits = new Map<string, number>();
  for (const { digit, name } of MAIN_NAVIGATION_SHORTCUTS) {
    const shown = findNavigationItem(
      items,
      (candidate) => candidate.route.name === name,
    );
    const item =
      shown ??
      findNavigationItem(
        fallback,
        (candidate) => candidate.route.name === name,
      );
    if (item) targets.push({ digit, item });
    if (shown) digits.set(routeKey(shown.route), digit);
  }
  // Nothing to number (another layout's menu, or a test application): keep the menu exactly as it is.
  if (targets.length === 0) return { main: items, targets, digits, more: [] };
  const numbered: ReadonlySet<string> = new Set(
    MAIN_NAVIGATION_SHORTCUTS.map(({ name }) => name),
  );
  // Only a standalone page overflows: a parent keeps its place because its sub-pages hang from it.
  const more = items.filter(
    (item) =>
      item.children.length === 0 &&
      !item.route.children?.length &&
      !numbered.has(item.route.name),
  );
  const overflow = new Set(more);
  return {
    main: items.filter((item) => !overflow.has(item)),
    targets,
    digits,
    more,
  };
}

/** The first entry of the menu, at any depth, that the predicate accepts. */
export function findNavigationItem(
  items: readonly RouteNavigationItem[],
  predicate: (item: RouteNavigationItem) => boolean,
): RouteNavigationItem | undefined {
  for (const item of items) {
    if (predicate(item)) return item;
    const nested = findNavigationItem(item.children, predicate);
    if (nested) return nested;
  }
  return undefined;
}

/** The keys a shortcut reacts to, so the handler can be unit tested without a keyboard. */
export interface ShortcutKeyEvent {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat: boolean;
  readonly defaultPrevented: boolean;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
}

/**
 * The digit of a plain 1-9 key press, from the top row or the numeric keypad (both arrive as `key` "1"
 * to "9"), or `undefined` when the event is a shortcut the browser, an editor or an IME owns: a modifier
 * is held, the key repeats, the event was already handled, or it belongs to a composition.
 */
export function shortcutDigit(event: ShortcutKeyEvent): number | undefined {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    // The legacy IME marker: some browsers report the composition key this way only.
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  )
    return undefined;
  if (!/^[1-9]$/u.test(event.key)) return undefined;
  return Number(event.key);
}

/** Controls that own the digits typed into them, including editors built on one of them. */
const EDITING_SELECTOR = [
  'input',
  'textarea',
  'select',
  'option',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="combobox"]',
  '[role="spinbutton"]',
  '[role="slider"]',
  // Rich-text and code editors that do not mark themselves contenteditable.
  '.cm-editor',
  '.monaco-editor',
  '[data-lexical-editor]',
  '[data-slate-editor]',
  '[data-code-editor]',
].join(',');

/** Overlays whose focused controls keep their own keys, such as a dialog's form or a menu's typeahead. */
const OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"]';

/**
 * Whether a key event comes from somewhere that owns digits: a form control, a contenteditable or
 * rich-text/code editor, a search field, or a control inside a dialog. Shortcuts never take the key from
 * these, so typing, filtering and editing keep working.
 */
export function isShortcutTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(EDITING_SELECTOR)) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return Boolean(target.closest(OVERLAY_SELECTOR));
}

