import type { AppClientRegisteredRoute } from '@nocobase/app-client/plugins';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import {
  isShortcutTypingTarget,
  MORE_NAVIGATION_SHORTCUT,
  planNavigationShortcuts,
  shortcutDigit,
} from '#lib/navigation-shortcuts';

import { navigationDestination } from '../routing/navigation-destination.js';
import type { RouteAccess } from '../routing/route-context.js';
import {
  routeKey,
  type RouteNavigationItem,
} from '../routing/route-navigation.js';

/**
 * The registered entries the menu cannot show because they declare no navigation entry (the Inbox,
 * kept only so old links work, is one), minus what authorization denied. This is only the fallback for
 * a digit whose entry left the menu: it never adds a menu entry, and the destination still goes
 * through `navigationDestination`.
 */
function registeredItems(
  routes: readonly AppClientRegisteredRoute[],
  denied: ReadonlySet<string>,
): RouteNavigationItem[] {
  return routes.flatMap((route) => [
    ...(!route.navigation && !denied.has(routeKey(route))
      ? [{ route, children: [] }]
      : []),
    ...registeredItems(route.children ?? [], denied),
  ]);
}

/** What the sidebar needs to draw the digits and the More menu they open. */
export interface NavigationShortcutMenu {
  readonly digits: ReadonlyMap<string, number>;
  readonly more: readonly RouteNavigationItem[];
  readonly moreOpen: boolean;
  readonly onMoreOpenChange: (open: boolean) => void;
}

export interface NavigationShortcutState extends NavigationShortcutMenu {
  /** The main menu's entries; the overflow entries are in `more` instead. */
  readonly items: readonly RouteNavigationItem[];
}

export interface NavigationShortcutOptions {
  /** The permission-filtered business menu, as `useRouteNavigation` returned it. */
  readonly items: readonly RouteNavigationItem[];
  /** The shell's registered route tree, `withSettingsShell` included. */
  readonly routes: readonly AppClientRegisteredRoute[];
  readonly access: RouteAccess;
  /** False while a settings menu replaces the CRM one, or before the permission check finished. */
  readonly enabled: boolean;
}

/**
 * The Pipedrive-style digits of the CRM menu: 1-8 open their section through the router, 9 toggles the
 * More menu. The listener belongs to the signed-in shell and is registered once; a route change only
 * changes what the listener reads through the ref, never the listener itself. Digits are left alone
 * while the user types or edits, and the shortcuts are inactive while a settings menu replaces the CRM
 * one or the permission check has not produced an authorized route tree yet.
 */
export function useNavigationShortcuts({
  items,
  routes,
  access,
  enabled,
}: NavigationShortcutOptions): NavigationShortcutState {
  const plan = useMemo(
    () =>
      planNavigationShortcuts(items, registeredItems(routes, access.denied)),
    [items, routes, access.denied],
  );
  const [more, setMore] = useState({ enabled, open: false });
  // A settings menu replacing the CRM one drops More; when the CRM menu returns it starts closed again.
  if (more.enabled !== enabled) setMore({ enabled, open: false });
  const navigate = useNavigate();
  const latest = useRef({ access, enabled, navigate, plan, routes });
  useEffect(() => {
    latest.current = { access, enabled, navigate, plan, routes };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const current = latest.current;
      if (!current.enabled) return;
      if (isShortcutTypingTarget(event.target)) return;
      const digit = shortcutDigit(event);
      if (digit === undefined) return;
      if (digit === MORE_NAVIGATION_SHORTCUT) {
        if (current.plan.more.length === 0) return;
        event.preventDefault();
        setMore((open) => ({ ...open, open: !open.open }));
        return;
      }
      const target = current.plan.targets.find(
        (entry) => entry.digit === digit,
      );
      if (!target) return;
      // The existing destination resolution, so only a registered, authorized page is opened and the
      // deployment basename, plugin routes and browser history keep working.
      const destination = navigationDestination(
        target.item.route.path,
        current.routes,
        current.access,
      );
      if (!destination) return;
      event.preventDefault();
      setMore((open) => ({ ...open, open: false }));
      void current.navigate(destination);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return {
    items: plan.main,
    digits: plan.digits,
    more: plan.more,
    moreOpen: more.open,
    onMoreOpenChange: (open: boolean) =>
      setMore((current) => ({ ...current, open })),
  };
}
