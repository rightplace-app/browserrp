import { describe, expect, it } from "vitest";
import { problemOf, TOO_OLD, type Bookmark } from "../page/library/api.js";
import { readFromBrowser, readFromLibrary } from "../page/library/link.js";
import { bookmarkOf, byDay, folderPaths, loginRows, stepTo, treeRows } from "../page/library/lists.js";

const row = (id: string, parentId = "", kind: Bookmark["kind"] = "link"): Bookmark => ({ id, kind, title: id.toUpperCase(), url: kind === "link" ? `https://${id}.example/` : "", parentId, position: 1, addedAt: 1 });
const items = [row("work", "", "folder"), row("a"), row("b"), row("clients", "work", "folder"), row("c", "clients")];

describe("the bookmark tree", () => {
  it("shows what is in open folders, and every match of a search wherever it is", () => {
    expect(treeRows(items, new Set(), "").map((one) => one.item.id)).toEqual(["work", "a", "b"]);
    expect(treeRows(items, new Set(["work", "clients"]), "").map((one) => [one.item.id, one.depth])).toEqual([["work", 0], ["clients", 1], ["c", 2], ["a", 0], ["b", 0]]);
    expect(treeRows(items, new Set(), "c.example").map((one) => one.item.id)).toEqual(["c"]);
    expect(treeRows(items, new Set(), "a nothing")).toEqual([]);
  });
  it("offers folders by their way down, never the folder itself or one in it", () => {
    expect(folderPaths(items).map((one) => one.path)).toEqual(["WORK", "WORK / CLIENTS"]);
    expect(folderPaths(items, "work")).toEqual([]);
  });
  it("steps among siblings and stops at the ends", () => {
    expect(stepTo(items, items[0], -1)).toBeNull();
    expect(stepTo(items, items[1], -1)).toBe("work");
    expect(stepTo(items, items[0], 1)).toBe("b");
    expect(stepTo(items, items[1], 1)).toBeUndefined();
    expect(stepTo(items, items[2], 1)).toBeNull();
  });
  it("knows a page again without its fragment and last slash", () => {
    expect(bookmarkOf(items, "https://a.example#part")?.id).toBe("a");
    expect(bookmarkOf(items, "https://a.example/other")).toBeNull();
    expect(bookmarkOf(items, "")).toBeNull();
  });
});

it("puts visits under the person's own days", () => {
  const now = new Date(2026, 11, 31, 9);
  const at = (day: number, hour: number) => ({ id: day * 100 + hour, url: "https://a.example/", title: "", visitedAt: new Date(2026, 11, day, hour).toISOString() });
  expect(byDay([at(31, 8), at(31, 1), at(30, 23), at(12, 5)], now).map((day) => [day.label, day.visits.length])).toEqual([["Today", 2], ["Yesterday", 1], [expect.stringContaining("12"), 1]]);
});

it("sorts logins by site and finds a user name only where there is one", () => {
  const logins = [{ id: "1", origin: "https://www.zoo.example", user: "me" }, { id: "2", origin: "http://bar.example", user: null }, { id: "3", origin: "https://bar.example", user: "ann" }];
  expect(loginRows(logins, "").map((one) => one.id)).toEqual(["2", "3", "1"]);
  expect(loginRows(logins, "ann").map((one) => one.id)).toEqual(["3"]);
});

describe("what the widget and a Browser page hear from each other", () => {
  it("opens web addresses only, and only in the page that is meant", () => {
    expect(readFromLibrary({ kind: "open", to: "me", url: "https://a.example/", newTab: true }, "me")).toEqual({ kind: "open", to: "me", url: "https://a.example/", newTab: true });
    expect(readFromLibrary({ kind: "open", to: "me", url: "javascript:alert(1)" }, "me")).toBeNull();
    expect(readFromLibrary({ kind: "open", to: "other", url: "https://a.example/" }, "me")).toBeNull();
    expect(readFromLibrary(null, "me")).toBeNull();
  });
  it("reads what is shown", () => {
    expect(readFromBrowser({ kind: "here", from: "p", url: null, title: "New" })).toEqual({ kind: "here", from: "p", url: null, title: "New" });
    expect(readFromBrowser({ kind: "here", url: "https://a.example/" })).toBeNull();
  });
});

it("says what went wrong in words, and nothing when the person stopped it", () => {
  expect(problemOf(new Error("login_auth_cancelled"))).toBeNull();
  expect(problemOf("bookmark_address")).toMatch(/web addresses/);
  expect(problemOf("Command cmd_browser_bookmarks_list not found")).toBe(TOO_OLD);
  expect(problemOf("Unknown method: browserView.bookmarks.list")).toBe(TOO_OLD);
});
