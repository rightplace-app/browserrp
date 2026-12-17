// Builds the host sidebar model for the Browser Applet from the page's own tabs.
// Pure: no React, no SDK state.
import type { SidebarItem, SidebarModel, SidebarToolbarItem } from "@rightplace/applet-sdk/v2";
import { displayAddress, hostOf } from "./address.js";
import { MAX_TABS, type BrowserTab } from "./tabs.js";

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
}

export function buildBrowserSidebarModel(input: BuildBrowserSidebarModelInput): SidebarModel | null {
  const { features, tabs, activeId, active, loadingIds } = input;
  if (!features.includes("fieldLauncher") || !features.includes("itemActions")) return null;

  // Back, forward and reload at the left edge; New tab at the right (as sidebar browsers do).
  // A host without spacers keeps them in one group with a separator.
  const toolbarItems: SidebarToolbarItem[] = [
    { type: "button", id: "back", icon: "ChevronLeft", label: "Back", disabled: !active.canGoBack },
    { type: "button", id: "forward", icon: "ChevronRight", label: "Forward", disabled: !active.canGoForward },
    active.loading
      ? { type: "button", id: "stop", icon: "X", label: "Stop" }
      : { type: "button", id: "reload", icon: "RotateCw", label: "Reload", disabled: active.url === null },
    features.includes("toolbarSpacer") ? { type: "spacer" } : { type: "separator" },
    { type: "button", id: "newTab", icon: "Plus", label: "New tab", disabled: tabs.length >= MAX_TABS },
  ];

  // One line per tab: its icon and title. The address is in the field above.
  const openInPane = features.includes("listOpenInPane");
  const items: SidebarItem[] = tabs.map((tab) => {
    const host = hostOf(tab.url ?? "");
    const loading = loadingIds.has(tab.id);
    return {
      id: tab.id,
      label: tab.title || host || "New tab",
      icon: loading ? "Loader" : "Globe",
      ...(features.includes("favicon") && tab.url !== null && !loading ? { favicon: tab.url } : {}),
      iconTone: "muted",
      actions: [{ id: "close", icon: "X", label: "Close tab" }],
      // Dragged onto a pane, the tab moves into a browser of its own there.
      ...(openInPane && tab.url !== null ? { openInPane: { seed: { url: tab.url } } } : {}),
    };
  });

  return {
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
        ...(features.includes("listReorder") ? { reorderable: true } : {}),
        items,
      },
    ],
  };
}
