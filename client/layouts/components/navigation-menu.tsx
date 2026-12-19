import { badgeCount, type AppClientBadge } from '@nocobase/app-client';
import { useTranslation } from '@nocobase/i18n/client';
import { ChevronRight, Ellipsis } from 'lucide-react';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '#components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '#components/ui/dropdown-menu';
import { Kbd } from '#components/ui/kbd';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '#components/ui/popover';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '#components/ui/sidebar';
import { MORE_NAVIGATION_SHORTCUT } from '#lib/navigation-shortcuts';

import {
  routeKey,
  type RouteNavigationItem,
} from '../../routing/route-navigation.js';

// The selected entry uses the theme's `--sidebar-primary` pair (`theme.md`), where shadcn's menu buttons use the
// hover color; the class is passed in, the primitive stays unchanged.
const SELECTED =
  'data-active:bg-sidebar-primary data-active:text-sidebar-primary-foreground data-active:hover:bg-sidebar-primary data-active:hover:text-sidebar-primary-foreground';

/**
 * A count the layout passes for a menu entry, in place of the one its route declares (`navigation.badge`). A number is
 * what waits on the viewer, such as unread messages or requests to decide; `live` is work under way, such as runs in
 * progress, with `hint` as its words for the tooltip and screen readers. Zero shows nothing.
 */
export type NavigationBadge =
  | number
  | { readonly count: number; readonly live: true; readonly hint: string };

/** Counts keyed by the route name of the entry they stand beside. */
export type NavigationBadges = Readonly<Record<string, NavigationBadge>>;

const NavigationBadgesContext = createContext<NavigationBadges>({});

/** What the menu needs for the numeric shortcuts: the digit of each entry and the More menu they open. */
export interface NavigationShortcuts {
  /** Digit by `routeKey` of the entry it opens. */
  readonly digits: ReadonlyMap<string, number>;
  /** The entries More lists, in their existing menu order. */
  readonly more: readonly RouteNavigationItem[];
  readonly moreOpen: boolean;
  readonly onMoreOpenChange: (open: boolean) => void;
}

const ShortcutDigitsContext = createContext<ReadonlyMap<string, number>>(
  new Map(),
);
const EMPTY_DIGITS: ReadonlyMap<string, number> = new Map();

/** The digit of an entry, from the shortcut plan of the menu it is drawn in. */
function useShortcutDigit(item: RouteNavigationItem): number | undefined {
  return useContext(ShortcutDigitsContext).get(routeKey(item.route));
}

/**
 * A small key marker after an entry's label. It is hidden from screen readers: the entry carries the
 * shortcut as `aria-keyshortcuts`, and its name stays the label.
 */
function ShortcutKbd({
  digit,
  className = '',
}: {
  readonly digit: number | undefined;
  readonly className?: string;
}): ReactElement | null {
  if (digit === undefined) return null;
  return (
    <Kbd
      aria-hidden
      className={`h-5 min-w-5 shrink-0 rounded-sm border border-sidebar-border bg-transparent px-1 text-[10px] font-medium text-sidebar-foreground/60 ${className}`}
    >
      {digit}
    </Kbd>
  );
}

/** An entry's label with its digit at the row's end; a long label truncates before the digit. */
function ShortcutLabel({
  label,
  digit,
}: {
  readonly label: string;
  readonly digit: number | undefined;
}): ReactElement {
  if (digit === undefined) return <span>{label}</span>;
  return (
    <span className='flex min-w-0 flex-1 items-center gap-2'>
      <span className='truncate'>{label}</span>
      <ShortcutKbd digit={digit} className='ml-auto' />
    </span>
  );
}

/** A tooltip's content: the entry's name, and the digit that opens it in the icon mode. */
function shortcutTooltip(
  text: string,
  digit: number | undefined,
): { children: ReactNode; role: 'tooltip'; sideOffset: number } {
  return {
    children:
      digit === undefined ? (
        text
      ) : (
        <span className='flex items-center gap-2'>
          {text}
          <ShortcutKbd digit={digit} />
        </span>
      ),
    role: 'tooltip',
    sideOffset: 8,
  };
}

const noBadge = (): AppClientBadge | undefined => undefined;

