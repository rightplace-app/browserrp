import { describe, expect, it } from "vitest";
import { buildBrowserSidebarModel } from "../page/browser-host-sidebar";
import { MAX_TABS, type BrowserTab } from "../page/tabs";

const ALL_FEATURES = [
  "iconImage",
  "dot",
  "highlights",
  "itemActions",
  "fields",
  "fieldLauncher",
  "favicon",
  "listReorder",
];

function build(overrides: Partial<Parameters<typeof buildBrowserSidebarModel>[0]> = {}) {
  const tabs: BrowserTab[] = [
    { id: "a", url: "https://github.com/wiredwp/rightplace", title: "GitHub" },
    { id: "b", url: null, title: "" },
    { id: "c", url: "https://loading.example/page", title: "" },
  ];
  return buildBrowserSidebarModel({
    features: ALL_FEATURES,
    tabs,
    activeId: "a",
    active: {
      url: "https://github.com/wiredwp/rightplace",
      loading: false,
      canGoBack: false,
      canGoForward: true,
    },
    loadingIds: new Set(["c"]),
    ...overrides,
  });
}

describe("buildBrowserSidebarModel", () => {
  it("leaves Back and Forward to the app's header where that goes through websites", () => {
    const ids = (appHistory?: boolean) => build({ appHistory })!.toolbar!.items!.flatMap((item) => ("id" in item ? [item.id] : []));
    expect(ids().slice(0, 3)).toEqual(["back", "forward", "reload"]);
    expect(ids(true)[0]).toBe("reload");
  });

  it("shows who is at a tab, where RightPlace can draw it, and leaves out what somebody who only looks cannot do", () => {
    const people = new Map([["c", [{ id: "ben", name: "Ben", picture: null }]]]);
    const tabs = (model: ReturnType<typeof build>) => {
      const block = model?.body.find((one) => one.type === "list");
      if (block?.type !== "list") throw new Error("no list");
      return block;
    };
    expect(tabs(build({ people })).items.map((item) => item.people)).toEqual([undefined, undefined, undefined]);
    const drawn = tabs(build({ people, features: [...ALL_FEATURES, "itemPeople"], fixedIds: new Set(["c"]) }));
    expect(drawn.items[2].people).toEqual([{ id: "ben", name: "Ben", picture: null }]);
    expect(drawn.items.map((item) => item.actions?.length ?? 0)).toEqual([1, 1, 0]);
    expect(drawn.reorderable).toBeUndefined();
    expect(tabs(build()).reorderable).toBe(true);
  });

  it("opens and closes the bar for width and zoom, where there is a website", () => {
    const button = (model: ReturnType<typeof build>) => (model?.toolbar?.items ?? []).find((item) => "id" in item && item.id === "size");
    expect(button(build())).toBeUndefined();
    expect(button(build({ sizeOpen: false }))).toEqual({ type: "button", id: "size", icon: "MonitorSmartphone", label: "Width and zoom", pressed: false });
    expect(button(build({ sizeOpen: true }))).toMatchObject({ pressed: true });
  });

  it("offers to fill a saved login only when the active site has one", () => {
    const ids = (model: ReturnType<typeof build>) => (model?.toolbar?.items ?? []).map((item) => ("id" in item ? item.id : item.type));
    expect(ids(build())).not.toContain("fillLogin");
    const withLogin = build({ loginHere: true });
    expect(ids(withLogin)).toContain("fillLogin");
    expect((withLogin?.toolbar?.items ?? []).find((item) => "id" in item && item.id === "fillLogin")).toEqual({
      type: "button",
      id: "fillLogin",
      icon: "KeyRound",
      label: "Fill saved login",
    });
  });

  it("says a tab is signing in while its site's sign-in window is open", () => {
    const model = build({ signingInIds: new Set(["a"]) });
    const items = (model!.body.find((block) => block.type === "list") as { items: { id: string; trailing?: string }[] }).items;
    expect(items.find((item) => item.id === "a")?.trailing).toBe("Signing in…");
    expect(items.find((item) => item.id === "c")?.trailing).toBeUndefined();
    expect(build()!.body.some((block) => block.type === "list" && (block as { items: { trailing?: string }[] }).items.some((item) => item.trailing))).toBe(false);
  });

  it("returns null without the launcher field or item actions", () => {
    expect(build({ features: ALL_FEATURES.filter((feature) => feature !== "fieldLauncher") })).toBeNull();
    expect(build({ features: ALL_FEATURES.filter((feature) => feature !== "itemActions") })).toBeNull();
  });

  it("builds the address launcher and toolbar disabled states", () => {
    const model = build();
    expect(model).not.toBeNull();
    const addressBlock = model!.body[0];
    expect(addressBlock).toEqual({
      type: "fields",
      id: "address",
      fields: [
        {
          id: "address",
          launcher: true,
          placeholder: "Search or type an address",
          value: "github.com",
        },
      ],
    });
    expect(model!.toolbar?.items).toEqual([
      { type: "button", id: "back", icon: "ChevronLeft", label: "Back", disabled: true },
      { type: "button", id: "forward", icon: "ChevronRight", label: "Forward", disabled: false },
      { type: "button", id: "reload", icon: "RotateCw", label: "Reload", disabled: false },
      { type: "separator" },
      { type: "button", id: "newTab", icon: "Plus", label: "New tab", disabled: false },
    ]);
  });

  it("puts New tab at the right edge with a spacer when the host draws spacers", () => {
    const model = build({ features: [...ALL_FEATURES, "toolbarSpacer"] });
    expect(model!.toolbar?.items?.[3]).toEqual({ type: "spacer" });
    expect(model!.toolbar?.items?.[4]).toMatchObject({ id: "newTab" });
  });

  it("lets a tab with an address open in a pane when the host offers it", () => {
    const model = build({ features: [...ALL_FEATURES, "listOpenInPane"] });
    const list = model!.body[1];
    if (list.type !== "list") throw new Error("expected list");
    expect(list.items[0].openInPane).toEqual({ seed: { url: "https://github.com/wiredwp/rightplace" } });
    expect(list.items[1].openInPane).toBeUndefined();
    const older = build();
    const olderList = older!.body[1];
    if (olderList.type !== "list") throw new Error("expected list");
    expect(olderList.items.every((item) => !("openInPane" in item))).toBe(true);
  });

  it("shows stop while loading, reload disabled on an empty tab, and new tab disabled at 32", () => {
    const loading = build({ active: { url: "https://a.example/", loading: true, canGoBack: true, canGoForward: false } });
    expect(loading!.toolbar?.items?.[2]).toEqual({ type: "button", id: "stop", icon: "X", label: "Stop" });
    expect(loading!.toolbar?.items?.[0]).toMatchObject({ id: "back", disabled: false });

    const empty = build({
      tabs: [{ id: "only", url: null, title: "" }],
      activeId: "only",
      active: { url: null, loading: false, canGoBack: false, canGoForward: false },
      loadingIds: new Set(),
    });
    expect(empty!.toolbar?.items?.[2]).toMatchObject({ id: "reload", disabled: true });
    expect(empty!.body[0]).toMatchObject({ fields: [{ value: "" }] });

    const fullTabs = Array.from({ length: MAX_TABS }, (_, i) => ({
      id: `t${i}`,
      url: `https://${i}.example/`,
      title: `Tab ${i}`,
    }));
    const full = build({ tabs: fullTabs, activeId: "t0", active: { url: fullTabs[0].url, loading: false, canGoBack: false, canGoForward: false }, loadingIds: new Set() });
    expect(full!.toolbar?.items?.[full!.toolbar!.items!.length - 1]).toMatchObject({ id: "newTab", disabled: true });
  });

  it("labels tabs by title, then host, then New tab", () => {
    const model = build();
    const list = model!.body[1];
    expect(list.type).toBe("list");
    if (list.type !== "list") return;
    expect(list.selected).toEqual(["a"]);
    expect(list.items[0]).toMatchObject({
      id: "a",
      label: "GitHub",
      icon: "Globe",
      iconTone: "muted",
      actions: [{ id: "close", icon: "X", label: "Close tab" }],
    });
    expect(list.items[1]).toMatchObject({ id: "b", label: "New tab" });
    expect(list.items[2]).toMatchObject({ id: "c", label: "loading.example", icon: "Loader" });
    expect(list.items.every((item) => item.description === undefined)).toBe(true);
  });

  it("shows a favicon except while loading or empty, and leaves it out without the feature", () => {
    const model = build();
    const list = model!.body[1];
    if (list.type !== "list") throw new Error("expected list");
    expect(list.items[0].favicon).toBe("https://github.com/wiredwp/rightplace");
    expect(list.items[1].favicon).toBeUndefined();
    expect(list.items[2].favicon).toBeUndefined();

    const noFavicon = build({ features: ALL_FEATURES.filter((feature) => feature !== "favicon") });
    const noFaviconList = noFavicon!.body[1];
    if (noFaviconList.type !== "list") throw new Error("expected list");
    expect(noFaviconList.items.every((item) => !("favicon" in item))).toBe(true);
  });

  it("sets reorderable only when the host lists listReorder", () => {
    const model = build();
    const list = model!.body[1];
    if (list.type !== "list") throw new Error("expected list");
    expect(list.reorderable).toBe(true);

    const noReorder = build({ features: ALL_FEATURES.filter((feature) => feature !== "listReorder") });
    const noReorderList = noReorder!.body[1];
    if (noReorderList.type !== "list") throw new Error("expected list");
    expect("reorderable" in noReorderList).toBe(false);
  });
  it("uses the comfortable look, a New tab row and hover cards when the host draws them", () => {
    const model = build({
      features: [...ALL_FEATURES, "densityComfortable", "listAddRow", "itemHoverCard"],
      viewIds: { a: "view-a" },
    });
    expect(model!.density).toBe("comfortable");
    const list = model!.body[1];
    if (list.type !== "list") throw new Error("expected list");
    expect(list.addRow).toEqual({ id: "newTab", label: "New tab", icon: "Plus" });
    expect(list.items[0].hoverCard).toEqual({
      title: "GitHub",
      text: "github.com/wiredwp/rightplace",
      browserView: "view-a",
    });
    expect(list.items[1].hoverCard).toBeUndefined();
    expect(list.items[2].hoverCard).toEqual({ title: "loading.example", text: "loading.example/page" });

    const older = build();
    expect(older!.density).toBeUndefined();
    const olderList = older!.body[1];
    if (olderList.type !== "list") throw new Error("expected list");
    expect(olderList.addRow).toBeUndefined();
  });
});

