import { describe, expect, it } from "vitest";
import { movedAside, popupPlace, roomBeside, standsOutside } from "../page/notes/popupPlace.js";
import { deviceOf, DEVICES } from "../page/devices.js";
import { commandOf, pressed } from "../page/keys.js";
import { dragged, FULL, layOut, mostZoom, near, nextZoom, NO_CHOICE, noteView, readChoice, sizeLabel, type PageSize } from "../page/size.js";

const room = { width: 932, height: 616 };
const size = (width: number | null, zoom: number | null = null, height: number | null = null): PageSize => ({ width, height, zoom });

describe("how a website is shown", () => {
  it("fills the page, or is laid out for the asked width with room to take its edges", () => {
    expect(layOut(FULL, room, true)).toEqual({ x: 0, y: 0, width: 932, height: 616, zoom: 1, site: { width: 932, height: 616 } });
    expect(layOut(size(390), room, true)).toEqual({ x: 271, y: 16, width: 390, height: 584, zoom: 1, site: { width: 390, height: 584 } });
    expect(layOut(size(null, 50), room, true)).toMatchObject({ width: 932, zoom: 0.5, site: { width: 1864, height: 1232 } });
    expect(layOut(size(390), { width: 0, height: 0 }, true).width).toBe(0);
  });
  it("stands in the middle, from side to side and from top to bottom", () => {
    expect(layOut(size(500, null, 300), room, true)).toMatchObject({ x: 216, y: 158, width: 500, height: 300 });
    expect(layOut(size(500, 50, 300), room, true)).toMatchObject({ x: 341, y: 233, width: 250, height: 150 });
  });
  it("makes a desktop smaller in proportion, however little room there is, and never cuts it", () => {
    expect(layOut(size(1440), room, true)).toEqual({ x: 16, y: 16, width: 900, height: 584, zoom: 0.625, site: { width: 1440, height: 934 } });
    expect(layOut(size(1440, 125), room, true).site.width).toBe(1440);
    // The height counts too: the whole of it is seen.
    const tall = layOut(size(768, null, 1200), room, true);
    expect(tall).toMatchObject({ y: 16, height: 584, site: { width: 768, height: 1200 } });
    expect(tall.zoom).toBeCloseTo(584 / 1200, 5);
    expect(layOut(size(390, 125), room, true)).toMatchObject({ width: 488, zoom: 1.25, site: { width: 390, height: 467 } });
  });
  it("only narrows it where RightPlace cannot zoom", () => {
    expect(layOut(size(390, 125), room, false)).toMatchObject({ width: 390, zoom: 1, site: { width: 390 } });
    expect(layOut(size(1440), room, false)).toMatchObject({ width: 900, zoom: 1, site: { width: 900 } });
  });
  it("is dragged at its edges: the middle stays, and what is seen does not jump", () => {
    const phone = layOut(size(390), room, true);
    expect(dragged(size(390), phone, room, { side: 1, end: 0 }, 50, 9)).toEqual(size(490));
    expect(dragged(size(390), phone, room, { side: -1, end: 0 }, 50, 0)).toEqual(size(290));
    expect(dragged(size(390), phone, room, { side: 0, end: 1 }, 40, -100)).toEqual(size(390, null, 384));
    expect(dragged(size(390), phone, room, { side: 0, end: -1 }, 0, 100)).toEqual(size(390, null, 384));
    expect(dragged(size(390), phone, room, { side: 1, end: 1 }, 900, 900)).toEqual(size(900, null, 584));
    expect(dragged(size(390), phone, room, { side: -1, end: 0 }, 900, 0).width).toBe(240);
    // A desktop that is shown smaller keeps its zoom while it is made narrower.
    const desktop = layOut(size(1440), room, true);
    const next = dragged(size(1440), desktop, room, { side: 1, end: 0 }, -150, 0);
    expect(next).toEqual(size(960, 63));
    expect(Math.abs(layOut(next, room, true).width - 600)).toBeLessThan(6);
    expect(dragged(FULL, layOut(FULL, room, true), room, { side: 1, end: 1 }, 9, 9)).toBe(FULL);
  });
  it("offers devices whose size it takes, each once, and says which one is shown", () => {
    const all = Object.values(DEVICES).flat();
    expect(new Set(all.map((one) => `${one.width}x${one.height}`)).size).toBe(all.length);
    for (const one of all) expect(readChoice({ open: true, width: one.width, height: one.height, zoom: null })).toMatchObject({ width: one.width, height: one.height });
    for (const list of Object.values(DEVICES)) expect(list.map((one) => one.width)).toEqual(list.map((one) => one.width).sort((a, b) => a - b));
    expect([deviceOf(size(402, null, 874))?.kind, deviceOf(size(1920, 50, 1080))?.device.name, deviceOf(size(402)), deviceOf(FULL)]).toEqual(["mobile", "Full HD", null, null]);
  });
  it("steps through the zooms of a browser, and never past what is seen whole", () => {
    expect([nextZoom(100, 1, 500), nextZoom(100, -1, 500), nextZoom(63, 1, 500), nextZoom(63, -1, 500), nextZoom(25, -1, 500), nextZoom(500, 1, 500)]).toEqual([110, 90, 67, 50, null, null]);
    expect([mostZoom(FULL, room), mostZoom(size(1440), room), mostZoom(size(390, null, 1168), room), mostZoom(size(3840), { width: 300, height: 300 })]).toEqual([500, 62, 50, 25]);
    expect([nextZoom(50, 1, 62), nextZoom(62, 1, 62), nextZoom(63, 1, 62), nextZoom(62, -1, 62)]).toEqual([62, null, null, 50]);
  });
  it("reads a stored choice, and a note keeps the width, the height and the zoom", () => {
    expect(readChoice({ open: true, width: 390, height: 700, zoom: 110 })).toEqual({ open: true, width: 390, height: 700, zoom: 110 });
    for (const wrong of [null, "x", { open: 1, width: 7, height: 700, zoom: "9" }]) expect(readChoice(wrong)).toEqual(NO_CHOICE);
    expect([noteView(FULL), noteView(size(null, 50)), noteView(size(390, null, 700)), noteView(size(390, 68), 1253), noteView(size(390, 25), 4800)])
      .toEqual([null, null, { width: 390, height: 700, zoom: null }, { width: 390, height: 1253, zoom: 68 }, { width: 390, height: null, zoom: 25 }]);
    expect([sizeLabel({ width: 390, zoom: 100 }), sizeLabel({ width: 1440, height: 900, zoom: null })]).toEqual(["390 · 100%", "1440 × 900 · Fit"]);
    expect([near(390, 414), near(390, 768), near(null, 390), near(null, null)]).toEqual([true, false, false, true]);
  });
});

