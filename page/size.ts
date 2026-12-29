// How wide and how large a website is shown, to see it as on a phone or a tablet.

/** `width`: CSS pixels the site is laid out for, null for as wide as there is room. `zoom`: percent, null for "Fit". */
export interface PageSize { width: number | null; zoom: number | null }

export const FULL: PageSize = { width: null, zoom: null };
export const WIDTH = { min: 240, max: 3840 };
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
  const { width, zoom } = (value ?? {}) as Record<string, unknown>;
  return { width: whole(width, WIDTH.min, WIDTH.max), zoom: whole(zoom, 25, 500) };
}
export const readChoice = (value: unknown): SizeChoice => ({ open: (value as { open?: unknown } | null)?.open === true, ...readSize(value) });

export const sameWidth = (a: PageSize | null, b: PageSize | null) => (a?.width ?? null) === (b?.width ?? null);

/** What a note keeps: nothing at full width, where it belongs to every width. */
export const noteView = (size: PageSize): { width: number; zoom: number | null } | null =>
  size.width === null ? null : { width: size.width, zoom: size.zoom };

export const zoomLabel = (zoom: number | null) => (zoom === null ? "Fit" : `${zoom}%`);
export const sizeLabel = (size: PageSize) => `${size.width === null ? "Full" : size.width} · ${zoomLabel(size.zoom)}`;

export interface Laid {
  /** Pixels of the screen the site takes, in the middle of the room. */
  width: number;
  /** What RightPlace is asked for: 1 is the site's own size. */
  zoom: number;
  /** What the site is laid out for. */
  site: number;
}

/** `size` in `room` pixels. A site that is wider than the room is made smaller, never cut. */
export function layOut(size: PageSize, room: number, canZoom: boolean): Laid {
  const free = Math.max(0, Math.round(room));
  if (free === 0) return { width: 0, zoom: 1, site: 0 };
  if (!canZoom) {
    const width = size.width === null ? free : Math.min(size.width, free);
    return { width, zoom: 1, site: width };
  }
  if (size.width === null) {
    const zoom = (size.zoom ?? 100) / 100;
    return { width: free, zoom, site: Math.round(free / zoom) };
  }
  const most = free / size.width;
  const zoom = Math.max(0.25, Math.min(size.zoom === null ? 1 : size.zoom / 100, most));
  const width = Math.min(free, Math.round(size.width * zoom));
  return { width, zoom, site: Math.round(width / zoom) };
}
