import { describe, expect, it } from "vitest";
import { popupPlace } from "../page/notes/popupPlace.js";
import { FULL, layOut, NO_CHOICE, noteView, readChoice, sizeLabel } from "../page/size.js";

describe("how wide a website is shown", () => {
  it("lays it out for the asked width and never cuts it", () => {
    expect(layOut(FULL, 900, true)).toEqual({ width: 900, zoom: 1, site: 900 });
    expect(layOut({ width: 390, zoom: null }, 900, true)).toEqual({ width: 390, zoom: 1, site: 390 });
    // A desktop in 900 pixels is made smaller, also when more was asked for.
    expect(layOut({ width: 1440, zoom: null }, 900, true)).toEqual({ width: 900, zoom: 0.625, site: 1440 });
    expect(layOut({ width: 1440, zoom: 125 }, 900, true).site).toBe(1440);
    expect(layOut({ width: 390, zoom: 125 }, 900, true)).toEqual({ width: 488, zoom: 1.25, site: 390 });
    expect(layOut({ width: null, zoom: 50 }, 900, true)).toEqual({ width: 900, zoom: 0.5, site: 1800 });
    expect(layOut({ width: 390, zoom: null }, 0, true).width).toBe(0);
  });
  it("only narrows it where RightPlace cannot zoom", () => {
    expect(layOut({ width: 390, zoom: 125 }, 900, false)).toEqual({ width: 390, zoom: 1, site: 390 });
    expect(layOut({ width: 1440, zoom: null }, 900, false)).toEqual({ width: 900, zoom: 1, site: 900 });
  });
  it("reads a stored choice, and a note keeps a width alone", () => {
    expect(readChoice({ open: true, width: 390, zoom: 110 })).toEqual({ open: true, width: 390, zoom: 110 });
    for (const wrong of [null, "x", { open: 1, width: 7, zoom: "9" }]) expect(readChoice(wrong)).toEqual(NO_CHOICE);
    expect([noteView(FULL), noteView({ width: null, zoom: 50 }), noteView({ width: 390, zoom: null })]).toEqual([null, null, { width: 390, zoom: null }]);
    expect([sizeLabel({ width: 390, zoom: 100 }), sizeLabel({ width: 1440, zoom: null })]).toEqual(["390 · 100%", "1440 · Fit"]);
  });
});

describe("where a note's window stands", () => {
  const room = { x: 0, y: 40, width: 900, height: 600 };
  const own = { width: 300, height: 200 };
  const pin = (x: number, y: number) => ({ x, y, width: 26, height: 26 });
  it("is beside its pin, on the side that has room, and inside the page", () => {
    expect(popupPlace(room, room, pin(100, 50), own)).toEqual({ x: 136, y: 90 });
    expect(popupPlace(room, room, pin(800, 50), own)).toEqual({ x: 490, y: 90 });
    expect(popupPlace(room, room, pin(100, 590), own).y).toBe(432);
    // Beside a phone's width there is room next to the website.
    expect(popupPlace(room, { x: 255, y: 40, width: 390, height: 600 }, pin(200, 0), own)).toEqual({ x: 491, y: 48 });
    expect(popupPlace({ ...room, width: 340 }, { ...room, width: 340 }, pin(160, 10), own).x).toBe(32);
  });
  it("is in the corner of the website while nobody says where the pin is", () => {
    expect(popupPlace(room, { x: 255, y: 40, width: 390, height: 600 }, null, own)).toEqual({ x: 337, y: 48 });
  });
});
