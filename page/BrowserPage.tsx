import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, Copy, Globe, List, Plus, RotateCw, Search, X } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type BrowserViewEventLike,
} from "@rightplace/ui";
import {
  useSidebarHost,
  type AppletCtx,
  type SidebarHostMenuItem,
} from "@rightplace/applet-sdk/v2";
import {
  decodeSaved,
  displayAddress,
  hostOf,
  isToolTab,
  isWebAddress,
  startAddress,
  toAddress,
  type SavedAddress,
} from "./address.js";
import AddressBox, { type AddressBoxChoice, type AddressBoxMode } from "./AddressBox.js";
import { injectBrowserStyles } from "./browserStyles.js";
import { buildBrowserSidebarModel } from "./browser-host-sidebar.js";
import TabView, { NoticeBody, type TabHandle } from "./TabView.js";
import {
  HISTORY_KEY,
  LAST_ADDRESS_KEY,
  MAX_TABS,
  TABS_KEY,
  addTab,
  closeTab,
  decodeHistory,
  decodeTabs,
  encodeHistory,
  encodeTabs,
  mountedSet,
  moveTabs,
  openSeedUrl,
  openingTabs,
  remember,
  selectTab,
  type BrowserTab,
  type BrowserTabsState,
  type HistoryEntry,
  type SavedTabs,
} from "./tabs.js";

injectBrowserStyles();

/** Core's applet_state composite key has no resourceId dimension; include the Resource
 *  (or tool tab) id in the key so two browsers do not share their tabs and history. */
function scopedStateKey(resourceId: string, key: string): string {
  return `${key}:${resourceId}`;
}

/** How long after the last change tabs and history are saved. */
const SAVE_DELAY_MS = 600;
const NO_SUBSCRIPTION = () => () => {};
const ALWAYS_VISIBLE = () => "visible" as const;
const EMPTY_FEATURES: readonly string[] = [];

type Opening =
  | { state: "loading" }
  | { state: "ready"; start: string }
  | { state: "no-address" }
  | { state: "error"; message: string };