describe("buildBrowserSidebarModel: opened tabs and opening in a pane", () => {
  function items(model: ReturnType<typeof buildBrowserSidebarModel>) {
    const list = model!.body.find((block) => block.type === "list");
    return list && list.type === "list" ? list.items : [];
  }

  it("dims a tab whose website was not opened; an empty tab is not dimmed", () => {
    const rows = items(build({ openedIds: new Set(["a"]) }));
    expect(rows.find((row) => row.id === "a")?.muted).toBeUndefined();
    expect(rows.find((row) => row.id === "b")?.muted).toBeUndefined();
    expect(rows.find((row) => row.id === "c")?.muted).toBe(true);
  });

  it("dims nothing when the page does not say which tabs it opened", () => {
    expect(items(build()).some((row) => row.muted)).toBe(false);
  });

  it("asks the host to open this browser in the pane with the tab shown, when it can", () => {
    const rows = items(build({ features: [...ALL_FEATURES, "listOpenInPane", "listOpenInPanePage"] }));
    expect(rows.find((row) => row.id === "a")?.openInPane).toEqual({
      target: "page",
      seed: { tabId: "a", url: "https://github.com/wiredwp/rightplace" },
    });
    expect(rows.find((row) => row.id === "b")?.openInPane).toBeUndefined();
  });

  it("keeps the address-only request for a host that cannot open this browser again", () => {
    const rows = items(build({ features: [...ALL_FEATURES, "listOpenInPane"] }));
    expect(rows.find((row) => row.id === "a")?.openInPane).toEqual({
      seed: { url: "https://github.com/wiredwp/rightplace" },
    });
  });
});

describe("buildBrowserSidebarModel: kept pictures", () => {
  function card(features: string[], id: string) {
    const model = buildBrowserSidebarModel({
      features: [...ALL_FEATURES, ...features],
      tabs: [{ id: "a", url: "https://a.example/", title: "A" }],
      activeId: "a",
      active: { url: "https://a.example/", loading: false, canGoBack: false, canGoForward: false },
      loadingIds: new Set(),
    });
    const list = model!.body.find((block) => block.type === "list");
    return list && list.type === "list" ? list.items.find((row) => row.id === id)?.hoverCard : undefined;
  }

  it("names each tab's picture by its id when the host keeps pictures", () => {
    expect(card(["itemHoverCard", "itemHoverCardPicture"], "a")).toEqual({
      title: "A", text: "a.example", pictureKey: "a",
    });
  });

  it("leaves the picture unnamed for a host that does not keep pictures", () => {
    expect(card(["itemHoverCard"], "a")).toEqual({ title: "A", text: "a.example" });
  });
});
