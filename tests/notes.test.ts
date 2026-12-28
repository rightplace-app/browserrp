import { describe, expect, it } from "vitest";
import { readFromPage, readFromWidget } from "../page/notes/link.js";
import { asked, choices, pieces, preview, stored, tokenFor } from "../page/notes/noteText.js";

const people = [{ accountId: "me", name: "Ann Lee", me: true }, { accountId: "b1", name: "Ben Ray", me: false }, { accountId: "b2", name: "Ben Ray", me: false }, { accountId: "k", name: "김민수", me: false }];

describe("a note's text", () => {
  it("offers people while a name is typed, not the writer and not in an address", () => {
    expect(asked("Hello @be")).toEqual({ query: "be", from: 6 });
    expect(asked("ann@desk")).toBeNull();
    expect(choices(people, "ra").map((one) => one.accountId)).toEqual(["b1", "b2"]);
    expect(choices(people, "김")).toHaveLength(1);
    expect(choices(people, "ann")).toEqual([]);
  });
  it("keeps two people with one name apart, through storing and drawing", () => {
    const first = { token: tokenFor(people[1], []), accountId: "b1" };
    const second = { token: tokenFor(people[2], [first]), accountId: "b2" };
    const body = stored("@Ben Ray and @Ben Ray (2), see https://desk.example/a.", [first, second]);
    expect(body).toBe("[@Ben Ray](mention:user/b1) and [@Ben Ray (2)](mention:user/b2), see https://desk.example/a.");
    expect(pieces(body)).toEqual([
      { mention: "@Ben Ray", accountId: "b1" }, { text: " and " }, { mention: "@Ben Ray (2)", accountId: "b2" },
      { text: ", see " }, { link: "https://desk.example/a" }, { text: "." },
    ]);
    expect(preview(body)).toBe("@Ben Ray and @Ben Ray (2), see https://desk.example/a.");
  });
  it("takes nothing else for a link", () => {
    expect(pieces("[x](javascript:alert(1)) <b>")).toEqual([{ text: "[x](javascript:alert(1)) <b>" }]);
  });
});

describe("what the page and the widget tell each other", () => {
  const anchor = { path: "#a", text: "A", tag: "p", x: 0, y: 1 };
  it("reads what fits", () => {
    expect(readFromPage({ kind: "here", from: "v", resourceId: "r", url: "https://a/", title: "A", marks: true, canWrite: true, people: [{ accountId: "b", name: "Ben" }, { name: 3 }] }))
      .toEqual({ kind: "here", from: "v", resourceId: "r", url: "https://a/", title: "A", marks: true, canWrite: true, people: [{ accountId: "b", name: "Ben", me: false }] });
    expect(readFromWidget({ kind: "pins", to: "v", url: "https://a/", pins: [{ id: "n", anchor, label: "1" }, { id: "x", anchor: { ...anchor, x: 9 }, label: "2" }], hot: null }, "v"))
      .toEqual({ kind: "pins", to: "v", url: "https://a/", pins: [{ id: "n", anchor, label: "1" }], hot: null });
  });
  it("leaves the rest", () => {
    for (const wrong of [null, 1, {}, { kind: "here", from: "v" }, { kind: "open", from: "v" }]) expect(readFromPage(wrong)).toBeNull();
    expect(readFromWidget({ kind: "pick", to: "other" }, "v")).toBeNull();
    expect(readFromWidget({ kind: "go", to: "v", url: "javascript:alert(1)" }, "v")).toBeNull();
  });
});
