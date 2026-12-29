export interface Box { x: number; y: number; width: number; height: number }

const EDGE = 8;

/** Where a note's small window stands: in the upper right corner of the website `view`, inside the page `room`. */
export function popupPlace(room: Box, view: Box, own: { width: number }): { x: number; y: number } {
  const right = room.x + room.width - EDGE - own.width;
  return { x: Math.max(room.x + EDGE, Math.min(view.x + view.width - EDGE - own.width, right)), y: room.y + EDGE };
}