/**
 * The entry's count: the one the layout passes for it, else the one its route declares. The declared hook is called on
 * every render either way, so the hooks of an entry stay the same while the layout's counts come and go.
 */
function useNavigationBadge(item: RouteNavigationItem): {
  readonly count: number;
  readonly live: boolean;
  readonly attention: boolean;
  readonly text: string;
} {
  const useDeclaredBadge = item.route.navigation?.badge ?? noBadge;
  const declared = useDeclaredBadge();
  const badge = useContext(NavigationBadgesContext)[item.route.name];
  if (typeof badge === 'object')
    return {
      count: badge.count,
      live: true,
      attention: false,
      text: badge.hint,
    };
  const count = badge ?? badgeCount(declared);
  return {
    count,
    live: false,
    attention: badge === undefined && declared?.tone === 'attention',
    text: String(count),
  };
}

/**
 * A permission-filtered route tree as the sidebar's menu, drawn with shadcn's Sidebar primitives. A top-level group
 * with no page of its own is a section: a sidebar group under a small heading, its entries always shown. Nested groups
 * and parents with a page are collapsible sub-menus. In the desktop icon mode the labels and headings hide, every entry
 * carries its label as a tooltip, and an entry with children opens them in a popover.
 */
export function NavigationMenu({
  items,
  label,
  selectedKey,
  sections = true,
  badges = {},
  shortcuts,
}: {
  readonly items: readonly RouteNavigationItem[];
  readonly label: string;
  readonly selectedKey: string | undefined;
  /** `false` draws top-level groups as collapsible sub-menus too. */
  readonly sections?: boolean;
  /**
   * Counts beside page entries, keyed by route name, at any depth. A route usually declares its own
   * (`navigation.badge`); a count given here, 0 included, replaces it.
   */
  readonly badges?: NavigationBadges;
  /** The numeric shortcuts of the main menu; omitted where they do not apply, such as settings. */
  readonly shortcuts?: NavigationShortcuts;
}): ReactElement {
  // A group already divided into `section`s by the navigation stays one collapsible entry over them.
  const isSection = (item: RouteNavigationItem): boolean =>
    sections &&
    item.children.length > 0 &&
    !item.route.componentLoader &&
    !item.children.some((child) => child.section);
  // Consecutive plain entries share one sidebar group; each section is a group of its own.
  const runs: (RouteNavigationItem | RouteNavigationItem[])[] = [];
  for (const item of items) {
    const last = runs.at(-1);
    if (isSection(item)) runs.push(item);
    else if (Array.isArray(last) && !item.startGroup) last.push(item);
    else runs.push([item]);
  }
  return (
    <NavigationBadgesContext value={badges}>
      <ShortcutDigitsContext value={shortcuts?.digits ?? EMPTY_DIGITS}>
        <nav aria-label={label}>
          {runs.map((run) =>
            Array.isArray(run) ? (
              <SidebarGroup key={routeKey(run[0].route)}>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {run.map((item) => (
                      <NavigationItem
                        key={routeKey(item.route)}
                        item={item}
                        selectedKey={selectedKey}
                      />
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ) : (
              <NavigationGroup
                key={routeKey(run.route)}
                item={run}
                selectedKey={selectedKey}
              />
            ),
          )}
          {shortcuts && shortcuts.more.length ? (
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  <NavigationMore
                    items={shortcuts.more}
                    open={shortcuts.moreOpen}
                    onOpenChange={shortcuts.onMoreOpenChange}
                    selectedKey={selectedKey}
                  />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ) : null}
          {shortcuts ? (
            <ShortcutHint hasMore={shortcuts.more.length > 0} />
          ) : null}
        </nav>
      </ShortcutDigitsContext>
    </NavigationBadgesContext>
  );
}

/**
 * A top-level group with no page of its own, as a sidebar group under a heading, its entries always shown. A section
 * the navigation marks deeper in the tree (`section`) is a `NavigationSection` inside its menu instead.
 */
function NavigationGroup({
  item,
  selectedKey,
}: {
  readonly item: RouteNavigationItem;
  readonly selectedKey: string | undefined;
}): ReactElement {
  const label = useItemLabel(item);
  return (
    <SidebarGroup aria-label={label}>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {item.children.map((child) => (
            <NavigationItem
              key={routeKey(child.route)}
              item={child}
              selectedKey={selectedKey}
            />
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** Navigation sections are labels with direct links, rather than another collapsible menu level. */
function NavigationSection({
  item,
  selectedKey,
  onNavigate,
  inPopover = false,
}: ItemProps): ReactElement {
  const label = useItemLabel(item);
  return (
    <SidebarMenuItem>
      <SidebarGroup role='group' aria-label={label} className='p-0'>
        <SidebarGroupLabel
          className={
            inPopover
              ? 'text-sidebar-foreground/50 group-data-[collapsible=icon]:mt-0 group-data-[collapsible=icon]:opacity-100'
              : 'text-sidebar-foreground/50'
          }
        >
          {label}
        </SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {item.children.map((child) => (
              <NavigationSubItem
                key={routeKey(child.route)}
                item={child}
                selectedKey={selectedKey}
                onNavigate={onNavigate}
              />
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarMenuItem>
  );
}

function useItemLabel(item: RouteNavigationItem): string {
  const { t } = useTranslation(item.route.packageName);
  const title = item.route.navigation?.title ?? '';
  return t(title, { defaultValue: title });
}

/** Closes the phone's sheet once an entry is chosen; the desktop sidebar stays as it is. */
function useCloseOnNavigate(): () => void {
  const { isMobile, setOpenMobile } = useSidebar();
  return () => {
    if (isMobile) setOpenMobile(false);
  };
}

interface ItemProps {
  readonly item: RouteNavigationItem;
  readonly selectedKey: string | undefined;
  /** Rendered inside the icon mode's popover, where tooltips and the icon mode's popovers do not apply. */
  readonly inPopover?: boolean;
  readonly onNavigate?: () => void;
}

/** One top-level entry of a menu: a link, a collapsible sub-menu, or in the icon mode a popover of its children. */
function NavigationItem({
  item,
  selectedKey,
  inPopover = false,
  onNavigate,
}: ItemProps): ReactElement | null {
  const { state, isMobile } = useSidebar();
  const closeSheet = useCloseOnNavigate();
  const navigate = onNavigate ?? closeSheet;
  const label = useItemLabel(item);
  const Icon = item.route.navigation?.icon;
  const isSelected = routeKey(item.route) === selectedKey;
  const children = item.children;
  const disclosure = useDisclosure(item, selectedKey);
  const badge = useNavigationBadge(item);
  const digit = useShortcutDigit(item);
  const counted = badge.count > 0 ? `${label} · ${badge.text}` : null;
  const tooltip = inPopover
    ? undefined
    : shortcutTooltip(counted ?? label, digit);

  if (item.section)
    return (
      <NavigationSection
        item={item}
        selectedKey={selectedKey}
        onNavigate={navigate}
        inPopover={inPopover}
      />
    );

  if (item.route.name === 'crmOpportunities' && !inPopover)
    return (
      <SidebarMenuItem>
        <OpportunityNavigationPopover
          item={item}
          label={label}
          name={counted ?? label}
          selectedKey={selectedKey}
          digit={digit}
          tooltip={
            tooltip && counted ? { ...tooltip, children: counted } : tooltip
          }
          onNavigate={navigate}
        />
        {badge.count > 0 && (
          <EntryBadge
            {...badge}
            dot={state === 'collapsed' && !isMobile}
          />
        )}
      </SidebarMenuItem>
    );

  if (children.length > 0 && state === 'collapsed' && !isMobile && !inPopover)
    return (
      <SidebarMenuItem>
        <NavigationPopover
          item={item}
          label={label}
          name={counted ?? label}
          digit={digit}
          selectedKey={selectedKey}
        />
        {badge.count > 0 && <EntryBadge {...badge} dot />}
      </SidebarMenuItem>
    );

  if (children.length === 0 && !item.route.componentLoader) return null;

  const link = item.route.componentLoader ? (
    <Link
      to={item.route.path}
      onClick={navigate}
      aria-current={isSelected ? 'page' : undefined}
    />
  ) : undefined;

  if (children.length === 0)
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          render={link}
          isActive={isSelected}
          // A counted entry is named with its count, as its tooltip shows it.
          aria-label={counted ?? undefined}
          aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
          tooltip={tooltip}
          className={SELECTED}
        >
          {Icon ? <Icon /> : null}
          <ShortcutLabel label={label} digit={digit} />
        </SidebarMenuButton>
        {badge.count > 0 && (
          <EntryBadge
            {...badge}
            dot={state === 'collapsed' && !isMobile && !inPopover}
          />
        )}
      </SidebarMenuItem>
    );

  return (
    <Collapsible
      open={disclosure.expanded}
      onOpenChange={disclosure.setExpanded}
      render={<SidebarMenuItem />}
    >
      {link ? (
        <>
          <SidebarMenuButton
            render={link}
            isActive={isSelected}
            aria-label={counted ?? undefined}
            aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
            tooltip={tooltip}
            // `styles.css` leaves room for the count left of the disclosure arrow.
            className={SELECTED}
          >
            {Icon ? <Icon /> : null}
            <ShortcutLabel label={label} digit={digit} />
          </SidebarMenuButton>
          {counted ? <EntryBadge {...badge} dot={false} beside /> : null}
          <SidebarMenuAction
            render={<CollapsibleTrigger />}
            aria-label={label}
            className='data-panel-open:rotate-90'
          >
            <ChevronRight />
          </SidebarMenuAction>
        </>
      ) : (
        <SidebarMenuButton
          render={<CollapsibleTrigger />}
          aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
          tooltip={tooltip}
        >
          {Icon ? <Icon /> : null}
          <ShortcutLabel label={label} digit={digit} />
          <ChevronRight className='ml-auto transition-transform group-data-panel-open/menu-button:rotate-90' />
        </SidebarMenuButton>
      )}
      <CollapsibleContent>
        <SidebarMenuSub>
          {children.map((child) => (
            <NavigationSubItem
              key={routeKey(child.route)}
              item={child}
              selectedKey={selectedKey}
              onNavigate={navigate}
            />
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}


/**
 * Opportunities exposes List and Kanban as a contextual second-level menu.
 * The selected view lives in the URL, so direct links, reloads and history
 * navigation retain the same presentation.
 */
function OpportunityNavigationPopover({
  item,
  label,
  name,
  selectedKey,
  digit,
  tooltip,
  onNavigate,
}: {
  readonly item: RouteNavigationItem;
  readonly label: string;
  readonly name: string;
  readonly selectedKey: string | undefined;
  /** The numeric shortcut of the entry, shown at the row's end like every other menu entry. */
  readonly digit: number | undefined;
  readonly tooltip?: { children: ReactNode; role: string; sideOffset: number };
  readonly onNavigate: () => void;
}): ReactElement {
  const { t } = useTranslation();
  const { isMobile } = useSidebar();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const restoringFocusRef = useRef(false);
  const Icon = item.route.navigation?.icon;
  const activeView = searchParams.get('view') === 'list' ? 'list' : 'kanban';
  const close = () => setOpen(false);
  const viewSearch = (view: 'list' | 'kanban'): string => {
    const next = new URLSearchParams(searchParams);
    next.set('view', view);
    return `?${next.toString()}`;
  };
  const pageTo = { pathname: item.route.path, search: location.search };

  const viewLinks = (['list', 'kanban'] as const).map((view) => {
    const viewLabel = t(
      view === 'list'
        ? 'crm.opportunities.viewList'
        : 'crm.opportunities.viewKanban',
      { defaultValue: view === 'list' ? 'List' : 'Kanban' },
    );
    return (
      <SidebarMenuItem key={view}>
        <SidebarMenuButton
          render={
            <Link
              to={{ pathname: item.route.path, search: viewSearch(view) }}
              onClick={() => {
                close();
                onNavigate();
              }}
              aria-current={activeView === view ? 'page' : undefined}
            />
          }
          isActive={activeView === view}
          className={SELECTED}
        >
          <span>{viewLabel}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {isMobile ? (
        <>
          <SidebarMenuButton
            render={
              <Link
                to={pageTo}
                onClick={onNavigate}
                aria-keyshortcuts={
                  digit === undefined ? undefined : String(digit)
                }
              />
            }
            isActive={routeKey(item.route) === selectedKey}
            aria-label={name}
            tooltip={tooltip}
            className={SELECTED}
          >
            {Icon ? <Icon /> : null}
            <span>{label}</span>
            <ShortcutKbd digit={digit} className='ml-auto' />
          </SidebarMenuButton>
          <SidebarMenuAction
            render={<PopoverTrigger delay={0} closeDelay={0} />}
            aria-label={t('crm.opportunities.switchView', {
              defaultValue: 'Choose opportunity view',
            })}
          >
            <ChevronRight />
          </SidebarMenuAction>
        </>
      ) : (
        <SidebarMenuButton
          isActive={routeKey(item.route) === selectedKey}
          className={`${SELECTED} data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground`}
          aria-label={name}
          tooltip={tooltip}
          render={
            <PopoverTrigger
              openOnHover
              delay={0}
              closeDelay={0}
              onClick={(event) => {
                event.preventBaseUIHandler();
                close();
              }}
              onFocus={(event) => {
                if (restoringFocusRef.current) {
                  restoringFocusRef.current = false;
                  return;
                }
                if (event.currentTarget.matches(':focus-visible')) setOpen(true);
              }}
              role='link'
              render={
                <Link
                  to={pageTo}
                  onClick={onNavigate}
                  aria-current={routeKey(item.route) === selectedKey ? 'page' : undefined}
                  aria-keyshortcuts={
                    digit === undefined ? undefined : String(digit)
                  }
                />
              }
            />
          }
        >
          {Icon ? <Icon /> : null}
          <span>{label}</span>
          <ShortcutKbd digit={digit} className='ml-auto' />
        </SidebarMenuButton>
      )}
      <PopoverContent
        side='right'
        align='start'
        sideOffset={8}
        initialFocus={false}
        finalFocus={(interaction) => {
          restoringFocusRef.current = interaction === 'keyboard';
          return interaction === 'keyboard';
        }}
        className='max-h-(--available-height) w-max min-w-40 max-w-sm gap-0.5 overflow-y-auto border border-sidebar-border bg-sidebar p-1.5 text-sidebar-foreground shadow-lg'
      >
        <PopoverTitle className='px-2 pt-1 pb-0.5 text-xs font-medium whitespace-nowrap text-muted-foreground'>
          {label}
        </PopoverTitle>
        <SidebarMenu>{viewLinks}</SidebarMenu>
      </PopoverContent>
    </Popover>
  );
}

/**
 * An entry's count at the row's end, on a round ground of its own; work under way in the primary color behind a
 * pulsing dot. The primitive hides it in the icon mode, where a dot on the icon's corner keeps it noticed and the
 * tooltip carries the count. The words are the entry's, so this is hidden from screen readers.
 */
function EntryBadge({
  count,
  live,
  attention,
  text,
  dot,
  beside = false,
}: {
  readonly count: number;
  readonly live: boolean;
  /** A declared badge's `attention` tone: the count on the primary color. */
  readonly attention: boolean;
  readonly text: string;
  readonly dot: boolean;
  /** The row also has a disclosure arrow at its end, so the count sits left of it. */
  readonly beside?: boolean;
}): ReactElement {
  return (
    <>
      <SidebarMenuBadge
        aria-hidden
        title={live ? text : undefined}
        className={`${badgeTone({ live, attention })}${beside ? ' right-8' : ''}`}
      >
        <BadgeCount count={count} live={live} />
      </SidebarMenuBadge>
      {dot && (
        <span
          aria-hidden
          data-slot='navigation-badge-dot'
          className={`pointer-events-none absolute top-1 right-1 size-2 rounded-full bg-primary ${live ? PULSE : ''}`}
        />
      )}
    </>
  );
}

/**
 * A sub-menu entry's count, at the end of its row inside the link, in the same colors as a top-level entry's. The
 * words are the entry's, so this is hidden from screen readers.
 */
function SubEntryBadge({
  count,
  live,
  attention,
  text,
}: {
  readonly count: number;
  readonly live: boolean;
  readonly attention: boolean;
  readonly text: string;
}): ReactElement {
  return (
    <span
      aria-hidden
      data-slot='navigation-sub-badge'
      title={live ? text : undefined}
      className={`ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center px-1 text-xs font-medium tabular-nums ${badgeTone({ live, attention })}`}
    >
      <BadgeCount count={count} live={live} />
    </span>
  );
}

const PULSE = 'animate-pulse motion-reduce:animate-none';

/** The colors of an entry's count: work under way, a declared `attention` tone, or a neutral count. */
function badgeTone({
  live,
  attention,
}: {
  readonly live: boolean;
  readonly attention: boolean;
}): string {
  if (live)
    return 'gap-1 rounded-full bg-primary/10 px-1.5 text-primary dark:bg-primary/20';
  if (attention)
    return 'rounded-full bg-primary px-1.5 text-primary-foreground peer-hover/menu-button:text-primary-foreground peer-data-active/menu-button:text-primary-foreground';
  return 'rounded-full bg-foreground/8 px-1.5 dark:bg-foreground/15';
}

function BadgeCount({
  count,
  live,
}: {
  readonly count: number;
  readonly live: boolean;
}): ReactElement {
  return (
    <>
      {live && <span className={`size-1.5 rounded-full bg-primary ${PULSE}`} />}
      {count > 99 ? '99+' : count}
    </>
  );
}

/** An entry inside a sub-menu: a link, or a collapsible sub-menu of its own. */
function NavigationSubItem({
  item,
  selectedKey,
  onNavigate,
}: ItemProps): ReactElement | null {
  const label = useItemLabel(item);
  const Icon = item.route.navigation?.icon;
  const isSelected = routeKey(item.route) === selectedKey;
  const disclosure = useDisclosure(item, selectedKey);
  const badge = useNavigationBadge(item);
  const digit = useShortcutDigit(item);
  const children = item.children;
  if (item.section)
    return (
      <NavigationSection
        item={item}
        selectedKey={selectedKey}
        onNavigate={onNavigate}
      />
    );
  if (children.length === 0 && !item.route.componentLoader) return null;

  const link = item.route.componentLoader ? (
    <Link
      to={item.route.path}
      onClick={onNavigate}
      aria-current={isSelected ? 'page' : undefined}
    />
  ) : undefined;
  // A page entry, with or without a sub-menu of its own, carries its count at the end of the link.
  const counted = link && badge.count > 0 ? `${label} · ${badge.text}` : null;
  const content = (
    <>
      {Icon ? <Icon /> : null}
      <span className='min-w-0 flex-1 truncate'>{label}</span>
      <ShortcutKbd digit={digit} />
      {counted ? <SubEntryBadge {...badge} /> : null}
    </>
  );

  if (children.length === 0)
    return (
      <SidebarMenuSubItem>
        <SidebarMenuSubButton
          render={link}
          isActive={isSelected}
          // A counted entry is named with its count, as a top-level entry is.
          aria-label={counted ?? undefined}
          aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
          className={SELECTED}
        >
          {content}
        </SidebarMenuSubButton>
      </SidebarMenuSubItem>
    );

  return (
    <Collapsible
      open={disclosure.expanded}
      onOpenChange={disclosure.setExpanded}
      render={<SidebarMenuSubItem />}
    >
      {link ? (
        <>
          <SidebarMenuSubButton
            render={link}
            isActive={isSelected}
            aria-label={counted ?? undefined}
            aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
            className={`${SELECTED} pr-8!`}
          >
            {content}
          </SidebarMenuSubButton>
          <SidebarMenuAction
            render={<CollapsibleTrigger />}
            aria-label={label}
            className='top-1 data-panel-open:rotate-90'
          >
            <ChevronRight />
          </SidebarMenuAction>
        </>
      ) : (
        <SidebarMenuSubButton
          render={<CollapsibleTrigger />}
          aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
        >
          {Icon ? <Icon /> : null}
          <span className='min-w-0 flex-1 truncate'>{label}</span>
          <ShortcutKbd digit={digit} />
          <ChevronRight className='ml-auto transition-transform in-data-panel-open:rotate-90' />
        </SidebarMenuSubButton>
      )}
      <CollapsibleContent>
        <SidebarMenuSub>
          {children.map((child) => (
            <NavigationSubItem
              key={routeKey(child.route)}
              item={child}
              selectedKey={selectedKey}
              onNavigate={onNavigate}
            />
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A disclosure that opens when the selection moves into it and otherwise keeps what the person chose, so navigating
 * elsewhere does not discard other groups' state.
 */
function useDisclosure(
  item: RouteNavigationItem,
  selectedKey: string | undefined,
): { expanded: boolean; setExpanded: (expanded: boolean) => void } {
  const selected = containsSelection(item, selectedKey);
  const [disclosure, setDisclosure] = useState({
    key: selectedKey,
    expanded: selected,
  });
  if (disclosure.key !== selectedKey)
    setDisclosure({
      key: selectedKey,
      expanded: selected || disclosure.expanded,
    });
  return {
    expanded: disclosure.expanded,
    setExpanded: (expanded) => setDisclosure({ key: selectedKey, expanded }),
  };
}

function containsSelection(
  item: RouteNavigationItem,
  id: string | undefined,
): boolean {
  return (
    routeKey(item.route) === id ||
    item.children.some((child) => containsSelection(child, id))
  );
}

/**
 * The icon mode's entry with children: the icon opens its children in a popover on hover or keyboard focus, as a
 * tooltip cannot hold links. A parent with a page of its own stays a link, and a group holding the selected page is
 * highlighted.
 */
function NavigationPopover({
  item,
  label,
  name,
  digit,
  selectedKey,
}: {
  readonly item: RouteNavigationItem;
  readonly label: string;
  /** The entry's accessible name: its label, with its count when it has one. */
  readonly name: string;
  /** The digit that opens the entry, shown in the popup's title in the icon mode. */
  readonly digit: number | undefined;
  readonly selectedKey: string | undefined;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const restoringFocusRef = useRef(false);
  const Icon = item.route.navigation?.icon;
  const page = Boolean(item.route.componentLoader);
  const close = () => setOpen(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SidebarMenuButton
        isActive={containsSelection(item, selectedKey)}
        className={`${SELECTED} data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground`}
        render={
          <PopoverTrigger
            openOnHover
            delay={0}
            closeDelay={0}
            onClick={
              page
                ? (event) => {
                    event.preventBaseUIHandler();
                    close();
                  }
                : undefined
            }
            onFocus={(event) => {
              if (restoringFocusRef.current) {
                restoringFocusRef.current = false;
                return;
              }
              if (event.currentTarget.matches(':focus-visible')) setOpen(true);
            }}
            nativeButton={!page}
            role={page ? 'link' : undefined}
            render={
              page ? (
                <Link
                  to={item.route.path}
                  aria-current={
                    routeKey(item.route) === selectedKey ? 'page' : undefined
                  }
                />
              ) : (
                <button type='button' />
              )
            }
          />
        }
        aria-label={name}
        aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
      >
        {Icon ? <Icon /> : <span>{label}</span>}
      </SidebarMenuButton>
      <PopoverContent
        side='right'
        align='start'
        sideOffset={8}
        initialFocus={false}
        // Returning focus after Escape must not reopen the popup.
        finalFocus={(interaction) => {
          restoringFocusRef.current = interaction === 'keyboard';
          return interaction === 'keyboard';
        }}
        className='max-h-(--available-height) w-max min-w-40 max-w-sm gap-0.5 overflow-y-auto border border-sidebar-border bg-sidebar p-1.5 text-sidebar-foreground shadow-lg'
      >
        <PopoverTitle className='flex items-center gap-2 px-2 pt-1 pb-0.5 text-xs font-medium whitespace-nowrap text-muted-foreground'>
          {label}
          <ShortcutKbd digit={digit} />
        </PopoverTitle>
        <SidebarMenu>
          {item.children.map((child) => (
            <NavigationItem
              key={routeKey(child.route)}
              item={child}
              selectedKey={selectedKey}
              inPopover
              onNavigate={close}
            />
          ))}
        </SidebarMenu>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The "More" entry: the overflow items in a dropdown, opened by clicking it or by pressing 9. The
 * primitive owns the menu's keyboard behavior (arrow keys, Tab, Enter/Space, and Escape returning focus
 * to the trigger); the digits only decide when it opens.
 */
function NavigationMore({
  items,
  open,
  onOpenChange,
  selectedKey,
}: {
  readonly items: readonly RouteNavigationItem[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly selectedKey: string | undefined;
}): ReactElement {
  const { t } = useTranslation();
  const { state, isMobile } = useSidebar();
  const collapsed = state === 'collapsed' && !isMobile;
  const label = t('navigation.more', { defaultValue: 'More' });
  const rowRef = useRef<HTMLLIElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    // A digit that closes More unmounts the focused entry; leave focus on the trigger, not on the body.
    if (wasOpen.current && !open) {
      const active = document.activeElement;
      if (!active || active === document.body)
        rowRef.current
          ?.querySelector<HTMLElement>('[data-slot="dropdown-menu-trigger"]')
          ?.focus();
    }
    wasOpen.current = open;
  }, [open]);
  return (
    <SidebarMenuItem ref={rowRef}>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <SidebarMenuButton
          render={<DropdownMenuTrigger />}
          isActive={items.some((item) => containsSelection(item, selectedKey))}
          aria-label={label}
          aria-keyshortcuts={String(MORE_NAVIGATION_SHORTCUT)}
          tooltip={shortcutTooltip(label, MORE_NAVIGATION_SHORTCUT)}
          className={SELECTED}
        >
          <Ellipsis />
          <span className='flex min-w-0 flex-1 items-center gap-2'>
            <span className='truncate'>{label}</span>
            <ShortcutKbd digit={MORE_NAVIGATION_SHORTCUT} className='ml-auto' />
          </span>
        </SidebarMenuButton>
        <DropdownMenuContent
          side={collapsed ? 'right' : 'bottom'}
          align='start'
          sideOffset={8}
          className='min-w-48'
          onKeyDown={(event) => {
            // An open menu owns printable keys for its typeahead, so the shell's listener never sees a
            // second 9; close here so 9 still toggles More.
            if (
              event.key === String(MORE_NAVIGATION_SHORTCUT) &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              !event.shiftKey &&
              !event.repeat &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              onOpenChange(false);
            }
          }}
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel>{label}</DropdownMenuLabel>
            {items.map((item) => (
              <MoreEntry
                key={routeKey(item.route)}
                item={item}
                selectedKey={selectedKey}
              />
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

/** One overflow entry in More: a page as a menu item, a group as a heading over its entries. */
function MoreEntry({
  item,
  selectedKey,
}: {
  readonly item: RouteNavigationItem;
  readonly selectedKey: string | undefined;
}): ReactElement | null {
  const label = useItemLabel(item);
  const Icon = item.route.navigation?.icon;
  const closeSheet = useCloseOnNavigate();
  if (!item.route.componentLoader) {
    if (item.children.length === 0) return null;
    return (
      <DropdownMenuGroup>
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {item.children.map((child) => (
          <MoreEntry
            key={routeKey(child.route)}
            item={child}
            selectedKey={selectedKey}
          />
        ))}
      </DropdownMenuGroup>
    );
  }
  const isSelected = routeKey(item.route) === selectedKey;
  return (
    <DropdownMenuItem
      render={<Link to={item.route.path} onClick={closeSheet} />}
      aria-current={isSelected ? 'page' : undefined}
      className={isSelected ? 'font-medium' : undefined}
    >
      {Icon ? <Icon /> : null}
      <span className='truncate'>{label}</span>
    </DropdownMenuItem>
  );
}

/** The localized hint that the menu has numeric shortcuts, kept quiet under the navigation. */
function ShortcutHint({
  hasMore,
}: {
  readonly hasMore: boolean;
}): ReactElement {
  const { t } = useTranslation();
  return (
    <p className='px-4 pt-1 pb-2 text-[11px] leading-4 text-sidebar-foreground/50 group-data-[collapsible=icon]:hidden'>
      {hasMore
        ? t('navigation.shortcutsHint', {
            defaultValue: 'Shortcuts: 1–8 · 9 More',
          })
        : t('navigation.shortcutsHintMain', {
            defaultValue: 'Shortcuts: 1–8',
          })}
    </p>
  );
}
