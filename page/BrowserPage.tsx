import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useHistoryStep } from "./history-step";
import { AppWindow, Bot, Copy, ExternalLink, Hand, KeyRound, Plus, RotateCw, Users, X } from "lucide-react";
import { Button, useToast, type BrowserViewEventLike } from "@rightplace/ui";
import {
  useSidebarHost,
  type AppletCtx,
  type SidebarHostMenuItem,
  useSharedSetting,
} from "@rightplace/applet-sdk/v2";
import {
  decodeSaved,
  hostOf,
  isToolTab,
  isWebAddress,
  toAddress,
  type SavedAddress,
} from "./address.js";
import AddressBox, { type AddressBoxChoice, type AddressBoxMode } from "./AddressBox.js";
import AddressPanel from "./AddressPanel.js";
import { injectBrowserStyles } from "./browserStyles.js";
import { buildBrowserSidebarModel, type TabPerson } from "./browser-host-sidebar.js";

/** This Applet (index.tsx exports the same id; importing it here would be circular). */
const BROWSER_APPLET_ID = "@rightplace/browser";
import TabView, { NoticeBody, zoomOf, type TabHandle } from "./TabView.js";
import {
  LAST_ADDRESS_KEY,
  MAX_TABS,
  OLD_HISTORY_KEY,
  TABS_KEY,
  addTab,
  closeTab,
  decodeSharedTabs,
  decodeTabs,
  encodeTabs,
  mergeSavedTabs,
  mergeSharedTabs,
  mountedSet,
  moveTabs,
  openSeedUrl,
  openSeedUrls,
  sessionOf,
  openingTabs,
  sameTabs,
  selectSeedTab,
  selectTab,
  shareTabs,
  type BrowserTab,
  type BrowserTabsState,
  type FoundVisit,
  type SavedTabs,
} from "./tabs.js";
import { historyOf, agentSdk, HOLD_MS } from "./agentViews.js";
import { notesOf, tellMentions } from "./notes/api.js";
import { useToolNotice } from "./notes/useToolNotice.js";
import { useLibraryPage } from "./library/useLibraryPage.js";
import { movedAside } from "./notes/popupPlace.js";
import { useNotesPage, type NotesPageSide } from "./notes/useNotesPage.js";
import { canFind, PageFind, type FindSdk } from "./PageFind.js";
import { SizeBar } from "./SizeBar.js";
import { SizeFrame } from "./SizeFrame.js";
import { commandOf, pressed, type PressedKey } from "./keys.js";
import { FULL, layOut, mostZoom, nextZoom, NO_CHOICE, readChoice, type PageSize } from "./size.js";
import { usePeople, useSmallPictures } from "./people.js";
import { tabToTell, usePresence } from "./presence.js";
import { finishHandOff, keepTab, loadTabs, saveTabs, type CommonTabs, type HandOff } from "./tabStore.js";

injectBrowserStyles();

/** Core's applet_state composite key has no resourceId dimension; include the Resource
 *  (or tool tab) id in the key so two browsers do not share their tabs. */
function scopedStateKey(resourceId: string, key: string): string {
  return `${key}:${resourceId}`;
}

/** How long a tab opened only for its picture stays open, and how many at once. */
const PREVIEW_OPEN_MS = 20_000;
const MAX_PREVIEWING = 3;

/** How long after the last change the tabs are saved. */
const SAVE_DELAY_MS = 600;
const NO_SUBSCRIPTION = () => () => {};
const ALWAYS_VISIBLE = () => "visible" as const;
const EMPTY_FEATURES: readonly string[] = [];
const NO_TABS: CommonTabs = new Map();

type Opening =
  | { state: "loading" }
  | { state: "ready"; start: string }
  | { state: "no-address" }
  | { state: "error"; message: string };

interface ViewInfo {
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  /** The site's sign-in window is open: the person finishes there. */
  signingIn?: boolean;
  /** How often a page was there: a quick one is never seen loading. */
  loads?: number;
}

const EMPTY_VIEW_INFO: ViewInfo = { loading: false, canGoBack: false, canGoForward: false };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The name of the RightPlace tab while its pages keep nothing. */
const PRIVATE_TAB_TITLE = "Private browsing";

/** Whether RightPlace keeps nothing of this Applet's browser session. An older
 *  RightPlace does not say. */
async function isPrivate(ctx: AppletCtx): Promise<boolean> {
  try {
    return (await ctx.sdk.browserView?.session?.())?.private === true;
  } catch {
    return false;
  }
}

