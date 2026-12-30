import { describe, expect, it } from "vitest";
import type { PageNote } from "../page/notes/api.js";
import { aboutOf } from "../page/notes/api.js";
import { EVERY_FORM, handedNote, NOTE_TYPE } from "../page/notes/handed.js";
import { readFromPage, readFromWidget } from "../page/notes/link.js";
import { asked, choices, pieces, preview, sentReply, stored, tokenFor } from "../page/notes/noteText.js";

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
    expect(pieces("[x](https://desk.example/)")).toEqual([{ text: "[x](" }, { link: "https://desk.example/" }, { text: ")" }]);
  });
  it("keeps what became of a sent note as a link by its name", () => {
    const reply = sentReply("Created Fix [the]\n title", "rightplace://app/resource/b1?item=task:t1")!;
    expect(reply).toBe("[Created Fix \\[the\\] title](https://rightplace.app/open#/resource/b1?item=task:t1)");
    expect(pieces(reply)).toEqual([{ place: "Created Fix [the] title", link: "https://rightplace.app/open#/resource/b1?item=task:t1" }]);
    expect(preview(`${reply} ok`)).toBe("Created Fix [the] title ok");
    expect(pieces(sentReply("", "rightplace://app/resource/b1")!)).toEqual([{ place: "Sent", link: "https://rightplace.app/open#/resource/b1" }]);
    for (const open of [undefined, "https://desk.example/", "rightplace://app/a b", "rightplace://app/a)(b"]) expect(sentReply("Created", open)).toBeNull();
  });
});

describe("rows from another computer", () => {
  it("are told by the view they arrived in", () => {
    expect(readFromPage({ kind: "arrived", from: "v" })).toEqual({ kind: "arrived", from: "v" });
    expect(readFromPage({ kind: "arrived" })).toBeNull();
  });
});

describe("what the page and the widget tell each other", () => {
  it("reads what fits", () => {
    expect(readFromPage({ kind: "here", from: "v", resourceId: "r", url: "https://a/", title: "A", marks: true, canWrite: true, people: [{ accountId: "b", name: "Ben" }, { name: 3 }] }))
      .toEqual({ kind: "here", from: "v", resourceId: "r", url: "https://a/", title: "A", icon: null, marks: true, areas: false, size: { width: null, height: null, zoom: null }, canWrite: true, people: [{ accountId: "b", name: "Ben", me: false }] });
    expect(readFromPage({ kind: "here", from: "v", resourceId: "r", url: "https://a/", title: "A", size: { width: 390, zoom: "big" } })).toMatchObject({ size: { width: 390, height: null, zoom: null } });
    expect(readFromWidget({ kind: "show", to: "v", id: "n", url: "https://a/" }, "v")).toEqual({ kind: "show", to: "v", id: "n", url: "https://a/" });
    expect(readFromWidget({ kind: "hot", to: "v", id: null }, "v")).toEqual({ kind: "hot", to: "v", id: null });
  });
  it("leaves the rest", () => {
    for (const wrong of [null, 1, {}, { kind: "here", from: "v" }, { kind: "open", from: "v" }]) expect(readFromPage(wrong)).toBeNull();
    expect(readFromWidget({ kind: "pick", to: "other" }, "v")).toBeNull();
    expect(readFromWidget({ kind: "show", to: "v", id: "n", url: "javascript:alert(1)" }, "v")).toBeNull();
  });
});

describe("a note handed to another Applet", () => {
  const note: PageNote = {
    id: "n1", page: "https://desk.example/chairs", title: "Chairs [new]", anchor: { path: "#buy", text: "Buy  now", tag: "a", x: 0, y: 0 }, view: null, number: 2,
    body: "[@Ben](mention:user/ben) is this the price?", author: { kind: "user", accountId: "ann", name: "Ann" }, createdAt: 1, editedAt: null, resolvedAt: null, resolvedBy: null, replies: [],
    link: "https://rightplace.app/open#/resource/b?item=note:n1",
  };
  it("goes as a note, as Markdown with a way back, or as the page's address", () => {
    const { items, resourceId, title } = handedNote(note, "b", { types: [], markdown: true });
    expect([resourceId, title, items[0].type]).toEqual(["b", "Chairs [new]", NOTE_TYPE]);
    expect(items[0].value).toEqual({ resourceId: "b", noteId: "n1", link: note.link, page: note.page, title: "Chairs [new]", text: "@Ben is this the price?" });
    expect(items[0].markdown).toBe(`> Buy now\n\n@Ben is this the price?\n\n[Note 2 on Chairs \\[new\\]](${note.link}) · [${note.page}](${note.page})`);
    expect(handedNote(note, "b", { types: ["@rightplace/core:url"], markdown: false }).items.map((one) => one.value)).toEqual([note.page]);
    expect(handedNote(note, "b", { types: ["@rightplace/core:text"], markdown: false }).items).toEqual([]);
  });

  it("sends only a real small picture between page and widget", () => {
    const face = (picture: unknown) => readFromPage({ kind: "face", from: "p", who: "ann", picture });
    expect(face("data:image/png;base64,aGk=")).toEqual({ kind: "face", from: "p", who: "ann", picture: "data:image/png;base64,aGk=" });
    expect([face("https://x.example/me.png"), face("data:text/html;base64,aGk="), face(`data:image/png;base64,${"a".repeat(40_000)}`)]).toEqual([null, null, null]);
  });
});

it("names a drawn area as one, not by the words of the part it lies in", () => {
  const part = { path: "body", text: "All the words of the page", tag: "body", x: 0, y: 0 };
  expect([aboutOf(part), aboutOf({ ...part, width: 0.5, height: 0.1 }), aboutOf(null)]).toEqual(["All the words of the page", "An area of the page", ""]);
});
