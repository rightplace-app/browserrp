import { describe, expect, it } from "vitest";
import { decodeSaved } from "../page/address";
import {
  MAX_TABS,
  addTab,
  closeTab,
  decodeSharedTabs,
  decodeTabs,
  encodeTabs,
  sessionOf,
  mergeSavedTabs,
  mergeSharedTabs,
  mountedSet,
  moveTabs,
  openSeedUrl,
  openSeedUrls,
  openingTabs,
  selectSeedTab,
  selectTab,
  shareTabs,
  iconsOf,
  recentSites,
  suggest,
  whenVisited,
  type BrowserTab,
  type BrowserTabsState,
  type FoundVisit,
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

describe("suggestions", () => {
  const visit = (url: string, title = ""): FoundVisit => ({ url, title });

  it("puts matching open tabs first and leaves out visits that are open", () => {
    const tabs = [tab("t1", "https://alpha.example/", "Alpha"), tab("t2", "https://other.example/", "Other"), tab("t3", null)];
    const results = suggest("ALPHA", tabs, [visit("https://alpha.example/"), visit("https://alphabet.example/", "Letters")]);
    expect(results.map((entry) => entry.id)).toEqual(["tab:t1", "history:https://alphabet.example/"]);
  });

  it("keeps the order RightPlace found, five tabs and eight visits at most", () => {
    const tabs = Array.from({ length: 7 }, (_, i) => tab(`t${i}`, `https://match${i}.example/`));
    const visits = Array.from({ length: 12 }, (_, i) => visit(`https://hist${i}.example/`));
    const results = suggest("match", tabs, visits);
    expect(results.filter((entry) => entry.kind === "tab")).toHaveLength(5);
    expect(results.filter((entry) => entry.kind === "history").map((entry) => entry.url)).toEqual(
      visits.slice(0, 8).map((entry) => entry.url),
    );
  });

  it("shows the visits alone for an empty text, and only web addresses", () => {
    const results = suggest("", [tab("t1", "https://a.example/")], [visit("https://a.example/"), visit("javascript:alert(1)")]);
    expect(results.map((entry) => entry.url)).toEqual(["https://a.example/"]);
  });
});

describe("the address panel before anything is typed", () => {
  it("names each site once, last visited first, at its front page", () => {
    const visits = [
      "https://www.a.example/x?y=1", "https://a.example/z", "http://localhost:10033/wp-login.php",
      "javascript:alert(1)", "https://b.example/",
    ].map((url) => ({ url, title: "" }));
    expect(recentSites(visits)).toEqual([
      { url: "https://www.a.example/", host: "a.example" },
      { url: "http://localhost:10033/", host: "localhost:10033" },
      { url: "https://b.example/", host: "b.example" },
    ]);
    expect(recentSites(visits, 1)).toHaveLength(1);
  });

  it("says how long ago a visit was", () => {
    const now = 1_000_000_000_000;
    const ago = (minutes: number) => whenVisited(new Date(now - minutes * 60_000).toISOString(), now);
    expect([ago(0), ago(5), ago(125), ago(24 * 60), ago(72 * 60)]).toEqual([
      "Just now", "5 min ago", "2 hr ago", "Yesterday", "3 days ago",
    ]);
    expect(whenVisited(undefined, now)).toBe("");
  });
});

describe("one browser shown in two panes", () => {
  const a = tab("a", "https://a.example/", "A");
  const b = tab("b", "https://b.example/", "B");
  const c = tab("c", "https://c.example/", "C");

  it("a seed that names one of the tabs shows it; another tab id changes nothing", () => {
    const state: BrowserTabsState = { tabs: [a, b], activeId: "a" };
    expect(selectSeedTab(state, "b")).toEqual({ tabs: [a, b], activeId: "b" });
    expect(selectSeedTab(state, "zzz")).toBe(state);
    expect(selectSeedTab(state, undefined)).toBe(state);
  });

  it("takes the other view's list and keeps the tab it shows", () => {
    const state: BrowserTabsState = { tabs: [a, b], activeId: "b" };
    const next = mergeSharedTabs(state, [c, b, a], new Set(["b"]));
    expect(next.tabs.map((t) => t.id)).toEqual(["c", "b", "a"]);
    expect(next.activeId).toBe("b");
  });

  it("keeps the address and title of a tab this view shows", () => {
    const state: BrowserTabsState = { tabs: [a, b], activeId: "a" };
    const moved = { ...a, url: "https://a.example/elsewhere", title: "Elsewhere" };
    const movedB = { ...b, url: "https://b.example/next", title: "Next" };
    const next = mergeSharedTabs(state, [moved, movedB], new Set(["a"]));
    expect(next.tabs[0]).toEqual(a);
    expect(next.tabs[1]).toEqual(movedB);
  });

  it("shows the tab now at its place when the other view closed the shown one", () => {
    const state: BrowserTabsState = { tabs: [a, b, c], activeId: "b" };
    const next = mergeSharedTabs(state, [a, c], new Set(["b"]));
    expect(next.activeId).toBe("c");
  });

  it("returns the same state when nothing changed", () => {
    const state: BrowserTabsState = { tabs: [a, b], activeId: "a" };
    expect(mergeSharedTabs(state, shareTabs(state.tabs), new Set(["a"]))).toBe(state);
    expect(mergeSharedTabs(state, [], new Set())).toBe(state);
  });

  it("refuses a malformed shared list", () => {
    expect(decodeSharedTabs([a, a])).toBeNull();
    expect(decodeSharedTabs([])).toBeNull();
    expect(decodeSharedTabs([{ id: "x", url: "javascript:alert(1)", title: "" }])).toBeNull();
    expect(decodeSharedTabs("nope")).toBeNull();
    expect(decodeSharedTabs([a, b])).toEqual([a, b]);
  });
});

describe("the saved list changed by somebody else", () => {
  const a = tab("a", "https://a.example/", "A");
  const b = tab("b", "https://b.example/", "B");
  const c = tab("c", "https://c.example/", "C");
  const mine = tab("mine", "https://mine.example/", "Mine");
  const ids = (next: BrowserTabsState) => next.tabs.map((entry) => entry.id);

  it("takes an agent's new tabs and keeps the shown tab", () => {
    const next = mergeSavedTabs(state([a], "a"), new Set(["a"]), [a, b, c], new Set(["a"]));
    expect(ids(next)).toEqual(["a", "b", "c"]);
    expect(next.activeId).toBe("a");
  });

  it("keeps what was opened here since, beside its neighbour, and what was closed here closed", () => {
    const next = mergeSavedTabs(state([a, mine], "mine"), new Set(["a", "b"]), [a, b, c], new Set(["mine"]));
    expect(ids(next)).toEqual(["a", "mine", "c"]);
    expect(next.activeId).toBe("mine");
  });

  it("closes what an agent closed, and fills an empty tab it filled", () => {
    const next = mergeSavedTabs(state([tab("e", null), b], "e"), new Set(["e", "b"]), [tab("e", "https://e.example/")], new Set());
    expect(next.tabs).toEqual([tab("e", "https://e.example/")]);
  });

  it("changes nothing when nothing changed", () => {
    const before = state([a, b], "b");
    expect(mergeSavedTabs(before, new Set(["a", "b"]), [a, b], new Set(["b"]))).toBe(before);
  });
});

describe("a seed with several addresses", () => {
  it("opens each as a tab and shows the first", () => {
    const next = openSeedUrls(state([tab("e", null)]), ["https://a.example/", "nonsense", "https://b.example/"]);
    expect(next.tabs.map((entry) => entry.url)).toEqual(["https://a.example/", "https://b.example/"]);
    expect(next.activeId).toBe(next.tabs[0].id);
  });
});

describe("iconsOf", () => {
  it("keeps one icon for each site, and two local servers apart", () => {
    const icons = iconsOf(
      [
        { url: "http://localhost:4331/a", title: "", icon: "data:image/png;base64,A" },
        { url: "http://localhost:3600/", title: "", icon: null },
      ],
      [
        { url: "https://github.com/x", title: "", icon: "data:image/png;base64,G" },
        { url: "https://evil.example/", title: "", icon: "https://evil.example/track.png" },
      ],
    );
    expect([...icons]).toEqual([["localhost:4331", "data:image/png;base64,A"], ["github.com", "data:image/png;base64,G"]]);
  });
});

describe("a tool's session", () => {
  const state = { tabs: [{ id: "a", url: "https://a.example/", title: "" }, { id: "b", url: null, title: "" }, { id: "c", url: "https://c.example/", title: "" }], activeId: "c" };
  it("opens again in the Browser it is saved as, with the same tab in front", () => {
    const session = sessionOf(state)!;
    expect(session).toEqual({ urls: ["https://a.example/", "https://c.example/"], active: 1 });
    const next = openSeedUrls(openingTabs("", null, null), session.urls, session.active);
    expect(next.tabs.map((tab) => tab.url)).toEqual(session.urls);
    expect(next.tabs.find((tab) => tab.id === next.activeId)?.url).toBe("https://c.example/");
    expect(sessionOf({ tabs: [{ id: "b", url: null, title: "" }], activeId: "b" })).toBeNull();
    for (const odd of [undefined, 9, "x", null]) {
      const at = openSeedUrls(openingTabs("", null, null), session.urls, odd);
      expect(at.tabs.find((tab) => tab.id === at.activeId)?.url).toBe("https://a.example/");
    }
  });
});