/** Remove the history this Applet kept itself before 0.4.0. */
async function forgetOldHistory(ctx: AppletCtx, resourceId: string): Promise<void> {
  const key = { resourceId, scopeKey: scopedStateKey(resourceId, OLD_HISTORY_KEY) };
  try {
    const saved = await ctx.sdk.appletState?.get(key);
    if (saved && saved !== "[]") await ctx.sdk.appletState?.set({ ...key, valueJson: "[]" });
  } catch {
    // Tried again the next time this browser opens.
  }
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
  /** The header's Back and Forward take this page; absent on an older RightPlace. */
  const history = ctx.sdk.history;
  const tabsStateRef = useRef<BrowserTabsState | null>(null);
  const handlesRef = useRef(new Map<string, TabHandle>());
  const startRef = useRef<string | null>(null);

  const [opening, setOpening] = useState<Opening>({ state: "loading" });
  const [tabsState, setTabsState] = useState<BrowserTabsState | null>(null);
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  const shownRef = useRef(shown);
  shownRef.current = shown;
  /** Tabs opened unseen for a while, so the host can take a picture for the sidebar's
   *  card of a tab never opened. They are not counted as opened. */
  const [previewing, setPreviewing] = useState<ReadonlySet<string>>(() => new Set());
  const [viewInfo, setViewInfo] = useState<Record<string, ViewInfo>>({});
  // A login the person just submitted that RightPlace offers to save (one at a time).
  const [loginOffer, setLoginOffer] = useState<{ tabId: string; offerId: string; site: string; kind: "new" | "changed" } | null>(null);
  const [addressBox, setAddressBox] = useState<{ mode: AddressBoxMode; initialText: string } | null>(null);
  /** Tabs an agent works in, with what it says it is doing: kept open until it is done. */
  const [agentTabs, setAgentTabs] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  /** Tabs an agent handed to the person. */
  const [handOffs, setHandOffs] = useState<HandOff[]>([]);
  /** The tabs everybody who uses this Browser has. */
  const [common, setCommon] = useState<CommonTabs>(NO_TABS);
  const commonRef = useRef(common);
  commonRef.current = common;
  /** Somebody who may only look: the common list stays as it is, and tabs of their own are theirs alone. */
  const onlyLooks = (ctx as { resource?: { access?: string } }).resource?.access === "read";
  const { people, me } = usePeople(ctx);
  const together = people.length > 1;
  const toast = useToast();
  const seedRef = useRef<Promise<unknown> | null>(null);
  /** The saved list this page last took or wrote: its revision, and the tabs in it. */
  const storedRef = useRef<{ rev: number; ids: ReadonlySet<string> }>({ rev: 0, ids: new Set() });
  /** This page showed sites in private mode: nothing of it is saved. */
  const privateRef = useRef(false);

  const activity = ctx.viewActivity;
  const tabVisible =
    useSyncExternalStore(activity?.subscribe ?? NO_SUBSCRIPTION, activity?.getSnapshot ?? ALWAYS_VISIBLE) === "visible";

  // Where this browser opens: its start address, and the tabs it kept.
  useEffect(() => {
    let live = true;
    (async () => {
      if (!resourceId) {
        setOpening({ state: "no-address" });
        return;
      }
      try {
        // A tool tab, or a Resource with no start address, starts with an empty address field.
        let start = "";
        let savedTabs: SavedTabs | null = null;
        let savedLast: SavedAddress | null = null;
        if (isToolTab(resourceId)) {
          // A tool tab has no Resource, so no agent reaches it: its page alone keeps its tabs.
          try {
            savedTabs = decodeTabs(await ctx.sdk.appletState?.get({ resourceId, scopeKey: scopedStateKey(resourceId, TABS_KEY) }));
          } catch {
            // Without saved tabs the browser opens at its start address.
          }
        } else {
          const stored = await loadTabs(ctx, resourceId);
          start = stored.start;
          savedTabs = stored.saved;
          setHandOffs(stored.handOffs);
          setCommon(stored.common);
          storedRef.current = { rev: stored.rev, ids: new Set(stored.saved?.tabs.map((tab) => tab.id)) };
        }
        if (!live) return;
        // The old single-address key is read only when there are no saved tabs.
        if (savedTabs === null) {
          try {
            savedLast = decodeSaved(await ctx.sdk.appletState?.get({ resourceId, scopeKey: LAST_ADDRESS_KEY }));
          } catch {
            // Without the saved address the browser opens at its start address.
          }
        }
        void forgetOldHistory(ctx, resourceId);
        privateRef.current ||= await isPrivate(ctx);
        if (!live) return;
        let initialState = openingTabs(start, savedTabs, savedLast);
        // A page that opened this browser with a URL seed (for example a Docs link) shows it.
        if (seedRef.current === null) {
          seedRef.current = Promise.resolve(ctx.sdk.workspaces?.takeSeed?.() ?? null).catch(() => null);
        }
        const seed = await seedRef.current;
        if (!live) return;
        const seedUrl = seed && typeof seed === "object" && typeof (seed as { url?: unknown }).url === "string"
          ? (seed as { url: string }).url
          : null;
        // A tab of this browser dragged into another pane opens this browser there with
        // that tab shown; a tab this browser no longer has opens from its address.
        const seedTabId = seed && typeof seed === "object" ? (seed as { tabId?: unknown }).tabId : undefined;
        const selected = selectSeedTab(initialState, seedTabId);
        if (selected !== initialState) {
          initialState = selected;
        } else if (seedUrl && isWebAddress(seedUrl)) {
          initialState = openSeedUrl(initialState, seedUrl);
        } else if (Array.isArray((seed as { urls?: unknown } | null)?.urls)) {
          initialState = openSeedUrls(initialState, (seed as { urls: unknown[] }).urls, (seed as { active?: unknown }).active);
        }
        tabsStateRef.current = initialState;
        startRef.current = start;
        setTabsState(initialState);
        setShown(new Set([initialState.activeId]));
        setOpening({ state: "ready", start });
      } catch (error) {
        if (live) setOpening({ state: "error", message: messageOf(error) });
      }
    })();
    return () => {
      live = false;
    };
  }, [ctx, resourceId]);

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

  const handOffsRef = useRef(handOffs);
  handOffsRef.current = handOffs;
  /** Takes the list somebody else saved: an agent, or another view of this browser. */
  const takeSaved = useCallback(
    (rev: number, saved: SavedTabs, asked: HandOff[], everybodys: CommonTabs): BrowserTabsState | null => {
      const { ids } = storedRef.current;
      storedRef.current = { rev, ids: new Set(saved.tabs.map((tab) => tab.id)) };
      const before = new Set(handOffsRef.current.map((handOff) => handOff.tabId));
      const asking = asked.find((handOff) => !before.has(handOff.tabId));
      setHandOffs(asked);
      setCommon(everybodys);
      return commitTabs((state) => {
        const merged = mergeSavedTabs(state, ids, saved.tabs, mountedSet(state, shownRef.current));
        // The person is asked to do something in that tab: show it.
        return asking ? selectTab(merged, asking.tabId) : merged;
      });
    },
    [commitTabs],
  );

  // An agent, or somebody else who uses this Browser, may open or close tabs while this page shows them.
  const reloadRef = useRef<Promise<void>>(Promise.resolve());
  const reloadSaved = useCallback((): Promise<void> => {
    reloadRef.current = reloadRef.current
      .then(async () => {
        // What a private page shows is not the saved list, and never becomes it.
        if (privateRef.current) return;
        const stored = await loadTabs(ctx, resourceId);
        if (!stored.saved || stored.rev <= storedRef.current.rev) return;
        takeSaved(stored.rev, stored.saved, stored.handOffs, stored.common);
      })
      .catch(() => {});
    return reloadRef.current;
  }, [ctx, resourceId, takeSaved]);
  useEffect(() => {
    if (opening.state !== "ready" || !resourceId || isToolTab(resourceId)) return;
    let live = true;
    const offs: (() => void)[] = [];
    const reload = () => {
      if (live) void reloadSaved();
    };
    const keep = (release: (() => void) | undefined) => {
      if (!release) return;
      if (live) offs.push(release);
      else release();
    };
    void ctx.sdk.dataChanges?.subscribe(reload).then(keep);
    const synced = (ctx.sdk as { resourceSync?: { onChanged?: (cb: () => void) => Promise<(() => void) | undefined> } }).resourceSync;
    let telling: number | undefined;
    const arrived = () => {
      reload();
      if (!live) return;
      notesRef.current?.arrived();
      // Whoever a note names hears of it now, not at the next scheduled look.
      window.clearTimeout(telling);
      telling = window.setTimeout(() => void tellMentions(ctx, resourceId).catch(() => {}), 1000);
    };
    void synced?.onChanged?.(arrived).then(keep, () => {});
    return () => {
      live = false;
      window.clearTimeout(telling);
      for (const off of offs) off();
    };
  }, [ctx, opening.state, reloadSaved, resourceId]);

  // An agent asks for a tab: it is opened and kept while the agent works in it.
  const holdTimers = useRef(new Map<string, number>());
  const releaseTab = useCallback((id: string) => {
    window.clearTimeout(holdTimers.current.get(id));
    holdTimers.current.delete(id);
    setAgentTabs((current) => {
      if (!current.has(id)) return current;
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }, []);
  useEffect(() => {
    if (opening.state !== "ready") return;
    const off = agentSdk(sdk).onWanted?.(async ({ key, show, label }) => {
      const open = () => tabsStateRef.current?.tabs.some((tab) => tab.id === key && tab.url !== null) === true;
      // Its address may have been saved a moment ago.
      if (!open()) await reloadSaved();
      if (!open()) return;
      window.clearTimeout(holdTimers.current.get(key));
      holdTimers.current.set(key, window.setTimeout(() => releaseTab(key), HOLD_MS));
      setAgentTabs((current) => (current.has(key) && current.get(key) === label ? current : new Map(current).set(key, label)));
      if (show) commitTabs((state) => selectTab(state, key));
    });
    return off;
  }, [commitTabs, opening.state, releaseTab, reloadSaved, sdk]);
  useEffect(() => {
    const timers = holdTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  // Save the whole saved-tabs value a little after it settles, and when the page goes.
  const pendingTabs = useRef<{ timer: number; value: SavedTabs } | null>(null);
  const savingRef = useRef<Promise<void>>(Promise.resolve());
  const writeTabs = useCallback(
    (value: SavedTabs) => {
      const pending = pendingTabs.current;
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingTabs.current = null;
      }
      // One save at a time: each names the revision the one before it left.
      savingRef.current = savingRef.current.then(async () => {
        // A page that showed sites in private mode saves nothing, also after the mode is
        // turned off: some of its tabs were opened in it.
        privateRef.current ||= await isPrivate(ctx);
        if (privateRef.current) return;
        if (isToolTab(resourceId)) {
          await ctx.sdk.appletState?.set({
            resourceId, scopeKey: scopedStateKey(resourceId, TABS_KEY), valueJson: encodeTabs(value),
          });
          return;
        }
        let next = value;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const answer = await saveTabs(ctx, resourceId, storedRef.current.rev, next);
          if (!answer.conflict) {
            storedRef.current = { rev: answer.rev, ids: new Set(next.tabs.map((tab) => tab.id)) };
            setCommon(answer.common);
            return;
          }
          const merged = takeSaved(answer.rev, answer.saved, answer.handOffs, answer.common);
          if (!merged || sameTabs(merged.tabs, answer.saved.tabs)) return;
          next = { start: next.start, tabs: merged.tabs, activeId: merged.activeId };
        }
      }).catch(() => {});
    },
    [ctx, resourceId, takeSaved],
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
  const keepForEveryone = useCallback(
    async (tabId: string) => {
      // The page this person is at has to be saved first.
      flushTabs();
      await savingRef.current;
      try {
        const kept = await keepTab(ctx, resourceId, tabId);
        storedRef.current = { ...storedRef.current, rev: kept.rev };
        setCommon(kept.common);
      } catch (error) {
        toast({ title: "Could not keep this page for everyone", message: messageOf(error), severity: "error" });
      }
    },
    [ctx, flushTabs, resourceId, toast],
  );

  const findVisits = useCallback(
    async (text: string): Promise<FoundVisit[]> => {
      try {
        return (await sdk?.suggest?.({ text, limit: text ? 13 : 20 })) ?? [];
      } catch {
        // An older RightPlace keeps no history for Applets: open tabs are still suggested.
        return [];
      }
    },
    [sdk],
  );

  const activeHandle = useCallback((): TabHandle | null => {
    const current = tabsStateRef.current;
    return current ? handlesRef.current.get(current.activeId) ?? null : null;
  }, []);

  // Another pane may show this same browser: its views share one tab list (which tab
  // each shows stays its own). They talk through the host's same-Applet relay.
  const views = ctx.views;
  const relayTopic = resourceId ? `tabs:${resourceId}` : "";
  const [instanceId] = useState(() => crypto.randomUUID());
  /** The list this view last sent or took; only a change from it is sent. */
  const lastSharedRef = useRef<string | null>(null);
  const sendTabs = useCallback(
    (tabs: BrowserTab[]) => {
      const shared = shareTabs(tabs);
      lastSharedRef.current = JSON.stringify(shared);
      if (views && relayTopic) views.post(relayTopic, { from: instanceId, kind: "tabs", tabs: shared });
    },
    [instanceId, relayTopic, views],
  );
  useEffect(() => {
    if (!views || !relayTopic || opening.state !== "ready") return;
    const off = views.on(relayTopic, (data) => {
      if (!data || typeof data !== "object") return;
      const message = data as { from?: unknown; kind?: unknown; tabs?: unknown };
      if (message.from === instanceId) return;
      const current = tabsStateRef.current;
      if (!current) return;
      // A view that just opened asks for the list: its saved copy may be behind.
      if (message.kind === "ask") {
        sendTabs(current.tabs);
        return;
      }
      if (message.kind !== "tabs") return;
      const incoming = decodeSharedTabs(message.tabs);
      if (!incoming) return;
      const next = commitTabs((state) => mergeSharedTabs(state, incoming, mountedSet(state, shownRef.current)));
      if (next) lastSharedRef.current = JSON.stringify(shareTabs(next.tabs));
    });
    // What this view opened with is not news to the others; only later changes are.
    if (tabsStateRef.current) lastSharedRef.current = JSON.stringify(shareTabs(tabsStateRef.current.tabs));
    views.post(relayTopic, { from: instanceId, kind: "ask" });
    return off;
  }, [commitTabs, instanceId, opening.state, relayTopic, sendTabs, views]);
  useEffect(() => {
    if (opening.state !== "ready" || !tabsState || lastSharedRef.current === null) return;
    if (JSON.stringify(shareTabs(tabsState.tabs)) !== lastSharedRef.current) sendTabs(tabsState.tabs);
  }, [opening.state, sendTabs, tabsState]);

  const previewTimers = useRef(new Map<string, number>());
  const previewTab = useCallback((id: string) => {
    const current = tabsStateRef.current;
    const tab = current?.tabs.find((candidate) => candidate.id === id);
    if (!current || !tab || tab.url === null) return;
    if (mountedSet(current, shownRef.current).has(id) || previewTimers.current.has(id)) return;
    if (previewTimers.current.size >= MAX_PREVIEWING) return;
    setPreviewing((prev) => new Set(prev).add(id));
    previewTimers.current.set(
      id,
      window.setTimeout(() => {
        previewTimers.current.delete(id);
        setPreviewing((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, PREVIEW_OPEN_MS),
    );
  }, []);
  useEffect(() => {
    const timers = previewTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  // An empty tab is the address panel itself: asking for an address puts the keyboard there.
  const [newTabFocus, setNewTabFocus] = useState(0);
  const openAddressBox = useCallback((mode: AddressBoxMode) => {
    const current = tabsStateRef.current;
    if (!current) return;
    if (current.tabs.some((tab) => tab.id === current.activeId && tab.url === null)) {
      setNewTabFocus((key) => key + 1);
      return;
    }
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

  /** Addresses of tabs that were closed here, the last one at the end: Cmd/Ctrl+Shift+T opens them again. */
  const closedTabs = useRef<string[]>([]);
  const noteClosed = (tabs: BrowserTab[] | undefined) => {
    closedTabs.current = [...closedTabs.current, ...(tabs ?? []).flatMap((tab) => (tab.url === null ? [] : [tab.url]))].slice(-20);
  };
  const closeTabId = useCallback(
    (id: string) => {
      if (onlyLooks && commonRef.current.has(id)) return;
      noteClosed(tabsStateRef.current?.tabs.filter((tab) => tab.id === id));
      commitTabs((state) => closeTab(state, id));
    },
    [commitTabs, onlyLooks],
  );

  const closeOtherTabs = useCallback(
    (id: string) => {
      const current = tabsStateRef.current;
      if (!current) return;
      const tab = current.tabs.find((candidate) => candidate.id === id);
      if (!tab || current.tabs.length === 1) return;
      noteClosed(current.tabs.filter((other) => other.id !== id));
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
      // The first address opens the view; later ones go through it.
      if (hadUrl) handlesRef.current.get(tab.id)?.navigate(target);
    },
    [commitTabs],
  );

  // Find in the website: over one tab at a time.
  const [find, setFind] = useState<{ tabId: string; focusKey: number; step: { by: 1 | -1; turn: number } } | null>(null);
  const [findText, setFindText] = useState("");
  const findRef = useRef(find);
  findRef.current = find;
  const closeFind = useCallback(() => {
    const open = findRef.current;
    setFind(null);
    if (open) handlesRef.current.get(open.tabId)?.focus();
  }, []);
  const zoomBy = useRef<(step: 1 | -1 | 0) => void>(() => {});
  const loadingRef = useRef(false);
  const handleKey = useCallback(
    (key: PressedKey): boolean => {
      const current = tabsStateRef.current;
      const command = commandOf(key);
      if (!current || !command) return false;
      const handle = handlesRef.current.get(current.activeId);
      switch (command.do) {
        case "address": openAddressBox("current"); break;
        case "reload": handle?.reload(); break;
        case "reload-fresh": handle?.reload(true); break;
        case "find": {
          if (!canFind(sdk) || !viewIdsRef.current[current.activeId]) return false;
          // The keyboard may be in the site: bring it back to this page first.
          handle?.blur();
          setFind((open) => ({ tabId: current.activeId, focusKey: (open?.focusKey ?? 0) + 1, step: open?.step ?? { by: 1, turn: 0 } }));
          break;
        }
        case "find-step":
          if (findRef.current?.tabId !== current.activeId) return false;
          setFind((open) => open && { ...open, step: { by: command.by, turn: open.step.turn + 1 } });
          break;
        // Only of a website: a page that loads nothing keeps what it fetches.
        case "stop-loading":
          if (findRef.current?.tabId === current.activeId) { closeFind(); break; }
          if (!loadingRef.current) return false;
          handle?.stop();
          break;
        case "print": {
          const viewId = viewIdsRef.current[current.activeId];
          const print = (sdk as { print?(args: { viewId: string }): Promise<void> } | undefined)?.print;
          if (!viewId || !print) return false;
          void print({ viewId }).catch(() => {});
          break;
        }
        // RightPlace's own Back and Forward, which go through this website first.
        case "back": if (history) return false; handle?.back(); break;
        case "forward": if (history) return false; handle?.forward(); break;
        case "stop": handle?.stop(); break;
        case "history": void historyOf(sdk)?.({ view: "history" }).catch(() => {}); break;
        case "zoom": zoomBy.current(command.by); break;
        case "zoom-fit": zoomBy.current(0); break;
        case "tab": {
          const tab = command.at === 9 ? current.tabs[current.tabs.length - 1] : current.tabs[command.at - 1];
          if (tab) selectTabId(tab.id);
          break;
        }
        case "step": {
          const at = current.tabs.findIndex((tab) => tab.id === current.activeId);
          selectTabId(current.tabs[(at + command.by + current.tabs.length) % current.tabs.length].id);
          break;
        }
        case "reopen": {
          // None closed here: the app may open one of its own again.
          const url = closedTabs.current.pop();
          if (url === undefined) return false;
          if (current.tabs.length < MAX_TABS) commitTabs((state) => addTab(state, url));
          break;
        }
      }
      return true;
    },
    [closeFind, commitTabs, history, openAddressBox, sdk, selectTabId],
  );

  const notesRef = useRef<NotesPageSide | null>(null);
  const onTabEvent = useCallback(
    (tabId: string, event: BrowserViewEventLike) => {
      const current = tabsStateRef.current;
      notesRef.current?.heard(viewIdsRef.current[tabId], event);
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
          break;
        }
        case "loading":
          setViewInfo((prev) => ({
            ...prev,
            [tabId]: {
              ...prev[tabId],
              loading: event.loading,
              loads: (prev[tabId]?.loads ?? 0) + (event.loading ? 0 : 1),
              canGoBack: event.canGoBack,
              canGoForward: event.canGoForward,
            },
          }));
          break;
        case "failed":
          setViewInfo((prev) =>
            prev[tabId] ? { ...prev, [tabId]: { ...prev[tabId], loading: false } } : prev,
          );
          break;
        case "closed":
          setViewInfo((prev) =>
            prev[tabId] ? { ...prev, [tabId]: { ...prev[tabId], loading: false, signingIn: false } } : prev,
          );
          break;
        // The person submitted a sign-in form: offer to save it (RightPlace's own sheet
        // shows the user name and decides; this page knows only the site).
        case "login-offer":
          setLoginOffer({ tabId, offerId: event.offerId, site: event.site, kind: event.kind });
          break;
        case "login-offer-ended":
          setLoginOffer((offer) => (offer?.offerId === event.offerId ? null : offer));
          break;
        // RightPlace shows the sign-in window; the tab row says where to finish.
        case "popup":
          setViewInfo((prev) => ({
            ...prev,
            [tabId]: { ...(prev[tabId] ?? EMPTY_VIEW_INFO), signingIn: event.state === "opened" },
          }));
          break;
        case "new-window": {
          if (!current) return;
          if (current.tabs.length >= MAX_TABS) {
            navigateActive(event.url);
          } else {
            commitTabs((state) => addTab(state, event.url));
          }
          break;
        }
        case "shortcut":
          handleKey({ key: event.key.length === 1 ? event.key.toLowerCase() : event.key, shift: event.shift === true, alt: event.alt === true });
          break;
        case "focus":
          setAddressBox(null);
          break;
        default:
          break;
      }
    },
    [commitTabs, handleKey, navigateActive],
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
          const newId = next.activeId;
          window.setTimeout(() => handlesRef.current.get(newId)?.focus(), 0);
        }
        return;
      }
      navigateActive(choice.url);
      // The user is going to the site: so does the keyboard.
      window.setTimeout(() => activeHandle()?.focus(), 0);
    },
    [activeHandle, commitTabs, navigateActive, selectTabId],
  );

  // Each tab's view id, so the sidebar's hover card can name the view whose picture the
  // host shows. The page itself never sees the picture.
  const [viewIds, setViewIds] = useState<Readonly<Record<string, string>>>({});
  const onViewId = useCallback((tabId: string, viewId: string | null) => {
    setViewIds((current) => {
      if (viewId === null) {
        if (!(tabId in current)) return current;
        const next = { ...current };
        delete next[tabId];
        return next;
      }
      return current[tabId] === viewId ? current : { ...current, [tabId]: viewId };
    });
  }, []);

  const register = useCallback((tabId: string, handle: TabHandle | null) => {
    if (handle) handlesRef.current.set(tabId, handle);
    else handlesRef.current.delete(tabId);
  }, []);

  // The same keys while the keyboard is in this page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = pressed(event);
      if (key && handleKey(key)) event.preventDefault();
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

  // On macOS the app's Edit > Find takes Cmd+F before this page or the website hears of it, and tells it here.
  useEffect(() => ctx.sdk.commands?.on?.("find", () => { handleKey({ key: "f", shift: false, alt: false }); }), [ctx, handleKey]);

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
  const pageTitle = activeTab ? activeTab.title || hostOf(activeTab.url ?? "") : "";
  // An empty tab keeps the browser's own name, but not the name of the page before it.
  const namedAfterPage = useRef(false);
  const activeTitle = pageTitle || (activeTab?.url === null && namedAfterPage.current ? "New tab" : "");
  useEffect(() => {
    if (!activeTitle) return;
    namedAfterPage.current = true;
    let live = true;
    void (async () => {
      // RightPlace saves a tab's name with the Workspace, so a private page must not name it.
      privateRef.current ||= await isPrivate(ctx);
      if (live) await ctx.sdk.workspaces?.updateTab?.({ title: privateRef.current ? PRIVATE_TAB_TITLE : activeTitle });
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [activeTitle, ctx]);

  const answerLoginOffer = useCallback((choice: "save" | "never") => {
    const offer = loginOffer;
    const viewId = offer ? viewIdsRef.current[offer.tabId] : undefined;
    setLoginOffer(null);
    if (!offer || !viewId) return;
    void sdk?.logins
      ?.review({ viewId, offerId: offer.offerId, choice })
      .then((answer) => {
        // A saved login now shows the key on this site.
        if ((answer === "saved" || answer === "updated") && viewId === activeViewIdRef.current) setLoginHere(true);
      })
      .catch(() => {});
  }, [loginOffer, sdk]);

  // A saved login for the site in the active tab (the Core browser session's own logins;
  // RightPlace answers only yes or no, never which login).
  const [loginHere, setLoginHere] = useState(false);
  const activeViewId = tabsState ? viewIds[tabsState.activeId] : undefined;
  const activeAddress = activeTab?.url ?? null;
  const activeLoading = activeInfo.loading;
  loadingRef.current = activeLoading;
  useEffect(() => {
    const logins = sdk?.logins;
    if (!logins || !activeViewId || activeLoading || activeAddress === null) {
      setLoginHere(false);
      return;
    }
    let current = true;
    logins.has({ viewId: activeViewId }).then(
      (has) => {
        if (current) setLoginHere(has);
      },
      () => {
        if (current) setLoginHere(false);
      },
    );
    return () => {
      current = false;
    };
  }, [sdk, activeViewId, activeAddress, activeLoading]);
  // The app's Back and Forward: the shown website's own pages first, then the tabs that were shown before.
  useEffect(() => {
    if (!history || !activeViewId) return;
    history.follow({ viewId: activeViewId });
    return () => history.follow(null);
  }, [history, activeViewId]);
  useHistoryStep(ctx, "tab", tabsState?.activeId, (id) => {
    if (!tabsStateRef.current?.tabs.some((tab) => tab.id === id)) return "gone";
    selectTabId(id);
  });
  const viewIdsRef = useRef(viewIds);
  viewIdsRef.current = viewIds;
  const activeViewIdRef = useRef(activeViewId);
  activeViewIdRef.current = activeViewId;

  // Notes on the shown page, for the widget in the right panel. Not in a tool tab, which belongs to no Resource, and
  // not in private mode.
  const showPage = useCallback((url: string) => { commitTabs((state) => openSeedUrl(state, url)); }, [commitTabs]);

  // How wide and how large websites are shown: this person's choice for this Browser, or for a while that of a note.
  const [choice, setChoice] = useSharedSetting(ctx, { appletId: BROWSER_APPLET_ID, name: "page-size", fallback: NO_CHOICE, parse: readChoice });
  const [lent, setLent] = useState<{ size: PageSize; note: number } | null>(null);
  /** While an edge of the website is dragged. */
  const [dragging, setDragging] = useState<PageSize | null>(null);
  const size = dragging ?? lent?.size ?? (choice.open ? choice : FULL);
  const canZoom = zoomOf(sdk) !== undefined;
  const [pageElement, setPageElement] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    if (!pageElement) return;
    const measure = () => {
      const { left, top, width, height } = pageElement.getBoundingClientRect();
      setRoom((last) => (last && last.x === left && last.y === top && last.width === width && last.height === height ? last : { x: left, y: top, width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pageElement);
    // The bars above the website move it without changing its width.
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [pageElement]);
  /** What a note beside the website needs: the website moves aside for it. */
  const [aside, setAside] = useState(0);
  const centred = useMemo(
    () => (room && (size.width !== null || (size.zoom !== null && size.zoom !== 100)) ? layOut(size, room, canZoom) : null),
    [room?.width, room?.height, size.width, size.height, size.zoom, canZoom],
  );
  const laid = useMemo(() => (centred && room && size.width !== null ? { ...centred, x: movedAside(centred.x, centred.width, room.width, aside) } : centred), [centred, room?.width, size.width, aside]);
  const sizeBar = activeAddress !== null && (choice.open || lent !== null);
  const most = room ? mostZoom(size, room) : 500;
  /** The bar was opened by a zoom key, to show how large the website is now: at its own size again it goes. */
  const openedByKey = useRef(false);
  zoomBy.current = (step) => {
    if (!canZoom || activeAddress === null || !room) return;
    const zoom = step === 0 ? null : nextZoom(Math.round((laid?.zoom ?? 1) * 100), step, most);
    if (step !== 0 && zoom === null) return;
    if (!choice.open && !lent) openedByKey.current = true;
    const next = { width: size.width, height: size.height, zoom: size.width === null && zoom === 100 ? null : zoom };
    if (openedByKey.current && next.width === null && next.zoom === null) { openedByKey.current = false; void setChoice({ ...choice, open: false, zoom: null }); } else void choose(next);
  };
  const choose = (next: PageSize) => { setLent(null); return setChoice({ open: true, width: next.width, height: next.height, zoom: next.zoom }); };
  const { side: notesSide, popup: notePopup } = useNotesPage(ctx, sdk, {
    enabled: opening.state === "ready" && tabVisible && !!resourceId && !isToolTab(resourceId) && !privateRef.current && activeAddress !== null,
    resourceId, viewId: activeViewId, url: activeAddress, title: activeTab?.title ?? "", loading: activeLoading, loads: activeInfo.loads ?? 0, go: showPage,
    size, height: size.width !== null && laid ? laid.site.height : null, room, zoom: laid?.zoom ?? 1,
    view: room && laid ? { x: room.x + laid.x, y: room.y + laid.y, width: laid.width, height: laid.height } : room,
    showAs: (as, note) => setLent({ size: as, note }),
    makeRoom: setAside,
    takeKeyboard: () => activeHandle()?.blur(),
  });
  notesRef.current = notesSide;
  // What is pressed in the Browser widget opens here: in this tab, or in one of its own.
  const { starred, star } = useLibraryPage(ctx, {
    enabled: opening.state === "ready" && tabVisible, url: activeAddress, title: activeTab?.title ?? "",
    open: (url, newTab) => {
      if (newTab && (tabsStateRef.current?.tabs.length ?? MAX_TABS) < MAX_TABS) commitTabs((state) => addTab(state, url));
      else navigateActive(url);
    },
  });
  // A tool tab tells RightPlace what it has open, so that it can become a Browser of its own ("Save as resource").
  const isTool = isToolTab(resourceId);
  const [savable, setSavable] = useState(false);
  const session = isTool && opening.state === "ready" && tabsState && !privateRef.current ? JSON.stringify(sessionOf(tabsState)) : "null";
  useEffect(() => {
    if (!isTool || opening.state !== "ready") return;
    let live = true;
    // An older RightPlace refuses it.
    void ctx.sdk.workspaces?.keepSession?.(JSON.parse(session)).then(() => { if (live) setSavable(true); }, () => {});
    return () => { live = false; };
  }, [ctx, isTool, opening.state, session]);
  useToolNotice(ctx, isTool && tabVisible, savable);
  // A notification about a note leads here with `?item=note:<id>`.
  const linkedNote = /[?&]item=note:([\w-]{1,80})/.exec((ctx as { tabPath?: string }).tabPath ?? "")?.[1];
  useEffect(() => {
    if (!linkedNote || opening.state !== "ready" || isToolTab(resourceId)) return;
    let live = true;
    void notesOf(ctx, resourceId).listNotes({}).then(({ notes }) => {
      // The note itself, or the one a reply is in.
      const note = notes.find((one) => one.id === linkedNote || one.replies.some((reply) => reply.id === linkedNote));
      if (!live || !note || !isWebAddress(note.page)) return;
      notesRef.current?.open(note.id, note.page);
    }).catch(() => {});
    return () => { live = false; };
  }, [ctx, linkedNote, opening.state, resourceId]);

  // The others who are at a tab's website now.
  const present = usePresence(
    ctx,
    together && opening.state === "ready" && tabVisible && !isToolTab(resourceId) && !privateRef.current,
    tabToTell(activeTab ?? null, common),
    me?.accountId ?? null,
    people,
  );
  const here = useMemo(() => new Set([...present.values()].flat()), [present]);
  const pictures = useSmallPictures(people.flatMap((one) => (here.has(one.accountId) && one.picture ? [one.picture] : [])));
  const tabPeople = new Map([...present].map(([tab, ids]) => [
    tab,
    ids.flatMap((id) => {
      const one = people.find((candidate) => candidate.accountId === id);
      return one ? [{ id, name: one.name, picture: (one.picture && pictures.get(one.picture)) || null }] : [];
    }),
  ]));
  // The model is built anew only when something in it changed.
  const peopleKey = JSON.stringify([...tabPeople]);

  // The host sidebar model is built from the page's own state and memoised on its input.
  const features = ctx.sdk.workspaces?.capabilities?.sidebarFeatures;
  const sidebarModel = useMemo(() => {
    if (opening.state !== "ready" || !tabsState) return null;
    const loadingIds = new Set<string>();
    const signingInIds = new Set<string>();
    for (const [tabId, info] of Object.entries(viewInfo)) {
      if (info.loading) loadingIds.add(tabId);
      if (info.signingIn) signingInIds.add(tabId);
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
      appHistory: history !== undefined,
      loadingIds,
      signingInIds,
      viewIds,
      openedIds: mountedSet(tabsState, shown),
      loginHere,
      ...(starred === undefined ? {} : { starred }),
      ...(activeTab?.url ? { sizeOpen: choice.open } : {}),
      people: new Map(JSON.parse(peopleKey) as [string, TabPerson[]][]),
      fixedIds: onlyLooks ? new Set(common.keys()) : undefined,
    });
  }, [activeInfo, activeTab, choice.open, common, features, history, loginHere, onlyLooks, opening.state, peopleKey, shown, starred, tabsState, viewInfo, viewIds]);

  useSidebarHost({
    ctx,
    model: sidebarModel,
    onAction: (action, host) => {
      // The host has no picture of a tab for its card: open the tab unseen for a while.
      const asked = action as { type: string; blockId?: unknown; id?: unknown };
      if (asked.type === "hoverCardPicture") {
        if (asked.blockId === "tabs" && typeof asked.id === "string") previewTab(asked.id);
        return;
      }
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
          else if (action.id === "star") void star().catch(() => {});
          else if (action.id === "size") { setLent(null); void setChoice({ ...choice, open: !choice.open }); }
          else if (action.id === "fillLogin") {
            const viewId = viewIdsRef.current[current.activeId];
            if (viewId) void sdk?.logins?.fill({ viewId }).catch(() => {});
          }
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
        case "listAdd":
          if (action.blockId === "tabs") openAddressBox("new");
          return;
        case "openedInPane":
          // The page was opened again in that pane; this tab stays where it is.
          return;
        case "reorder":
          if (action.blockId === "tabs" && !onlyLooks) {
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
          const openTool = ctx.sdk.workspaces?.openAppletTool;
          const items: SidebarHostMenuItem[] = [
            ...(tab.url !== null && isWebAddress(tab.url) && openTool
              ? [
                  {
                    label: "Open in new tab",
                    icon: AppWindow,
                    onAction: () => {
                      void openTool({ appletId: BROWSER_APPLET_ID, seed: { url: tab.url } }).catch(() => {});
                    },
                  },
                ]
              : []),
            ...(tab.url !== null && isWebAddress(tab.url)
              ? [
                  {
                    label: "Open in default browser",
                    icon: ExternalLink,
                    onAction: () => {
                      void ctx.sdk.openExternal?.(tab.url!).catch(() => {});
                    },
                  },
                  { separator: true },
                ]
              : []),
            {
              label: "Reload",
              icon: RotateCw,
              onAction: () => handlesRef.current.get(tab.id)?.reload(),
            },
            {
              label: "Duplicate tab",
              icon: Copy,
              onAction: () => {
                commitTabs((state) => addTab(state, tab.url));
              },
            },
            ...(together && !onlyLooks && tab.url !== null && commonRef.current.has(tab.id)
              ? [
                  {
                    label: "Keep this page for everyone",
                    icon: Users,
                    onAction: () => {
                      void keepForEveryone(tab.id);
                    },
                  },
                ]
              : []),
            // What everybody has, somebody who may only look cannot close.
            ...(onlyLooks && commonRef.current.has(tab.id)
              ? []
              : [
                  { separator: true as const },
                  {
                    label: together && commonRef.current.has(tab.id) ? "Close tab for everyone" : "Close tab",
                    icon: X,
                    danger: true,
                    onAction: () => closeTabId(tab.id),
                  },
                ]),
            ...(onlyLooks
              ? []
              : [
                  {
                    label: together ? "Close other tabs for everyone" : "Close other tabs",
                    icon: X,
                    disabled: current.tabs.length <= 1,
                    onAction: () => closeOtherTabs(tab.id),
                  },
                ]),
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
  for (const id of [...previewing, ...agentTabs.keys()]) {
    if (tabsState?.tabs.some((tab) => tab.id === id && tab.url !== null)) mounted.add(id);
  }

  const handOff = handOffs.find((candidate) => candidate.tabId === activeId);
  const agentLabel = agentTabs.get(activeId);

  return (
    // No background over the website's place: where Core cuts the website for a
    // dialog, its still picture lies under this frame and must show through.
    <div className="comp-browser-applet flex h-full w-full flex-col text-foreground">
      {loginOffer && loginOffer.tabId === activeId && (
        <div
          className="comp-browser-applet__login-offer flex shrink-0 items-center gap-2 border-b border-border bg-background px-3"
          style={{ height: "var(--toolbar-height)" }}
        >
          <KeyRound className="comp-browser-applet__login-offer-icon size-4 shrink-0" />
          <span className="comp-browser-applet__login-offer-text min-w-0 flex-1 truncate">
            {loginOffer.kind === "changed"
              ? `Update the saved login for ${loginOffer.site}?`
              : `Save login for ${loginOffer.site}?`}
          </span>
          <Button className="comp-browser-applet__login-offer-save" size="sm" onClick={() => answerLoginOffer("save")}>
            {loginOffer.kind === "changed" ? "Update" : "Save"}
          </Button>
          {loginOffer.kind === "new" && (
            <Button
              className="comp-browser-applet__login-offer-never"
              size="sm"
              variant="ghost"
              onClick={() => answerLoginOffer("never")}
            >
              Never
            </Button>
          )}
          <Button
            className="comp-browser-applet__login-offer-close"
            size="sm"
            variant="ghost"
            aria-label="Not now"
            onClick={() => setLoginOffer(null)}
          >
            <X className="size-4" />
          </Button>
        </div>
      )}
      {handOff ? (
        <div
          className="comp-browser-applet__hand-off flex shrink-0 items-center gap-2 border-b border-border bg-background px-3"
          style={{ minHeight: "var(--toolbar-height)" }}
        >
          <Hand className="size-4 shrink-0" aria-hidden />
          <span className="comp-browser-applet__hand-off-text min-w-0 flex-1 py-1">{handOff.message}</span>
          <Button
            className="comp-browser-applet__hand-off-done"
            size="sm"
            onClick={() => {
              setHandOffs((current) => current.filter((candidate) => candidate !== handOff));
              void finishHandOff(ctx, resourceId, handOff.tabId).catch(() => {});
            }}
          >
            Done
          </Button>
        </div>
      ) : agentLabel !== undefined ? (
        <div
          className="comp-browser-applet__agent flex shrink-0 items-center gap-2 border-b border-border bg-background px-3"
          style={{ height: "var(--toolbar-height)" }}
        >
          <Bot className="size-4 shrink-0" aria-hidden />
          <span className="comp-browser-applet__agent-text min-w-0 flex-1 truncate">
            {agentLabel ? `Agent: ${agentLabel}` : "An agent is working in this tab"}
          </span>
          <Button
            className="comp-browser-applet__agent-stop"
            size="sm"
            variant="outline"
            onClick={() => {
              const viewId = viewIdsRef.current[activeId];
              if (viewId) void agentSdk(sdk).stopAgent?.({ viewId, stopped: true }).catch(() => {});
              releaseTab(activeId);
            }}
          >
            Stop
          </Button>
        </div>
      ) : null}
      {sizeBar && (
        <SizeBar
          size={size}
          laid={laid ?? layOut(size, room ?? { width: 0, height: 0 }, canZoom)}
          canZoom={canZoom}
          most={most}
          lentBy={lent?.note ?? null}
          onZooming={setDragging}
          onSize={(next) => {
            openedByKey.current = false;
            void choose(next).catch(() => {}).then(() => setDragging(null));
          }}
          onBack={() => setLent(null)}
          onClose={() => void setChoice({ ...choice, open: false })}
        />
      )}
      {find && find.tabId === activeId && activeViewId && (
        <PageFind key={activeViewId} sdk={sdk as unknown as FindSdk} viewId={activeViewId} text={findText} onText={setFindText} focusKey={find.focusKey} step={find.step}
          page={`${activeAddress} ${activeInfo.loads ?? 0}`} onClose={closeFind} />
      )}
      <div ref={setPageElement} className="comp-browser-applet__page relative min-h-0 flex-1">
        {laid && activeAddress !== null && room && size.width !== null && (
          <SizeFrame
            size={size}
            laid={laid}
            room={room}
            onDrag={setDragging}
            onEnd={(next) => {
              // It stays as it was let go until that is stored.
              void (next ? choose(next) : Promise.resolve()).catch(() => {}).then(() => setDragging(null));
            }}
          />
        )}
        {tabs
          .filter((tab) => mounted.has(tab.id))
          .map((tab) => (
            <TabView
              key={tab.id}
              tab={tab}
              visible={tabVisible && tab.id === activeId}
              sdk={sdk}
              laid={laid}
              onTabEvent={onTabEvent}
              register={register}
              onViewId={onViewId}
            />
          ))}
        {activeTab && activeTab.url === null && (
          <div className="comp-browser-applet__new-tab">
            <div className="comp-browser-applet__new-tab-card">
              <AddressPanel
                key={activeTab.id}
                initialText=""
                tabs={tabs}
                findVisits={findVisits}
                focus={tabVisible && addressBox === null}
                focusKey={newTabFocus}
                onChoose={(choice) => handleAddressChoice("current", choice)}
              />
            </div>
          </div>
        )}
      </div>
      {addressBox && (
        <AddressBox
          initialText={addressBox.initialText}
          tabs={tabs}
          findVisits={findVisits}
          onClose={() => setAddressBox(null)}
          onChoose={(choice) => handleAddressChoice(addressBox.mode, choice)}
        />
      )}
      {notePopup}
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