it("a note without a number on the page is shown in the corner of the website", () => {
  const page = { x: 0, y: 40, width: 900, height: 600 };
  expect(popupPlace(page, page, { width: 300 })).toEqual({ x: 592, y: 48, width: 300, side: null });
  expect(popupPlace({ ...page, width: 310 }, { ...page, width: 310 }, { width: 300 })).toMatchObject({ x: 8, width: 294 });
});

it("a note stands on the website, and outside where that is too narrow for it", () => {
  expect([standsOutside(900, false), standsOutside(390, false), standsOutside(379, false)]).toEqual([false, false, true]);
  // While an edge is dragged it does not jump to and fro.
  expect([standsOutside(400, true), standsOutside(420, true)]).toEqual([true, false]);
  const page = { x: 0, y: 40, width: 1000, height: 600 };
  const site = { x: 380, y: 40, width: 240, height: 600 };
  expect(popupPlace(page, site, { width: 340, height: 200 }, 0.5)).toEqual({ x: 638, y: 300, width: 340, side: "right" });
  expect(popupPlace(page, site, { width: 340, height: 500 }, 0.9).y).toBe(132);
  // The website moves aside only as far as the note needs, and not where that would not help.
  expect([movedAside(228, 240, 696, roomBeside(340)), movedAside(228, 240, 696, 0), movedAside(100, 240, 440, roomBeside(340)), movedAside(228, 240, 696, roomBeside(900))]).toEqual([90, 228, 100, 18]);
  expect(popupPlace({ ...page, width: 696 }, { ...site, x: 90 }, { width: 340 })).toMatchObject({ x: 348, width: 340, side: "right" });
  expect(popupPlace(page, { ...site, x: 600 }, { width: 340 })).toMatchObject({ x: 242, side: "left" });
  // As wide as there is room, whatever it was dragged to; and over the website where there is none beside it.
  expect(popupPlace(page, site, { width: 800 }).width).toBe(354);
  expect(popupPlace({ ...page, width: 300 }, { ...site, x: 30 }, { width: 340 })).toMatchObject({ x: 8, width: 284, side: null });
});

describe("the keys of a browser", () => {
  const key = (key: string, code: string, shiftKey = false, more = {}) => pressed({ key, code, shiftKey, metaKey: true, ctrlKey: false, altKey: false, ...more });
  it("are the same in every language and on the number pad", () => {
    expect([key("ㄹ", "KeyR"), key("+", "Equal", true), key("=", "Equal"), key("+", "NumpadAdd"), key("{", "BracketLeft", true)])
      .toEqual([{ key: "r", shift: false }, { key: "=", shift: true }, { key: "=", shift: false }, { key: "=", shift: false }, { key: "[", shift: true }]);
    expect([key("r", "KeyR", false, { metaKey: false }), key("r", "KeyR", false, { altKey: true }), key("Enter", "Enter")]).toEqual([null, null, null]);
  });
  it("do what they do elsewhere, and leave the rest to the app", () => {
    const of = (key: string, shift = false, alt = false) => commandOf({ key, shift, alt });
    expect(of("r", true)).toEqual({ do: "reload-fresh" });
    expect([of("p", true), of("p", false, true)]).toEqual([{ do: "print" }, { do: "print" }]);
    // Quick navigation, and a letter of the keyboard's own.
    expect([of("p"), of("l", false, true)]).toEqual([null, null]);
    expect(of("Escape")).toEqual({ do: "stop-loading" });
    expect([of("="), of("=", true), of("-"), of("0")]).toEqual([{ do: "zoom", by: 1 }, { do: "zoom", by: 1 }, { do: "zoom", by: -1 }, { do: "zoom-fit" }]);
    expect([of("["), of("[", true), of("]", true)]).toEqual([{ do: "back" }, { do: "step", by: -1 }, { do: "step", by: 1 }]);
    expect([of("t", true), of("r", true), of("."), of("y"), of("9")]).toEqual([{ do: "reopen" }, { do: "reload-fresh" }, { do: "stop" }, { do: "history" }, { do: "tab", at: 9 }]);
    expect([of("t"), of("w"), of("k"), of("a"), of("z", true), of(",")]).toEqual([null, null, null, null, null, null]);
  });
});

it("finds in the website with F, and goes on with G", () => {
  expect(commandOf({ key: "f", shift: false })).toEqual({ do: "find" });
  expect(commandOf({ key: "f", shift: true })).toBeNull();
  expect([commandOf({ key: "g", shift: false }), commandOf({ key: "g", shift: true })]).toEqual([{ do: "find-step", by: 1 }, { do: "find-step", by: -1 }]);
});
