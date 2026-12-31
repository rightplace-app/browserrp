import { expect, it } from "vitest";
import type { NotePicture, PageNote, TakenPicture } from "../page/notes/api.js";
import { noteCard, withoutPictures, withoutSize } from "../page/notes/card.js";
import { pictureNote } from "../page/notes/NotePicture.js";

const small = "data:image/webp;base64,AAAA";
const look = { back: "#fff", text: "#000", quiet: "#666", line: "#ccc", accent: "#00f" };
const base = { draft: null, people: [], me: "ann", faces: new Map<string, string>(), canWrite: true, canPicture: true, alert: null, answered: 0, look };
const taken: TakenPicture = { file: "captures/note-1.webp", bytes: 10, width: 300, height: 200, preview: small };
const picture: NotePicture = { id: "p", width: 300, height: 200, preview: small };
const ann = { kind: "user" as const, accountId: "ann", name: "Ann" };
const note: PageNote = {
  id: "n", page: "https://a.example/", title: "", anchor: null, view: null, number: 1, body: "Too dark", picture, author: ann, createdAt: 1, editedAt: null, resolvedAt: null, resolvedBy: null, link: "",
  replies: [{ id: "r", body: "Now", picture: null, author: ann, createdAt: 2, editedAt: null }],
};

it("offers a screenshot, shows it with the text, and takes it back", () => {
  const empty = noteCard({ ...base, note: null });
  expect(empty.field?.tools).toEqual([{ id: "take", icon: "camera", label: "Take screenshot" }]);
  expect(empty.images).toBeUndefined();
  const full = noteCard({ ...base, note: null, taken });
  expect(full.images).toEqual([{ id: "taken", src: small, label: "Open the screenshot" }]);
  expect(full.field?.tools?.[0].id).toBe("untake");
  expect(noteCard({ ...base, note: null, canPicture: false }).field).not.toHaveProperty("tools");
});

it("shows a note's own picture, and is a card an older RightPlace takes without them", () => {
  const card = noteCard({ ...base, note });
  expect(card.entries?.map((one) => one.images?.length ?? 0)).toEqual([1, 0]);
  const plain = JSON.parse(JSON.stringify(withoutPictures(noteCard({ ...base, note, taken }))));
  expect(JSON.stringify(plain)).not.toMatch(/image|camera|tools/);
  expect(plain.entries).toHaveLength(2);
  expect(plain.field.placeholder).toBe("Reply");
});

it("says how far the original is", () => {
  const file = "captures/a.webp";
  expect(pictureNote({ state: "coming", file, bytesDone: 5, bytesTotal: 20 })).toBe("Getting the original, 25%");
  expect(pictureNote({ state: "waiting", file })).toMatch(/other computer/);
  expect(pictureNote({ state: "failed", file, reason: "Sync is off for this Browser on this computer." })).toMatch(/Sync is off/);
  expect(pictureNote({ state: "here", file })).toBeNull();
});

it("keeps the hint out of the row of buttons, and gives the size everybody has", () => {
  const people = [{ accountId: "ann", name: "Ann", me: true }, { accountId: "ben", name: "Ben", me: false }];
  const card = noteCard({ ...base, people, note: null, size: { width: 420, height: null } });
  expect(card.lines).toEqual(["Everybody who uses this Browser can read it."]);
  expect(card.field).not.toHaveProperty("hint");
  expect(card.size).toEqual({ width: 420, height: null });
  expect(noteCard({ ...base, note }).size).toEqual({ width: null, height: null });
  expect(card.drafts).toBe(true);
  expect(Object.keys(withoutSize(card))).not.toEqual(expect.arrayContaining(["size"]));
  expect(withoutSize(card)).not.toHaveProperty("drafts");
});