interface ViewInfo {
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

const EMPTY_VIEW_INFO: ViewInfo = { loading: false, canGoBack: false, canGoForward: false };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One browser: its website tabs live in the app's left sidebar; the page area shows
 * only the selected tab's website. Each tab is a view RightPlace places over this page
 * (`ctx.sdk.browserView`); this page knows its tabs, their addresses and titles, and
 * nothing of what is in them.
 */
export default function BrowserPage({ ctx }: { ctx: AppletCtx }) {
  const resourceId = ctx.resourceId ?? "";
  const sdk = ctx.sdk.browserView;
  const tabsStateRef = useRef<BrowserTabsState | null>(null);
  const handlesRef = useRef(new Map<string, TabHandle>());
  const startRef = useRef<string | null>(null);

  const [opening, setOpening] = useState<Opening>({ state: "loading" });
  const [tabsState, setTabsState] = useState<BrowserTabsState | null>(null);
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [viewInfo, setViewInfo] = useState<Record<string, ViewInfo>>({});
  const [addressBox, setAddressBox] = useState<{ mode: AddressBoxMode; initialText: string } | null>(null);
  const seedRef = useRef<Promise<unknown> | null>(null);

  const activity = ctx.viewActivity;
  const tabVisible =
    useSyncExternalStore(activity?.subscribe ?? NO_SUBSCRIPTION, activity?.getSnapshot ?? ALWAYS_VISIBLE) === "visible";

  // Where this browser opens: its start address, and the tabs and history it kept.
  useEffect(() => {
    let live = true;
    (async () => {
      if (!resourceId) {
        setOpening({ state: "no-address" });
        return;
      }
      try {
        // A tool tab, or a Resource with no start address, starts with an empty address field.
        const start = isToolTab(resourceId) ? "" : startAddress(await ctx.sdk.resource?.getConfig(resourceId)) ?? "";
        if (!live) return;
        let savedTabsRaw: string | null | undefined = null;
        let savedLast: SavedAddress | null = null;
        let historyRaw: string | null | undefined = null;
        try {
          savedTabsRaw = await ctx.sdk.appletState?.get({ resourceId, scopeKey: scopedStateKey(resourceId, TABS_KEY) });
        } catch {
          // Without saved tabs the browser opens at its start address.
        }
        if (!live) return;
        // The old single-address key is read only when there are no saved tabs.
        if (savedTabsRaw == null) {
          try {
            savedLast = decodeSaved(await ctx.sdk.appletState?.get({ resourceId, scopeKey: LAST_ADDRESS_KEY }));
          } catch {
            // Without the saved address the browser opens at its start address.
          }
        }
        try {
          historyRaw = await ctx.sdk.appletState?.get({ resourceId, scopeKey: scopedStateKey(resourceId, HISTORY_KEY) });
        } catch {
          // Without saved history the suggestions start empty.
        }
        if (!live) return;
        let initialState = openingTabs(start, decodeTabs(savedTabsRaw), savedLast);
        // A page that opened this browser with a URL seed (for example a Docs link) shows it.
        if (seedRef.current === null) {
          seedRef.current = Promise.resolve(ctx.sdk.workspaces?.takeSeed?.() ?? null).catch(() => null);
        }
        let history = decodeHistory(historyRaw);
        const seed = await seedRef.current;
        if (!live) return;
        const seedUrl = seed && typeof seed === "object" && typeof (seed as { url?: unknown }).url === "string"
          ? (seed as { url: string }).url
          : null;
        if (seedUrl && isWebAddress(seedUrl)) {
          initialState = openSeedUrl(initialState, seedUrl);
          history = remember(history, seedUrl, "", Date.now());
        }
        tabsStateRef.current = initialState;
        startRef.current = start;
        setTabsState(initialState);
        setShown(new Set([initialState.activeId]));
        setHistory(history);
        setOpening({ state: "ready", start });
      } catch (error) {
        if (live) setOpening({ state: "error", message: messageOf(error) });
      }
    })();
    return () => {
      live = false;
    };
  }, [ctx, resourceId]);

  // Save the whole saved-tabs value a little after it settles, and when the page goes.
  const pendingTabs = useRef<{ timer: number; value: SavedTabs } | null>(null);
  const writeTabs = useCallback(
    (value: SavedTabs) => {
      const pending = pendingTabs.current;
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingTabs.current = null;
      }
      void ctx.sdk.appletState
        ?.set({ resourceId, scopeKey: scopedStateKey(resourceId, TABS_KEY), valueJson: encodeTabs(value) })
        .catch(() => {});
    },
    [ctx, resourceId],
  );
  const flushTabs = useCallback(() => {
    const pending = pendingTabs.current;
    if (pending) writeTabs(pending.value);
  }, [writeTabs]);
  useEffect(() => {
    if (opening.state !== "ready" || !tabsState || startRef.current === null) return;
    if (pendingTabs.current) window.clearTimeout(pendingTabs.current.timer);
    pendingTabs.current = {
      value: { start: startRef.current, tabs: tabsState.tabs, activeId: tabsState.activeId },
      timer: window.setTimeout(flushTabs, SAVE_DELAY_MS),
    };
  }, [tabsState, opening, flushTabs]);
  useEffect(() => flushTabs, [flushTabs]);

