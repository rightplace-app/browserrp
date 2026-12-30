import { describe, expect, it } from "vitest";
import { EVERY_FORM } from "../page/notes/handed.js";
import { isForNote, noteMenu, registeredActions } from "../page/notes/noteMenu.js";

const sdkOf = (dataTypes: unknown) => ({ dataTypes }) as never;
const run = async () => ({ state: "cancelled" });
const nothing = () => {};
const base = { actions: [], resolved: false, canWrite: true, onRun: nothing, onResolve: nothing, onDelete: nothing };
const labels = (items: { label: string; separator?: boolean }[]) => items.map((one) => (one.separator ? "-" : one.label));

describe("the menu of a note", () => {
  it("has what other Applets registered first, then the note's own", () => {
    const action = { id: "@acme/list#add", label: "Add to list" };
    const ran: unknown[] = [];
    const items = noteMenu({ ...base, actions: [action], onSend: nothing, onRun: (one) => ran.push(one) });
    expect(labels(items)).toEqual(["Add to list", "Send to…", "-", "Resolve", "Delete note"]);
    items[0].onAction();
    expect(ran).toEqual([action]);
    expect(labels(noteMenu({ ...base, resolved: true }))).toEqual(["Open again", "Delete note"]);
    expect(labels(noteMenu({ ...base, canWrite: false, onSend: nothing }))).toEqual(["Send to…"]);
    expect(noteMenu({ ...base, canWrite: false })).toEqual([]);
  });

  it("asks for the registered actions each time, and does without them", async () => {
    const wants: unknown[] = [];
    let there = [{ id: "a#b", label: "Add" }, { id: 3, label: "Wrong" }, { id: "a#c", label: " " }];
    const sdk = sdkOf({ run, actions: async (asked: unknown) => { wants.push(asked); return there; } });
    expect(await registeredActions(sdk)).toEqual([{ id: "a#b", label: "Add" }]);
    there = [];
    expect(await registeredActions(sdk)).toEqual([]);
    expect(wants).toEqual([EVERY_FORM, EVERY_FORM]);
    for (const older of [undefined, {}, { actions: async () => there }, { run, actions: async () => { throw new Error("refused"); } }, { run, actions: () => { throw new Error("refused"); } }, { run, actions: () => new Promise(() => {}) }]) {
      expect(await registeredActions(sdkOf(older))).toEqual([]);
    }
  });

  it("leaves fields, links and selected text to their own menu", () => {
    const on = (found: boolean) => ({ closest: () => (found ? {} : null) }) as never;
    expect([isForNote(on(false), ""), isForNote(on(true), ""), isForNote(on(false), "words"), isForNote(null, " ")]).toEqual([true, false, false, true]);
  });
});
