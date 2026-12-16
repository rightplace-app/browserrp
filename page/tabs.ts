// Browser tabs and history: pure state and rules. No React or SDK imports.
import {
  isWebAddress,
  openingAddress,
  type SavedAddress,
} from "./address.js";

/** At most this many website tabs, matching Core's per-page browser view limit. */
export const MAX_TABS = 32;
/** At most this many addresses remembered in history. */
export const HISTORY_LIMIT = 200;
export const TABS_KEY = "tabs";
export const HISTORY_KEY = "history";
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

export interface HistoryEntry {
  url: string;
  title: string;
  /** Date.now() when visited. */
  at: number;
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

export function remember(history: HistoryEntry[], url: string, title: string, now: number): HistoryEntry[] {
  const rest = history.filter((entry) => entry.url !== url);
  return [{ url, title, at: now }, ...rest].slice(0, HISTORY_LIMIT);
}

export function encodeHistory(history: HistoryEntry[]): string {
  return JSON.stringify(history);
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<HistoryEntry>;
  return (
    isWebAddress(entry.url) &&
    typeof entry.title === "string" &&
    typeof entry.at === "number" &&
    Number.isFinite(entry.at)
  );
}

export function decodeHistory(valueJson: string | null | undefined): HistoryEntry[] {
  if (!valueJson) return [];
  let value: unknown;
  try {
    value = JSON.parse(valueJson);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter(isHistoryEntry)
    .map((entry) => ({ url: entry.url, title: entry.title, at: entry.at }))
    .slice(0, HISTORY_LIMIT);
}

export function suggest(query: string, tabs: BrowserTab[], history: HistoryEntry[]): BrowserSuggestion[] {
  const recent = [...history].sort((a, b) => b.at - a.at);
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return recent.slice(0, 8).map((entry) => ({
      kind: "history",
      id: entry.url,
      url: entry.url,
      title: entry.title,
    }));
  }
  const matches = (url: string, title: string) =>
    url.toLowerCase().includes(needle) || title.toLowerCase().includes(needle);

  const openUrls = new Set<string>();
  const openTabs: BrowserSuggestion[] = [];
  for (const tab of tabs) {
    if (tab.url === null) continue;
    openUrls.add(tab.url);
    if (!matches(tab.url, tab.title)) continue;
    if (openTabs.length >= 5) continue;
    openTabs.push({
      kind: "tab",
      id: `tab:${tab.id}`,
      tabId: tab.id,
      url: tab.url,
      title: tab.title,
    });
  }

  const historyRows: BrowserSuggestion[] = [];
  for (const entry of recent) {
    if (openUrls.has(entry.url)) continue;
    if (!matches(entry.url, entry.title)) continue;
    if (historyRows.length >= 8) break;
    historyRows.push({
      kind: "history",
      id: `history:${entry.url}`,
      url: entry.url,
      title: entry.title,
    });
  }
  return [...openTabs, ...historyRows];
}
