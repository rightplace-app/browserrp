// Where a note's small window stands: beside its pin, as in design tools.
export interface Box { x: number; y: number; width: number; height: number }

const GAP = 10;
const EDGE = 8;

/**
 * `room`: where it may stand. `view`: the website in the same pixels. `pin`: the pin in pixels of the website's view, null
 * when RightPlace does not say where it is: then the window stands in the upper right corner of the website.
 */
export function popupPlace(room: Box, view: Box, pin: Box | null, own: { width: number; height: number }): { x: number; y: number } {
  const right = room.x + room.width - EDGE - own.width;
  const left = room.x + EDGE;
  const low = Math.max(room.y + EDGE, room.y + room.height - EDGE - own.height);
  if (!pin) return { x: Math.max(left, Math.min(view.x + view.width - EDGE - own.width, right)), y: room.y + EDGE };
  const after = view.x + pin.x + pin.width + GAP;
  const before = view.x + pin.x - GAP - own.width;
  // To the right of the pin, else to its left, else as far right as it goes.
  const x = after <= right ? after : before >= left ? before : Math.max(left, right);
  return { x, y: Math.min(Math.max(view.y + pin.y, room.y + EDGE), low) };
}
