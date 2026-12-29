// Browser tabs and address suggestions: pure state and rules. No React or SDK imports.
import {
  hostOf,
  isWebAddress,
  openingAddress,
  type SavedAddress,
} from "./address.js";

/** At most this many website tabs, matching Core's per-page browser view limit. */
export const MAX_TABS = 32;
/** Two people can each open their last one at the same moment: that many are still kept. */
export const MOST_TABS = 96;
export const TABS_KEY = "tabs";
/** Where versions before 0.4.0 kept their own history. RightPlace keeps it now. */
export const OLD_HISTORY_KEY = "history";
export const LAST_ADDRESS_KEY = "last-address";

export interface BrowserTab {
  id: string;
  /** null = an empty new tab; no view is mounted for it. */
  url: string | null;
  title: string;
}

export interface SavedTabs {
  start: string;
  tabs: BrowserTab[];
  activeId: string;
}

export interface BrowserTabsState {
  tabs: BrowserTab[];
  activeId: string;
}

/** An address RightPlace found in this browser's history. */
export interface FoundVisit {
  url: string;
  title: string;
  /** When it was last visited: RFC 3339, UTC. */
  visitedAt?: string;
  /** The site's icon as a `data:image/…` address, when RightPlace keeps one. */
  icon?: string | null;
}

/** The kept icons by site (host and port), from the visits RightPlace answered. */
export function iconsOf(...lists: FoundVisit[][]): Map<string, string> {
  const icons = new Map<string, string>();
  for (const visit of lists.flat()) {
    const site = siteOf(visit.url);
    if (site && visit.icon?.startsWith("data:image/") && !icons.has(site)) icons.set(site, visit.icon);
  }
  return icons;
}

/** `localhost:4331` and `localhost:3600` are two sites. */
export function siteOf(url: string): string {
  return isWebAddress(url) ? new URL(url).host : "";
}

export interface BrowserSuggestion {
  kind: "tab" | "history";
  id: string;
  url: string;
  title: string;
  tabId?: string;
}

function newId(): string {
  return crypto.randomUUID();
}

function isBrowserTab(value: unknown): value is BrowserTab {
  if (!value || typeof value !== "object") return false;
  const tab = value as Partial<BrowserTab>;
  if (typeof tab.id !== "string" || !tab.id) return false;
  if (tab.url !== null && !isWebAddress(tab.url)) return false;
  return typeof tab.title === "string";
}

export function encodeTabs(saved: SavedTabs): string {
  return JSON.stringify(saved);
}