  // History saves under its own timer.
  const pendingHistory = useRef<{ timer: number; value: HistoryEntry[] } | null>(null);
  const writeHistory = useCallback(
    (value: HistoryEntry[]) => {
      const pending = pendingHistory.current;
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingHistory.current = null;
      }
      void ctx.sdk.appletState
        ?.set({ resourceId, scopeKey: scopedStateKey(resourceId, HISTORY_KEY), valueJson: encodeHistory(value) })
        .catch(() => {});
    },
    [ctx, resourceId],
  );
  const flushHistory = useCallback(() => {
    const pending = pendingHistory.current;
    if (pending) writeHistory(pending.value);
  }, [writeHistory]);
  useEffect(() => {
    if (opening.state !== "ready") return;
    if (pendingHistory.current) window.clearTimeout(pendingHistory.current.timer);
    pendingHistory.current = { value: history, timer: window.setTimeout(flushHistory, SAVE_DELAY_MS) };
  }, [history, opening, flushHistory]);
  useEffect(() => flushHistory, [flushHistory]);

  const rememberUrl = useCallback((url: string, title: string) => {
    if (!isWebAddress(url)) return;
    setHistory((prev) => remember(prev, url, title, Date.now()));
  }, []);

  const commitTabs = useCallback((updater: (state: BrowserTabsState) => BrowserTabsState): BrowserTabsState | null => {
    const current = tabsStateRef.current;
    if (!current) return null;
    const next = updater(current);
    if (next === current) return current;
    tabsStateRef.current = next;
    setTabsState(next);
    setShown((prev) => {
      if (prev.has(next.activeId)) return prev;
      const copy = new Set(prev);
      copy.add(next.activeId);
      return copy;
    });
    return next;
  }, []);

  const activeHandle = useCallback((): TabHandle | null => {
    const current = tabsStateRef.current;
    return current ? handlesRef.current.get(current.activeId) ?? null : null;
  }, []);

  const openAddressBox = useCallback((mode: AddressBoxMode) => {
    const current = tabsStateRef.current;
    if (!current) return;
    if (mode === "new" && current.tabs.length >= MAX_TABS) return;
    // The keyboard may be in the site: bring it back to this page first.
    handlesRef.current.get(current.activeId)?.blur();
    const active = current.tabs.find((tab) => tab.id === current.activeId);
    setAddressBox({
      mode,
      initialText: mode === "current" ? active?.url ?? "" : "",
    });
  }, []);

  const selectTabId = useCallback(
    (id: string) => {
      commitTabs((state) => selectTab(state, id));
    },
    [commitTabs],
  );

  const closeTabId = useCallback(
    (id: string) => {
      commitTabs((state) => closeTab(state, id));
    },
    [commitTabs],
  );

  const closeOtherTabs = useCallback(
    (id: string) => {
      const current = tabsStateRef.current;
      if (!current) return;
      const tab = current.tabs.find((candidate) => candidate.id === id);
      if (!tab || current.tabs.length === 1) return;
      commitTabs(() => ({ tabs: [tab], activeId: tab.id }));
    },
    [commitTabs],
  );

  const navigateActive = useCallback(
    (target: string) => {
      const current = tabsStateRef.current;
      if (!current) return;
      const tab = current.tabs.find((candidate) => candidate.id === current.activeId);
      if (!tab) return;
      const hadUrl = tab.url !== null;
      commitTabs((state) => ({
        ...state,
        tabs: state.tabs.map((candidate) =>
          candidate.id === state.activeId ? { ...candidate, url: target } : candidate,
        ),
      }));
      rememberUrl(target, tab.title);
      // The first address opens the view; later ones go through it.
      if (hadUrl) handlesRef.current.get(tab.id)?.navigate(target);
    },
    [commitTabs, rememberUrl],
  );

  const handleKey = useCallback(
    (rawKey: string): boolean => {
      const key = rawKey.toLowerCase();
      const current = tabsStateRef.current;
      if (!current) return false;
      const handle = handlesRef.current.get(current.activeId);
      if (key === "l") {
        openAddressBox("current");
        return true;
      }
      if (key === "r") {
        handle?.reload();
        return true;
      }
      if (key === "[") {
        handle?.back();
        return true;
      }
      if (key === "]") {
        handle?.forward();
        return true;
      }
      if (/^[1-9]$/.test(key)) {
        const n = Number(key);
        const tab = n === 9 ? current.tabs[current.tabs.length - 1] : current.tabs[n - 1];
        if (tab) selectTabId(tab.id);
        return true;
      }
      return false;
    },
    [openAddressBox, selectTabId],
  );

  const onTabEvent = useCallback(
    (tabId: string, event: BrowserViewEventLike) => {
      const current = tabsStateRef.current;
      switch (event.type) {
        case "address": {
          if (!current) return;
          const tab = current.tabs.find((candidate) => candidate.id === tabId);
          if (!tab) return;
          commitTabs((state) => ({
            ...state,
            tabs: state.tabs.map((candidate) =>
              candidate.id === tabId ? { ...candidate, url: event.url } : candidate,
            ),
          }));
          rememberUrl(event.url, tab.title);
          break;
        }
        case "title": {
          if (!current) return;
          const tab = current.tabs.find((candidate) => candidate.id === tabId);
          if (!tab) return;
          commitTabs((state) => ({
            ...state,
            tabs: state.tabs.map((candidate) =>
              candidate.id === tabId ? { ...candidate, title: event.title } : candidate,
            ),
          }));
          if (tab.url) rememberUrl(tab.url, event.title);
          break;
        }
        case "loading":
          setViewInfo((prev) => ({
            ...prev,
            [tabId]: { loading: event.loading, canGoBack: event.canGoBack, canGoForward: event.canGoForward },
          }));
          break;
        case "failed":
        case "closed":
          setViewInfo((prev) =>
            prev[tabId] ? { ...prev, [tabId]: { ...prev[tabId], loading: false } } : prev,
          );
          break;
        case "new-window": {
          if (!current) return;
          if (current.tabs.length >= MAX_TABS) {
            navigateActive(event.url);
          } else {
            const before = current;
            const next = commitTabs((state) => addTab(state, event.url));
            if (next && next !== before) rememberUrl(event.url, "");
          }
          break;
        }
        case "shortcut":
          handleKey(event.key);
          break;
        case "focus":
          setAddressBox(null);
          break;
        default:
          break;
      }
    },
    [commitTabs, handleKey, navigateActive, rememberUrl],
  );

  const handleAddressChoice = useCallback(
    (mode: AddressBoxMode, choice: AddressBoxChoice) => {
      setAddressBox(null);
      const current = tabsStateRef.current;
      if (!current) return;
      if (choice.type === "tab") {
        selectTabId(choice.tabId);
        window.setTimeout(() => handlesRef.current.get(choice.tabId)?.focus(), 0);
        return;
      }
      if (mode === "new") {
        if (current.tabs.length >= MAX_TABS) {
          navigateActive(choice.url);
          window.setTimeout(() => activeHandle()?.focus(), 0);
          return;
        }
        const before = current;
        const next = commitTabs((state) => addTab(state, choice.url));
        if (next && next !== before) {
          rememberUrl(choice.url, "");
          const newId = next.activeId;
          window.setTimeout(() => handlesRef.current.get(newId)?.focus(), 0);
        }
        return;
      }
      navigateActive(choice.url);
      // The user is going to the site: so does the keyboard.
      window.setTimeout(() => activeHandle()?.focus(), 0);
    },
    [activeHandle, commitTabs, navigateActive, rememberUrl, selectTabId],
  );

  const register = useCallback((tabId: string, handle: TabHandle | null) => {
    if (handle) handlesRef.current.set(tabId, handle);
    else handlesRef.current.delete(tabId);
  }, []);

  // The same keys while the keyboard is in this page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "l" || key === "r" || key === "[" || key === "]" || /^[1-9]$/.test(key)) {
        if (handleKey(key)) event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleKey]);

  // Cmd/Ctrl+T goes to this page while it is focused; Cmd/Ctrl+W is claimed unless
  // the browser is down to one empty tab (then it closes the RightPlace tab as usual).
  useEffect(() => {
    return ctx.sdk.commands?.on?.("newTab", () => {
      openAddressBox("new");
    });
  }, [ctx, openAddressBox]);

  const hasOnlyEmptyTab =
    tabsState !== null && tabsState.tabs.length === 1 && tabsState.tabs[0].url === null;
  const claimCloseTab = opening.state === "ready" && tabsState !== null && !hasOnlyEmptyTab;
  useEffect(() => {
    if (!claimCloseTab) return;
    return ctx.sdk.commands?.on?.("closeTab", () => {
      const current = tabsStateRef.current;
      if (current) closeTabId(current.activeId);
    });
  }, [claimCloseTab, closeTabId, ctx]);

  const tabs = tabsState?.tabs ?? [];
  const activeId = tabsState?.activeId ?? "";
  const activeTab = tabs.find((tab) => tab.id === activeId);
  const activeInfo = viewInfo[activeId] ?? EMPTY_VIEW_INFO;

  // The host's footer names the site; the pane tab names the active page.
  const activeHost = hostOf(activeTab?.url ?? "");
  useEffect(() => {
    void ctx.sdk.workspaces?.setFooter?.(activeHost ? { label: activeHost } : null)?.catch(() => {});
  }, [ctx, activeHost]);
  const activeTitle = activeTab ? activeTab.title || hostOf(activeTab.url ?? "") : "";
  useEffect(() => {
    if (!activeTitle) return;
    void ctx.sdk.workspaces?.updateTab?.({ title: activeTitle })?.catch(() => {});
  }, [activeTitle, ctx]);

  // The host sidebar model is built from the page's own state and memoised on its input.
  const features = ctx.sdk.workspaces?.capabilities?.sidebarFeatures;
  const sidebarModel = useMemo(() => {
    if (opening.state !== "ready" || !tabsState) return null;
    const loadingIds = new Set<string>();
    for (const [tabId, info] of Object.entries(viewInfo)) {
      if (info.loading) loadingIds.add(tabId);
    }
    return buildBrowserSidebarModel({
      features: features ?? EMPTY_FEATURES,
      tabs: tabsState.tabs,
      activeId: tabsState.activeId,
      active: {
        url: activeTab?.url ?? null,
        loading: activeInfo.loading,
        canGoBack: activeInfo.canGoBack,
        canGoForward: activeInfo.canGoForward,
      },
      loadingIds,
    });
  }, [activeInfo, activeTab, features, opening.state, tabsState, viewInfo]);

  const { hostSidebar } = useSidebarHost({
    ctx,
    model: sidebarModel,
    onAction: (action, host) => {
      switch (action.type) {
        case "toolbar": {
          const current = tabsStateRef.current;
          if (!current) return;
          const handle = handlesRef.current.get(current.activeId);
          if (action.id === "back") handle?.back();
          else if (action.id === "forward") handle?.forward();
          else if (action.id === "reload") handle?.reload();
          else if (action.id === "stop") handle?.stop();
          else if (action.id === "newTab") openAddressBox("new");
          return;
        }
        case "fieldActivate":
          if (action.blockId === "address" && action.fieldId === "address") openAddressBox("current");
          return;
        case "select":
          if (action.blockId === "tabs") selectTabId(action.id);
          return;
        case "itemAction":
          if (action.blockId === "tabs" && action.actionId === "close") closeTabId(action.id);
          return;
        case "reorder":
          if (action.blockId === "tabs") {
            const before = tabsStateRef.current;
            const next = commitTabs((state) => moveTabs(state, action.ids, action.beforeId));
            if (before && next && next !== before && startRef.current !== null) {
              writeTabs({ start: startRef.current, tabs: next.tabs, activeId: next.activeId });
            }
          }
          return;
        case "contextMenu": {
          const current = tabsStateRef.current;
          if (!current || action.blockId !== "tabs") return;
          if (action.id === null) {
            const items: SidebarHostMenuItem[] = [
              {
                label: "New tab",
                icon: Plus,
                disabled: current.tabs.length >= MAX_TABS,
                onAction: () => openAddressBox("new"),
              },
            ];
            host.presentMenu(action.token, items);
            return;
          }
          const tab = current.tabs.find((candidate) => candidate.id === action.id);
          if (!tab) {
            host.presentMenu(action.token, []);
            return;
          }
          const items: SidebarHostMenuItem[] = [
            {
              label: "Reload",
              icon: RotateCw,
              onAction: () => handlesRef.current.get(tab.id)?.reload(),
            },
            {
              label: "Duplicate tab",
              icon: Copy,
              onAction: () => {
                const before = tabsStateRef.current;
                const next = commitTabs((state) => addTab(state, tab.url));
                if (before && next && next !== before && tab.url) rememberUrl(tab.url, tab.title);
              },
            },
            { separator: true },
            {
              label: "Close tab",
              icon: X,
              danger: true,
              onAction: () => closeTabId(tab.id),
            },
            {
              label: "Close other tabs",
              icon: X,
              disabled: current.tabs.length <= 1,
              onAction: () => closeOtherTabs(tab.id),
            },
          ];
          host.presentMenu(action.token, items);
          return;
        }
        default:
          return;
      }
    },
  });

  if (!sdk) {
    return (
      <Notice
        title="This version of RightPlace cannot show websites inside an Applet"
        detail="Update RightPlace, then open this browser again."
      />
    );
  }
  if (opening.state === "loading") return <div className="comp-browser-applet h-full w-full bg-background" />;
  if (opening.state === "no-address") {
    return <Notice title="This browser has no address" detail="Give it an address in its settings." />;
  }
  if (opening.state === "error") {
    return <Notice title="This browser's settings could not be read" detail={opening.message} />;
  }

  const mounted = tabsState ? mountedSet(tabsState, shown) : new Set<string>();
  const activeDisplay = displayAddress(activeTab?.url ?? null);

  return (
    // No background over the website's place: where Core cuts the website for a
    // dialog, its still picture lies under this frame and must show through.
    <div className="comp-browser-applet flex h-full w-full flex-col text-foreground">
      {!hostSidebar && (
        <div
          className="comp-browser-applet__toolbar flex shrink-0 items-center gap-1 border-b border-border/30 bg-background px-2"
          style={{ height: "var(--toolbar-height)" }}
        >
          <Button
            className="comp-browser-applet__back"
            variant="ghost"
            size="icon"
            aria-label="Back"
            title="Back"
            disabled={!activeInfo.canGoBack}
            onClick={() => activeHandle()?.back()}
          >
            <ArrowLeft />
          </Button>
          <Button
            className="comp-browser-applet__forward"
            variant="ghost"
            size="icon"
            aria-label="Forward"
            title="Forward"
            disabled={!activeInfo.canGoForward}
            onClick={() => activeHandle()?.forward()}
          >
            <ArrowRight />
          </Button>
          {activeInfo.loading ? (
            <Button
              className="comp-browser-applet__stop"
              variant="ghost"
              size="icon"
              aria-label="Stop"
              title="Stop"
              onClick={() => activeHandle()?.stop()}
            >
              <X />
            </Button>
          ) : (
            <Button
              className="comp-browser-applet__reload"
              variant="ghost"
              size="icon"
              aria-label="Reload"
              title="Reload"
              disabled={!activeTab?.url}
              onClick={() => activeHandle()?.reload()}
            >
              <RotateCw />
            </Button>
          )}
          <Button
            className="comp-browser-applet__address-button flex h-9 min-w-0 flex-1 items-center justify-start gap-2 rounded-lg border border-foreground/15 bg-input/10 px-3 text-left font-normal shadow-xs"
            variant="ghost"
            aria-label="Address"
            title={activeDisplay || undefined}
            onClick={() => openAddressBox("current")}
          >
            <Search size={14} className="shrink-0 opacity-70" />
            {activeTab?.url ? (
              <span className="comp-browser-applet__address-text min-w-0 flex-1 truncate">{activeDisplay}</span>
            ) : (
              <span className="comp-browser-applet__address-placeholder min-w-0 flex-1 truncate opacity-70">
                Search or type an address
              </span>
            )}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                className="comp-browser-applet__tabs-button"
                variant="ghost"
                size="sm"
                aria-label="Tabs"
                title="Tabs"
              >
                <List />
                <span className="comp-browser-applet__tabs-button-label">Tabs</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="comp-browser-applet__tabs-menu">
              {tabs.map((tab) => {
                const host = hostOf(tab.url ?? "");
                const label = tab.title || host || "New tab";
                return (
                  <DropdownMenuItem
                    key={tab.id}
                    className="comp-browser-applet__tabs-menu-item"
                    onSelect={() => selectTabId(tab.id)}
                  >
                    {label}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator className="comp-browser-applet__tabs-menu-separator" />
              <DropdownMenuItem
                className="comp-browser-applet__tabs-menu-item"
                onSelect={() => openAddressBox("new")}
                disabled={tabs.length >= MAX_TABS}
              >
                <Plus />
                New tab
              </DropdownMenuItem>
              <DropdownMenuItem
                className="comp-browser-applet__tabs-menu-item"
                onSelect={() => {
                  const current = tabsStateRef.current;
                  if (current) closeTabId(current.activeId);
                }}
              >
                <X />
                Close tab
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <div className="comp-browser-applet__page relative min-h-0 flex-1">
        {tabs
          .filter((tab) => mounted.has(tab.id))
          .map((tab) => (
            <TabView
              key={tab.id}
              tab={tab}
              visible={tabVisible && tab.id === activeId}
              sdk={sdk}
              onTabEvent={onTabEvent}
              register={register}
            />
          ))}
        {activeTab && activeTab.url === null && (
          <div className="comp-browser-applet__empty absolute inset-0 flex items-center justify-center bg-background p-6">
            <Button
              className="comp-browser-applet__empty-action"
              variant="outline"
              onClick={() => openAddressBox("current")}
            >
              <Search />
              <span className="comp-browser-applet__empty-line">Search or type an address</span>
            </Button>
          </div>
        )}
      </div>
      {addressBox && (
        <AddressBox
          mode={addressBox.mode}
          initialText={addressBox.initialText}
          tabs={tabs}
          history={history}
          onClose={() => setAddressBox(null)}
          onChoose={(choice) => handleAddressChoice(addressBox.mode, choice)}
        />
      )}
    </div>
  );
}

interface NoticeBodyProps {
  title: string;
  detail?: string;
  action?: string;
  onAction?: () => void;
}

function Notice(props: NoticeBodyProps) {
  return (
    <div className="comp-browser-applet comp-browser-applet--notice flex h-full w-full items-center justify-center bg-background p-6 text-foreground">
      <NoticeBody {...props} />
    </div>
  );
}
