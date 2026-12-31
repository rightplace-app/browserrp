export interface Box { x: number; y: number; width: number; height: number }

const EDGE = 8;
/** The edges of a website that does not fill the page are dragged there. */
const BESIDE = 18;
const LEAST = 240;

/**
 * A note stands on the website, over its number, as long as the website is wide enough for it. On a narrower one it stands
 * outside. Between the two widths it stays where it is, so that it does not jump while an edge is dragged.
 */
const NARROW = 380;
const WIDE = 420;
export const standsOutside = (width: number, outside: boolean): boolean => width < (outside ? WIDE : NARROW);

/** How much room a note of this width needs beside the website. */
export const roomBeside = (width: number): number => width + BESIDE + EDGE;

/** How far from the left a website of `width`, else at `x`, stands so that `beside` is free at its right. Where that is not enough for a note it stays. */
export function movedAside(x: number, width: number, room: number, beside: number): number {
  if (beside === 0 || room - width - BESIDE < roomBeside(LEAST)) return x;
  return Math.min(x, Math.max(BESIDE, room - width - beside));
}

/**
 * Where a note's small window stands, and how wide it is: beside the website `view`, on the side with more room, else over its
 * upper right corner. `pin` is how far down the website its number is, from 0 to 1.
 */
export function popupPlace(room: Box, view: Box, own: { width: number; height?: number }, pin: number | null = null): { x: number; y: number; width: number; side: "left" | "right" | null } {
  const right = room.x + room.width - (view.x + view.width) - BESIDE - EDGE;
  const left = view.x - room.x - BESIDE - EDGE;
  const free = Math.max(right, left);
  const lowest = room.y + room.height - EDGE - (own.height ?? 0);
  const y = Math.max(room.y + EDGE, Math.min(pin === null ? room.y + EDGE : view.y + view.height * pin - 40, lowest));
  if (free >= LEAST) {
    const width = Math.min(own.width, free);
    return right >= left ? { x: view.x + view.width + BESIDE, y, width, side: "right" } : { x: view.x - BESIDE - width, y, width, side: "left" };
  }
  const width = Math.max(0, Math.min(own.width, room.width - 2 * EDGE));
  const most = room.x + room.width - EDGE - width;
  return { x: Math.max(room.x + EDGE, Math.min(view.x + view.width - EDGE - width, most)), y: room.y + EDGE, width, side: null };
}