export function decodeTabs(valueJson: string | null | undefined): SavedTabs | null {
  if (!valueJson) return null;
  let value: unknown;
  try {
    value = JSON.parse(valueJson);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<SavedTabs>;
  if (typeof raw.start !== "string" || !Array.isArray(raw.tabs)) return null;
  const tabs = raw.tabs.filter(isBrowserTab).map((tab) => ({ id: tab.id, url: tab.url, title: tab.title }));
  return {
    start: raw.start,
    tabs,
    activeId: typeof raw.activeId === "string" ? raw.activeId : "",
  };
}

export function openingTabs(
  start: string,
  savedTabs: SavedTabs | null,
  savedLast: SavedAddress | null,
): BrowserTabsState {
  if (savedTabs && savedTabs.start === start && savedTabs.tabs.length > 0) {
    const activeId = savedTabs.tabs.some((tab) => tab.id === savedTabs.activeId)
      ? savedTabs.activeId
      : savedTabs.tabs[0].id;
    return { tabs: savedTabs.tabs.map((tab) => ({ ...tab })), activeId };
  }
  const id = newId();
  return {
    tabs: [{ id, url: openingAddress(start, savedLast), title: "" }],
    activeId: id,
  };
}

/** Opens a URL handed to this browser when its tab opened: it fills an empty single
 *  tab, otherwise it becomes a new tab. */
export function openSeedUrl(state: BrowserTabsState, url: string): BrowserTabsState {
  if (!isWebAddress(url)) return state;
  if (state.tabs.length === 1 && state.tabs[0].url === null) {
    const tab: BrowserTab = { ...state.tabs[0], url, title: "" };
    return { tabs: [tab], activeId: tab.id };
  }
  return addTab(state, url);
}

/** What a tool tab has open, as the seed of the Browser it is saved as (`openSeedUrls`). */
export function sessionOf(state: BrowserTabsState): { urls: string[]; active: number } | null {
  const open = state.tabs.filter((tab) => tab.url !== null && isWebAddress(tab.url));
  return open.length === 0 ? null : { urls: open.map((tab) => tab.url!), active: Math.max(0, open.findIndex((tab) => tab.id === state.activeId)) };
}

/** Opens the addresses a Workspace plan or a saved session handed over: each becomes a tab, and the one at `active`, else
 *  the first of them, is shown. */
export function openSeedUrls(state: BrowserTabsState, urls: unknown[], active: unknown = 0): BrowserTabsState {
  let next = state;
  const opened = new Map<number, string>();
  urls.forEach((url, at) => {
    if (!isWebAddress(url)) return;
    const after = openSeedUrl(next, url);
    if (after === next) return;
    next = after;
    opened.set(at, next.activeId);
  });
  const shown = opened.get(active as number) ?? [...opened.values()][0];
  return shown === undefined ? state : { ...next, activeId: shown };
}

export function addTab(state: BrowserTabsState, url: string | null, after: string = state.activeId): BrowserTabsState {
  if (state.tabs.length >= MAX_TABS) return state;
  const tab: BrowserTab = { id: newId(), url, title: "" };
  const afterIndex = state.tabs.findIndex((candidate) => candidate.id === after);
  const insertAt = afterIndex >= 0 ? afterIndex + 1 : state.tabs.length;
  const tabs = [...state.tabs.slice(0, insertAt), tab, ...state.tabs.slice(insertAt)];
  return { tabs, activeId: tab.id };
}

export function closeTab(state: BrowserTabsState, id: string): BrowserTabsState {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  if (state.tabs.length === 1) {
    const empty: BrowserTab = { id: newId(), url: null, title: "" };
    return { tabs: [empty], activeId: empty.id };
  }
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (state.activeId !== id) return { tabs, activeId: state.activeId };
  const next = tabs[Math.min(index, tabs.length - 1)];
  return { tabs, activeId: next.id };
}

export function selectTab(state: BrowserTabsState, id: string): BrowserTabsState {
  if (state.activeId === id || !state.tabs.some((tab) => tab.id === id)) return state;
  return { ...state, activeId: id };
}

export function moveTabs(state: BrowserTabsState, ids: string[], beforeId: string | null): BrowserTabsState {
  const movingIds = new Set(ids);
  const moving = state.tabs.filter((tab) => movingIds.has(tab.id));
  if (moving.length === 0) return state;
  const movingSet = new Set(moving.map((tab) => tab.id));
  if (beforeId !== null && movingSet.has(beforeId)) return state;
  const remaining = state.tabs.filter((tab) => !movingSet.has(tab.id));
  let insertAt = remaining.length;
  if (beforeId !== null) {
    const anchor = remaining.findIndex((tab) => tab.id === beforeId);
    if (anchor >= 0) insertAt = anchor;
  }
  const tabs = [...remaining.slice(0, insertAt), ...moving, ...remaining.slice(insertAt)];
  const unchanged = tabs.length === state.tabs.length && tabs.every((tab, i) => tab.id === state.tabs[i].id);
  return unchanged ? state : { tabs, activeId: state.activeId };
}

export function mountedSet(state: BrowserTabsState, shown: Set<string>): Set<string> {
  const shownIds = new Set(shown);
  shownIds.add(state.activeId);
  return new Set(state.tabs.filter((tab) => tab.url !== null && shownIds.has(tab.id)).map((tab) => tab.id));
}

/** Rows of the address box: matching open tabs, then `visits`, as RightPlace found and
 *  ordered them for the same text. */
export function suggest(query: string, tabs: BrowserTab[], visits: FoundVisit[]): BrowserSuggestion[] {
  const needle = query.trim().toLowerCase();
  const openUrls = new Set<string>();
  const openTabs: BrowserSuggestion[] = [];
  if (needle) {
    for (const tab of tabs) {
      if (tab.url === null) continue;
      openUrls.add(tab.url);
      if (!tab.url.toLowerCase().includes(needle) && !tab.title.toLowerCase().includes(needle)) continue;
      if (openTabs.length >= 5) continue;
      openTabs.push({ kind: "tab", id: `tab:${tab.id}`, tabId: tab.id, url: tab.url, title: tab.title });
    }
  }
  const history = visits
    .filter((visit) => isWebAddress(visit.url) && !openUrls.has(visit.url))
    .slice(0, 8)
    .map((visit): BrowserSuggestion => ({
      kind: "history", id: `history:${visit.url}`, url: visit.url, title: visit.title,
    }));
  return [...openTabs, ...history];
}

export interface RecentSite {
  /** The site's front page. */
  url: string;
  /** Its host, without `www.`. */
  host: string;
}

/** The sites of the last visits, each once, the last visited first. */
export function recentSites(visits: FoundVisit[], max = 5): RecentSite[] {
  const sites = new Map<string, RecentSite>();
  for (const visit of visits) {
    if (sites.size >= max) break;
    if (!isWebAddress(visit.url)) continue;
    const host = hostOf(visit.url).replace(/^www\./, "");
    if (host && !sites.has(host)) sites.set(host, { url: `${new URL(visit.url).origin}/`, host });
  }
  return [...sites.values()];
}

/** How long ago a visit was, in a word or two; empty when RightPlace gave no time. */
export function whenVisited(visitedAt: string | undefined, now: number): string {
  const at = Date.parse(visitedAt ?? "");
  if (Number.isNaN(at)) return "";
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

/** The tab a seed names, when it is one of this browser's own tabs: it becomes the
 *  active tab. A seed that names no tab of this list changes nothing. */
export function selectSeedTab(state: BrowserTabsState, tabId: unknown): BrowserTabsState {
  if (typeof tabId !== "string" || tabId === state.activeId) return state;
  return state.tabs.some((tab) => tab.id === tabId) ? { ...state, activeId: tabId } : state;
}

/** The parts of the tab list another view of the same browser shares: ids, order,
 *  addresses and titles. Which tab is shown stays each view's own. */
export function shareTabs(tabs: BrowserTab[]): BrowserTab[] {
  return tabs.map((tab) => ({ id: tab.id, url: tab.url, title: tab.title }));
}

export function decodeSharedTabs(value: unknown): BrowserTab[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MOST_TABS) return null;
  const tabs = value.filter(isBrowserTab).map((tab) => ({ id: tab.id, url: tab.url, title: tab.title }));
  if (tabs.length !== value.length || new Set(tabs.map((tab) => tab.id)).size !== tabs.length) return null;
  return tabs;
}

/**
 * Takes the tab list another view of the same browser reported. A tab this view shows
 * keeps its own address and title: its website is its own, and following the other
 * view's address would make the two views navigate each other. The shown tab stays
 * shown; when the other view closed it, the tab now at its place is shown.
 * Returns `state` itself when nothing changes.
 */
export function mergeSharedTabs(
  state: BrowserTabsState,
  incoming: BrowserTab[],
  shownHere: ReadonlySet<string>,
): BrowserTabsState {
  if (incoming.length === 0) return state;
  const own = new Map(state.tabs.map((tab) => [tab.id, tab]));
  const tabs = incoming.map((tab) => {
    const mine = own.get(tab.id);
    return mine && shownHere.has(tab.id) ? mine : { ...tab };
  });
  let activeId = state.activeId;
  if (!tabs.some((tab) => tab.id === activeId)) {
    const index = state.tabs.findIndex((tab) => tab.id === activeId);
    activeId = tabs[Math.min(Math.max(index, 0), tabs.length - 1)].id;
  }
  const same = activeId === state.activeId
    && tabs.length === state.tabs.length
    && tabs.every((tab, i) => {
      const before = state.tabs[i];
      return tab.id === before.id && tab.url === before.url && tab.title === before.title;
    });
  return same ? state : { tabs, activeId };
}

/**
 * Takes the saved list after somebody else changed it (an agent, or another view that
 * saved first). `base` is the tabs this view last knew to be saved: what was opened here
 * since stays, and what was closed here since stays closed.
 */
export function mergeSavedTabs(
  state: BrowserTabsState,
  base: ReadonlySet<string>,
  saved: BrowserTab[],
  shownHere: ReadonlySet<string>,
): BrowserTabsState {
  const here = new Set(state.tabs.map((tab) => tab.id));
  const savedIds = new Set(saved.map((tab) => tab.id));
  const merged = shareTabs(saved.filter((tab) => here.has(tab.id) || !base.has(tab.id)));
  state.tabs.forEach((tab, index) => {
    if (savedIds.has(tab.id) || base.has(tab.id) || merged.length >= MAX_TABS) return;
    // Beside the tab it stood after here.
    const before = index > 0 ? merged.findIndex((candidate) => candidate.id === state.tabs[index - 1].id) : -1;
    merged.splice(before >= 0 ? before + 1 : index === 0 ? 0 : merged.length, 0, { ...tab });
  });
  return mergeSharedTabs(state, merged, shownHere);
}

/** Whether two lists hold the same tabs, in the same order, with the same addresses. */
export function sameTabs(a: BrowserTab[], b: BrowserTab[]): boolean {
  return a.length === b.length
    && a.every((tab, i) => tab.id === b[i].id && tab.url === b[i].url && tab.title === b[i].title);
}
