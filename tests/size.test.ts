import { describe, expect, it } from "vitest";
import { popupPlace } from "../page/notes/popupPlace.js";
import { dragged, FULL, layOut, near, NO_CHOICE, noteView, readChoice, sizeLabel, type PageSize } from "../page/size.js";

const room = { width: 932, height: 616 };
const size = (width: number | null, zoom: number | null = null, height: number | null = null): PageSize => ({ width, height, zoom });

describe("how a website is shown", () => {
  it("fills the page, or is laid out for the asked width with room to take its edges", () => {
    expect(layOut(FULL, room, true)).toEqual({ x: 0, width: 932, height: 616, zoom: 1, site: { width: 932, height: 616 } });
    expect(layOut(size(390), room, true)).toEqual({ x: 271, width: 390, height: 600, zoom: 1, site: { width: 390, height: 600 } });
    expect(layOut(size(null, 50), room, true)).toMatchObject({ width: 932, zoom: 0.5, site: { width: 1864, height: 1232 } });
    expect(layOut(size(390), { width: 0, height: 0 }, true).width).toBe(0);
  });
  it("makes a desktop smaller in proportion, however little room there is, and never cuts it", () => {
    expect(layOut(size(1440), room, true)).toEqual({ x: 16, width: 900, height: 600, zoom: 0.625, site: { width: 1440, height: 960 } });
    expect(layOut(size(1440, 125), room, true).site.width).toBe(1440);
    // The height counts too: the whole of it is seen.
    const tall = layOut(size(768, null, 1200), room, true);
    expect(tall).toEqual({ x: 274, width: 384, height: 600, zoom: 0.5, site: { width: 768, height: 1200 } });
    expect(layOut(size(390, 125), room, true)).toMatchObject({ width: 488, zoom: 1.25, site: { width: 390, height: 480 } });
  });
  it("only narrows it where RightPlace cannot zoom", () => {
    expect(layOut(size(390, 125), room, false)).toMatchObject({ width: 390, zoom: 1, site: { width: 390 } });
    expect(layOut(size(1440), room, false)).toMatchObject({ width: 900, zoom: 1, site: { width: 900 } });
  });
  it("is dragged at its edges: the middle stays, and what is seen does not jump", () => {
    const phone = layOut(size(390), room, true);
    expect(dragged(size(390), phone, room, { side: 1, down: false }, 50, 9)).toEqual(size(490));
    expect(dragged(size(390), phone, room, { side: -1, down: false }, 50, 0)).toEqual(size(290));
    expect(dragged(size(390), phone, room, { side: 0, down: true }, 40, -100)).toEqual(size(390, null, 500));
    expect(dragged(size(390), phone, room, { side: 1, down: true }, 900, 900)).toEqual(size(900, null, 600));
    expect(dragged(size(390), phone, room, { side: -1, down: false }, 900, 0).width).toBe(240);
    // A desktop that is shown smaller keeps its zoom while it is made narrower.
    const desktop = layOut(size(1440), room, true);
    const next = dragged(size(1440), desktop, room, { side: 1, down: false }, -150, 0);
    expect(next).toEqual(size(960, 63));
    expect(Math.abs(layOut(next, room, true).width - 600)).toBeLessThan(6);
    expect(dragged(FULL, layOut(FULL, room, true), room, { side: 1, down: true }, 9, 9)).toBe(FULL);
  });
  it("reads a stored choice, and a note keeps a width and a zoom alone", () => {
    expect(readChoice({ open: true, width: 390, height: 700, zoom: 110 })).toEqual({ open: true, width: 390, height: 700, zoom: 110 });
    for (const wrong of [null, "x", { open: 1, width: 7, height: 700, zoom: "9" }]) expect(readChoice(wrong)).toEqual(NO_CHOICE);
    expect([noteView(FULL), noteView(size(null, 50)), noteView(size(390, null, 700))]).toEqual([null, null, { width: 390, zoom: null }]);
    expect([sizeLabel({ width: 390, zoom: 100 }), sizeLabel({ width: 1440, zoom: null })]).toEqual(["390 · 100%", "1440 · Fit"]);
    expect([near(390, 414), near(390, 768), near(null, 390), near(null, null)]).toEqual([true, false, false, true]);
  });
});

it("a note without a number on the page is shown in the corner of the website", () => {
  const page = { x: 0, y: 40, width: 900, height: 600 };
  expect(popupPlace(page, { ...page, x: 255, width: 390 }, { width: 300 })).toEqual({ x: 337, y: 48 });
  expect(popupPlace({ ...page, width: 310 }, { ...page, width: 310 }, { width: 300 }).x).toBe(8);
});
