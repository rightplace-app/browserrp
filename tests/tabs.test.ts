import { describe, expect, it } from "vitest";
import { decodeSaved } from "../page/address";
import {
  HISTORY_LIMIT,
  MAX_TABS,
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
  suggest,
  type BrowserTab,
  type BrowserTabsState,
  type HistoryEntry,
} from "../page/tabs";

function tab(id: string, url: string | null, title = ""): BrowserTab {
  return { id, url, title };
}

function state(tabs: BrowserTab[], activeId = tabs[0].id): BrowserTabsState {
  return { tabs, activeId };
}

describe("opening tabs", () => {
  it("restores saved tabs while the start address is unchanged", () => {
    const saved = {
      start: "https://start.example/",
      tabs: [tab("a", "https://a.example/", "A"), tab("b", null)],
      activeId: "b",
    };
    expect(openingTabs("https://start.example/", decodeTabs(encodeTabs(saved)), null)).toEqual({
      tabs: saved.tabs,
      activeId: "b",
    });
  });

  it("starts over at the new start address when the Resource's address changes", () => {
    const saved = {
      start: "https://old.example/",
      tabs: [tab("a", "https://a.example/", "A")],
      activeId: "a",
    };
    const opened = openingTabs("https://new.example/", decodeTabs(encodeTabs(saved)), null);
    expect(opened.tabs).toHaveLength(1);
    expect(opened.tabs[0]).toMatchObject({ url: "https://new.example/", title: "" });
    expect(opened.activeId).toBe(opened.tabs[0].id);
  });

  it("opens one tab at the last address when there are no saved tabs", () => {
    const savedLast = decodeSaved(JSON.stringify({ start: "https://start.example/", url: "https://last.example/page" }));
    const opened = openingTabs("https://start.example/", null, savedLast);
    expect(opened.tabs).toHaveLength(1);
    expect(opened.tabs[0]).toMatchObject({ url: "https://last.example/page", title: "" });
    expect(opened.activeId).toBe(opened.tabs[0].id);

    const tool = openingTabs("", null, decodeSaved(JSON.stringify({ start: "", url: "https://tool.example/" })));
    expect(tool.tabs[0]).toMatchObject({ url: "https://tool.example/", title: "" });
  });

  it("drops tabs whose URL is not a web address while decoding", () => {
    const raw = JSON.stringify({
      start: "https://start.example/",
      tabs: [
        tab("ok", "https://ok.example/", "OK"),
        tab("bad", "javascript:alert(1)"),
        tab("ftp", "ftp://files.example/"),
        tab("empty", null),
      ],
      activeId: "bad",
    });
    const decoded = decodeTabs(raw);
    expect(decoded?.tabs.map((entry) => entry.id)).toEqual(["ok", "empty"]);
    expect(openingTabs("https://start.example/", decoded, null).tabs.map((entry) => entry.id)).toEqual(["ok", "empty"]);
    expect(decodeTabs("{")).toBeNull();
    expect(openingTabs("https://start.example/", decodeTabs(JSON.stringify({ start: "https://start.example/", tabs: [tab("bad", "data:text/html,x")], activeId: "bad" })), null).tabs).toHaveLength(1);
  });

  it("fixes an active id that names no tab", () => {
    const raw = JSON.stringify({
      start: "https://start.example/",
      tabs: [tab("first", "https://a.example/", "A"), tab("second", "https://b.example/", "B")],
      activeId: "missing",
    });
    expect(openingTabs("https://start.example/", decodeTabs(raw), null).activeId).toBe("first");
  });
});


describe("opening a URL seed", () => {
  it("fills an empty single tab, otherwise opens a new selected tab", () => {
    const empty = state([tab("empty", null)]);
    expect(openSeedUrl(empty, "https://example.com/docs")).toEqual({
      tabs: [{ id: "empty", url: "https://example.com/docs", title: "" }],
      activeId: "empty",
    });
    const filled = state([tab("a", "https://a.example/", "A")], "a");
    const opened = openSeedUrl(filled, "https://b.example/");
    expect(opened.tabs.map((entry) => entry.url)).toEqual(["https://a.example/", "https://b.example/"]);
    expect(opened.activeId).toBe(opened.tabs[1].id);
  });

  it("ignores a seed that is not a web address", () => {
    const empty = state([tab("empty", null)]);
    expect(openSeedUrl(empty, "javascript:alert(1)")).toBe(empty);
  });
});

