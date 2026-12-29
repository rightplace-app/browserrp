import { useRef, type PointerEvent, type ReactElement } from "react";
import { dragged, type Grip, type Laid, type PageSize } from "./size.js";

const GRIPS: { name: string; label: string; grip: Grip }[] = [
  { name: "left", label: "Drag to change the width", grip: { side: -1, down: false } },
  { name: "right", label: "Drag to change the width", grip: { side: 1, down: false } },
  { name: "bottom", label: "Drag to change the height", grip: { side: 0, down: true } },
  { name: "corner", label: "Drag to change the width and height", grip: { side: 1, down: true } },
];

interface Props {
  size: PageSize;
  laid: Laid;
  room: { width: number; height: number };
  /** While an edge is dragged. */
  onDrag(size: PageSize): void;
  /** The edge was let go, or the drag was broken off (null). */
  onEnd(size: PageSize | null): void;
}

/** What lies beside and under a website that does not fill the page, with edges to drag. Nothing is drawn under the website itself. */
export function SizeFrame({ size, laid, room, onDrag, onEnd }: Props): ReactElement {
  const start = useRef<{ x: number; y: number; size: PageSize; laid: Laid; next: PageSize } | null>(null);
  const move = (event: PointerEvent, grip: Grip) => {
    const from = start.current;
    if (!from) return;
    from.next = dragged(from.size, from.laid, room, grip, event.clientX - from.x, event.clientY - from.y);
    onDrag(from.next);
  };
  const end = (kept: boolean) => {
    const from = start.current;
    start.current = null;
    if (from) onEnd(kept ? from.next : null);
  };
  const right = laid.x + laid.width;
  const at: Record<string, object> = {
    left: { left: laid.x - 16, top: 0, width: 16, height: laid.height },
    right: { left: right, top: 0, width: 16, height: laid.height },
    bottom: { left: laid.x, top: laid.height, width: laid.width, height: 16 },
    corner: { left: right, top: laid.height, width: 16, height: 16 },
  };
  return (
    <>
      <div className="comp-browser-applet__beside" style={{ left: 0, top: 0, bottom: 0, width: laid.x }} />
      <div className="comp-browser-applet__beside" style={{ left: right, top: 0, bottom: 0, right: 0 }} />
      <div className="comp-browser-applet__beside" style={{ left: laid.x, top: laid.height, bottom: 0, width: laid.width }} />
      {GRIPS.map(({ name, label, grip }) => (
        <div key={name} role="separator" aria-label={label} title={label} className={`comp-browser-applet__grip comp-browser-applet__grip--${name}`} style={at[name]}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            // The pointer goes over the website while it is dragged, and still belongs to this edge.
            event.currentTarget.setPointerCapture?.(event.pointerId);
            start.current = { x: event.clientX, y: event.clientY, size, laid, next: size };
          }}
          onPointerMove={(event) => move(event, grip)} onPointerUp={() => end(true)} onPointerCancel={() => end(false)} />
      ))}
    </>
  );
}
