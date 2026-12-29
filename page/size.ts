// How wide and how large a website is shown, to see it as on a phone or a tablet.

/**
 * `width`: CSS pixels the site is laid out for, null for as wide as there is room. `height`: null for as high as there is room.
 * `zoom`: percent, null for "Fit": the site's own size, or smaller in proportion where there is no room for it.
 */
export interface PageSize { width: number | null; height: number | null; zoom: number | null }

export const FULL: PageSize = { width: null, height: null, zoom: null };
export const WIDTH = { min: 240, max: 3840 };
export const HEIGHT = { min: 240, max: 4000 };
/** Beside and under a website that does not fill the page: room to take its edges and drag them. */
export const EDGE = 16;
export const ZOOMS = [50, 75, 90, 100, 110, 125] as const;
export const PRESETS = [
  { id: "full", label: "Full", width: null },
  { id: "desktop", label: "Desktop", width: 1440 },
  { id: "tablet", label: "Tablet", width: 768 },
  { id: "mobile", label: "Mobile", width: 390 },
] as const;

/** The person's own choice for a Browser. While the bar is closed, websites are shown full. */
export interface SizeChoice extends PageSize { open: boolean }
export const NO_CHOICE: SizeChoice = { open: false, ...FULL };

const whole = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

export function readSize(value: unknown): PageSize {
  const { width, height, zoom } = (value ?? {}) as Record<string, unknown>;
  const wide = whole(width, WIDTH.min, WIDTH.max);
  return { width: wide, height: wide === null ? null : whole(height, HEIGHT.min, HEIGHT.max), zoom: whole(zoom, 25, 500) };
}
export const readChoice = (value: unknown): SizeChoice => ({ open: (value as { open?: unknown } | null)?.open === true, ...readSize(value) });

/** A note left at `one` belongs to `other` too: a phone is a phone at 375 and at 414 pixels. */
export const near = (one: number | null, other: number | null) =>
  one === null || other === null ? one === other : Math.max(one, other) <= Math.min(one, other) * 1.12;

/** What a note keeps: nothing at full width, where it belongs to every width. */
export const noteView = (size: PageSize): { width: number; zoom: number | null } | null =>
  size.width === null ? null : { width: size.width, zoom: size.zoom };

export const zoomLabel = (zoom: number | null) => (zoom === null ? "Fit" : `${zoom}%`);
export const sizeLabel = (size: { width: number | null; zoom: number | null }) => `${size.width === null ? "Full" : size.width} · ${zoomLabel(size.zoom)}`;

export interface Laid {
  /** Where the site is on the page, in pixels of the screen from the page's upper left corner. */
  x: number;
  width: number;
  height: number;
  /** What RightPlace is asked for: 1 is the site's own size. */
  zoom: number;
  /** What the site is laid out for. */
  site: { width: number; height: number };
}

/** `size` in a page of `room` pixels. A site there is no room for is made smaller in proportion, never cut. */
export function layOut(size: PageSize, room: { width: number; height: number }, canZoom: boolean): Laid {
  const framed = size.width !== null;
  const free = { width: Math.max(0, Math.floor(room.width) - (framed ? 2 * EDGE : 0)), height: Math.max(0, Math.floor(room.height) - (framed ? EDGE : 0)) };
  if (free.width === 0 || free.height === 0) return { x: 0, width: 0, height: 0, zoom: 1, site: { width: 0, height: 0 } };
  const wanted = { width: size.width ?? free.width, height: size.height };
  let zoom = 1;
  if (canZoom) {
    const own = size.zoom === null ? 1 : size.zoom / 100;
    // At full width a zoom makes the site wider or narrower; elsewhere it has to fit.
    zoom = framed ? Math.max(0.25, Math.min(own, free.width / wanted.width, wanted.height === null ? own : free.height / wanted.height)) : own;
  }
  const width = framed ? Math.min(free.width, Math.round(wanted.width * zoom)) : free.width;
  const height = wanted.height === null ? free.height : Math.min(free.height, Math.round(wanted.height * zoom));
  // What was asked for, where it is what is shown: not a pixel more or less from rounding.
  const site = (pixels: number, asked: number | null) => (asked !== null && Math.abs(pixels - asked * zoom) < 1 ? asked : Math.round(pixels / zoom));
  return { x: Math.round((room.width - width) / 2), width, height, zoom, site: { width: site(width, size.width), height: site(height, wanted.height) } };
}

/** Which edge is dragged: to the left or to the right, and down. */
export interface Grip { side: -1 | 0 | 1; down: boolean }

const within = (value: number, { min, max }: { min: number; max: number }) => Math.min(Math.max(Math.round(value), min), max);

/** The size after an edge was dragged by `dx`, `dy`. The site stays in the middle, and as large as it was shown. */
export function dragged(size: PageSize, from: Laid, room: { width: number; height: number }, grip: Grip, dx: number, dy: number): PageSize {
  if (size.width === null) return size;
  const most = { width: Math.floor(room.width) - 2 * EDGE, height: Math.floor(room.height) - EDGE };
  const width = grip.side === 0 ? size.width : within(Math.min(from.width + 2 * grip.side * dx, most.width) / from.zoom, WIDTH);
  const height = grip.down ? within(Math.min(from.height + dy, most.height) / from.zoom, HEIGHT) : size.height;
  return { width, height, zoom: size.zoom === null && from.zoom === 1 ? null : Math.round(from.zoom * 100) };
}
