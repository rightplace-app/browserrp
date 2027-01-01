// Builds the host sidebar model for the Browser Applet from the page's own tabs.
// Pure: no React, no SDK state.
import type { SidebarItem, SidebarModel, SidebarToolbarItem } from "@rightplace/applet-sdk/v2";
import { displayAddress, hostOf } from "./address.js";
import { MAX_TABS, type BrowserTab } from "./tabs.js";

/** Somebody at a tab's website now. */
export interface TabPerson {
  id: string;
  name: string;
  picture: string | null;
}

export interface BrowserActiveView {
  url: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

export interface BuildBrowserSidebarModelInput {
  features: readonly string[];
  tabs: BrowserTab[];
  activeId: string;
  active: BrowserActiveView;
  /** Tabs whose view last reported loading: true. */
  loadingIds: ReadonlySet<string>;
  /** Tabs whose site has a sign-in window open. */
  signingInIds?: ReadonlySet<string>;
  /** The active tab's site has a saved login: the toolbar offers to fill it. */
  loginHere?: boolean;
  /** The page is a bookmark. Absent where none can be kept. */
  starred?: boolean;
  /** The bar for the website's width and zoom is open. Absent: there is no website to show in another width. */
  sizeOpen?: boolean;
  /** Each tab's browser view id, for the hover card picture the host draws. */
  viewIds?: Readonly<Record<string, string>>;
  /** Tabs whose website this page has opened. The others are drawn dimmed until opened. */
  openedIds?: ReadonlySet<string>;
  /** The app's own Back and Forward go through the website (`ctx.sdk.history`). */
  appHistory?: boolean;
  /** The other people who are at each tab's website now. */
  people?: ReadonlyMap<string, TabPerson[]>;
  /** Tabs this person cannot close or move: they may only look at what everybody has. */
  fixedIds?: ReadonlySet<string>;
}

type HoverCard = NonNullable<SidebarItem["hoverCard"]>;

/** The card with `pictureKey` (sidebar feature "itemHoverCardPicture"): the host keeps
 *  the tab's picture under it until no row names it. */
function withPictureKey(card: HoverCard, pictureKey: string | null): HoverCard {
  if (pictureKey === null) return card;
  const keyed = { ...card, pictureKey };
  return keyed;
}

export function buildBrowserSidebarModel(input: BuildBrowserSidebarModelInput): SidebarModel | null {
  const { features, tabs, activeId, active, loadingIds, signingInIds, viewIds = {}, openedIds, loginHere = false, starred, sizeOpen, people, fixedIds } = input;
  if (!features.includes("fieldLauncher") || !features.includes("itemActions")) return null;

  // Reload at the left edge; New tab at the right (as sidebar browsers do). Back and Forward are the app's own, in its
  // header (owner, 2027-01-01); an older RightPlace, whose header does not go through websites, has them here.
  // A host without spacers keeps them in one group with a separator.
  const toolbarItems: SidebarToolbarItem[] = [
    ...(input.appHistory ? [] : [
      { type: "button" as const, id: "back", icon: "ChevronLeft", label: "Back", disabled: !active.canGoBack },
      { type: "button" as const, id: "forward", icon: "ChevronRight", label: "Forward", disabled: !active.canGoForward },
    ]),
    active.loading
      ? { type: "button", id: "stop", icon: "X", label: "Stop" }
      : { type: "button", id: "reload", icon: "RotateCw", label: "Reload", disabled: active.url === null },
    ...(starred === undefined ? [] : [{ type: "button" as const, id: "star", icon: "Star", label: starred ? "Remove bookmark" : "Bookmark this page", pressed: starred }]),
    ...(loginHere ? [{ type: "button" as const, id: "fillLogin", icon: "KeyRound", label: "Fill saved login" }] : []),
    features.includes("toolbarSpacer") ? { type: "spacer" } : { type: "separator" },
    ...(sizeOpen === undefined ? [] : [{ type: "button" as const, id: "size", icon: "MonitorSmartphone", label: "Width and zoom", pressed: sizeOpen }]),
    { type: "button", id: "newTab", icon: "Plus", label: "New tab", disabled: tabs.length >= MAX_TABS },
  ];

  // One line per tab: its icon and title. The address is in the field above.
  const openInPane = features.includes("listOpenInPane");
  // A host that can open this same browser in the pane shows the whole list there.
  const openPageInPane = openInPane && features.includes("listOpenInPanePage");
  const hoverCard = features.includes("itemHoverCard");
  // The host keeps each tab's last picture until the tab closes, and asks for one of a
  // tab that has none.
  const keepPicture = hoverCard && features.includes("itemHoverCardPicture");
  const items: SidebarItem[] = tabs.map((tab) => {
    const host = hostOf(tab.url ?? "");
    const loading = loadingIds.has(tab.id);
    const signingIn = signingInIds?.has(tab.id) === true;
    return {
      id: tab.id,
      label: tab.title || host || "New tab",
      icon: loading ? "Loader" : signingIn ? "KeyRound" : "Globe",
      // The site's sign-in window is open: the person finishes there.
      ...(signingIn ? { trailing: "Signing in…" } : {}),
      ...(features.includes("favicon") && tab.url !== null && !loading ? { favicon: tab.url } : {}),
      iconTone: "muted",
      // A tab whose website was not opened since the browser opened looks dimmer.
      ...(openedIds && tab.url !== null && !openedIds.has(tab.id) ? { muted: true } : {}),
      ...(fixedIds?.has(tab.id) ? {} : { actions: [{ id: "close", icon: "X", label: "Close tab" }] }),
      // Their pictures stand at the end of the row and jump now and then.
      ...(features.includes("itemPeople") && people?.has(tab.id)
        ? { people: people.get(tab.id) }
        : {}),
      // Dragged onto a pane, this browser opens there with the tab shown (an older host
      // opens a browser of its own with only that tab).
      ...(openInPane && tab.url !== null
        ? {
            openInPane: openPageInPane
              ? { target: "page" as const, seed: { tabId: tab.id, url: tab.url } }
              : { seed: { url: tab.url } },
          }
        : {}),
      // Resting on a tab shows its title, full address and its last picture beside the sidebar.
      ...(hoverCard && tab.url !== null
        ? {
            hoverCard: withPictureKey(
              {
                title: tab.title || host || "New tab",
                text: displayAddress(tab.url),
                ...(viewIds[tab.id] ? { browserView: viewIds[tab.id] } : {}),
              },
              keepPicture ? tab.id : null,
            ),
          }
        : {}),
    };
  });

  return {
    ...(features.includes("densityComfortable") ? { density: "comfortable" as const } : {}),
    toolbar: { items: toolbarItems },
    body: [
      {
        type: "fields",
        id: "address",
        fields: [
          {
            id: "address",
            launcher: true,
            placeholder: "Search or type an address",
            // The site only, as sidebar browsers show it; the full address opens on click.
            value: hostOf(active.url ?? "") || displayAddress(active.url),
          },
        ],
      },
      {
        type: "list",
        id: "tabs",
        selected: [activeId],
        ...(features.includes("listReorder") && !fixedIds ? { reorderable: true } : {}),
        // New tab also sits at the top of the list, where it needs no scrolling.
        ...(features.includes("listAddRow") && tabs.length < MAX_TABS
          ? { addRow: { id: "newTab", label: "New tab", icon: "Plus" } }
          : {}),
        items,
      },
    ],
  };
}