describe("tabs", () => {
  it("adds a tab after the given tab and selects it, and stops at the limit", () => {
    const base = state([tab("a", "https://a.example/"), tab("b", "https://b.example/")], "a");
    const added = addTab(base, "https://c.example/", "a");
    expect(added.tabs.map((entry) => entry.url)).toEqual([
      "https://a.example/",
      "https://c.example/",
      "https://b.example/",
    ]);
    expect(added.activeId).toBe(added.tabs[1].id);
    const appended = addTab(added, null, "b");
    expect(appended.tabs[appended.tabs.length - 1]).toMatchObject({ url: null, title: "" });
    expect(appended.activeId).toBe(appended.tabs[appended.tabs.length - 1].id);

    const full = state(Array.from({ length: MAX_TABS }, (_, i) => tab(`t${i}`, `https://${i}.example/`)));
    expect(addTab(full, "https://over.example/")).toBe(full);
  });

  it("selects the next tab on close, else the previous, and leaves one empty tab last", () => {
    const base = state([tab("a", "https://a.example/"), tab("b", "https://b.example/"), tab("c", "https://c.example/")], "b");
    const next = closeTab(base, "b");
    expect(next.tabs.map((entry) => entry.id)).toEqual(["a", "c"]);
    expect(next.activeId).toBe("c");

    const previous = closeTab(next, "c");
    expect(previous.activeId).toBe("a");

    const background = closeTab(previous, "c").tabs.length === 1 ? closeTab(previous, "a") : previous;
    expect(background.tabs).toHaveLength(1);
    expect(background.tabs[0].url).toBeNull();
    expect(background.activeId).toBe(background.tabs[0].id);

    const two = state([tab("a", "https://a.example/"), tab("b", "https://b.example/")], "a");
    const closingBackground = closeTab(two, "b");
    expect(closingBackground.tabs.map((entry) => entry.id)).toEqual(["a"]);
    expect(closingBackground.activeId).toBe("a");
  });

  it("closes a background tab without changing the selection", () => {
    const base = state([tab("a", "https://a.example/"), tab("b", "https://b.example/"), tab("c", "https://c.example/")], "b");
    const closed = closeTab(base, "c");
    expect(closed.tabs.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(closed.activeId).toBe("b");
  });

  it("reorders before a row, to the end, and keeps several ids in their current order", () => {
    const base = state([tab("a", "https://a.example/"), tab("b", "https://b.example/"), tab("c", "https://c.example/"), tab("d", "https://d.example/")], "b");
    expect(moveTabs(base, ["c"], "a").tabs.map((entry) => entry.id)).toEqual(["c", "a", "b", "d"]);
    expect(moveTabs(base, ["c"], null).tabs.map((entry) => entry.id)).toEqual(["a", "b", "d", "c"]);
    expect(moveTabs(base, ["c", "a"], "d").tabs.map((entry) => entry.id)).toEqual(["b", "a", "c", "d"]);
    expect(moveTabs(base, ["x", "d"], "b").tabs.map((entry) => entry.id)).toEqual(["a", "d", "b", "c"]);
    expect(moveTabs(base, ["x"], "a")).toBe(base);
    expect(moveTabs(base, ["c"], "a").activeId).toBe("b");
  });

  it("selects an existing tab only", () => {
    const base = state([tab("a", "https://a.example/"), tab("b", "https://b.example/")], "a");
    expect(selectTab(base, "b").activeId).toBe("b");
    expect(selectTab(base, "missing")).toBe(base);
    expect(selectTab(base, "a")).toBe(base);
  });

  it("mounts shown tabs with a URL only, and always the active tab", () => {
    const base = state([tab("a", "https://a.example/"), tab("b", null), tab("c", "https://c.example/")], "c");
    expect([...mountedSet(base, new Set(["a"])).values()].sort()).toEqual(["a", "c"]);
    const onlyC = state([tab("a", "https://a.example/"), tab("b", "https://b.example/")], "b");
    expect([...mountedSet(onlyC, new Set<string>()).values()]).toEqual(["b"]);
    expect(mountedSet(base, new Set(["b"])).has("b")).toBe(false);
  });
});

describe("history and suggestions", () => {
  it("remembers an address at the front without duplicates, up to 200 entries", () => {
    let history: HistoryEntry[] = [];
    history = remember(history, "https://a.example/", "A", 1);
    history = remember(history, "https://b.example/", "B", 2);
    expect(history.map((entry) => entry.url)).toEqual(["https://b.example/", "https://a.example/"]);
    history = remember(history, "https://a.example/", "A again", 3);
    expect(history).toEqual([
      { url: "https://a.example/", title: "A again", at: 3 },
      { url: "https://b.example/", title: "B", at: 2 },
    ]);
    for (let i = 0; i < 210; i++) history = remember(history, `https://site${i}.example/`, `Site ${i}`, 10 + i);
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0].url).toBe("https://site209.example/");
    expect(history[history.length - 1].url).toBe("https://site10.example/");
  });

  it("encodes and decodes history, dropping entries that are not web addresses", () => {
    const history: HistoryEntry[] = [{ url: "https://a.example/", title: "A", at: 1 }];
    expect(decodeHistory(encodeHistory(history))).toEqual(history);
    expect(decodeHistory(JSON.stringify([{ url: "javascript:alert(1)", title: "Bad", at: 1 }, ...history]))).toEqual(history);
    expect(decodeHistory("{")).toEqual([]);
  });

  it("suggests open tabs first and then history that is not already open", () => {
    const tabs = [tab("a", "https://docs.example/guide", "Alpha Docs"), tab("empty", null)];
    const history: HistoryEntry[] = [
      { url: "https://other.example/", title: "Alpha Other", at: 30 },
      { url: "https://docs.example/guide", title: "Alpha Docs", at: 20 },
      { url: "https://old.example/", title: "Alpha Old", at: 10 },
    ];
    const results = suggest("ALPHA", tabs, history);
    expect(results.map((entry) => `${entry.kind}:${entry.url}`)).toEqual([
      "tab:https://docs.example/guide",
      "history:https://other.example/",
      "history:https://old.example/",
    ]);
    expect(results[0].tabId).toBe("a");
  });

  it("limits open tabs to five and history to eight", () => {
    const tabs = Array.from({ length: 7 }, (_, i) => tab(`t${i}`, `https://match${i}.example/`, `Match ${i}`));
    const history: HistoryEntry[] = Array.from({ length: 12 }, (_, i) => ({
      url: `https://hist${i}.example/`,
      title: `Match ${i}`,
      at: 100 - i,
    }));
    const results = suggest("match", tabs, history);
    expect(results.filter((entry) => entry.kind === "tab")).toHaveLength(5);
    expect(results.filter((entry) => entry.kind === "history")).toHaveLength(8);
    expect(results.slice(0, 5).every((entry) => entry.kind === "tab")).toBe(true);
    expect(results.filter((entry) => entry.kind === "history").map((entry) => entry.url)).toEqual(
      history.slice(0, 8).map((entry) => entry.url),
    );
  });

  it("shows the eight most recent history entries for an empty query", () => {
    const history: HistoryEntry[] = Array.from({ length: 10 }, (_, i) => ({
      url: `https://site${i}.example/`,
      title: `Site ${i}`,
      at: i,
    }));
    const results = suggest("", [], history);
    expect(results).toHaveLength(8);
    expect(results[0].url).toBe("https://site9.example/");
    expect(results.every((entry) => entry.kind === "history")).toBe(true);
  });
});
