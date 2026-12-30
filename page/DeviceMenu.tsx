import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import type { Device } from "./devices.js";

/** Long enough to cross to the list, and past it to the next one. */
const CLOSE_MS = 160;
const WIDTH_PX = 264;
/** Closes the list that is open: there is one at a time. */
let closeOpen: (() => void) | null = null;

interface Props {
  /** "Mobile", as the button says. */
  label: string;
  devices: readonly Device[];
  chosen: Device | null;
  onChoose(device: Device): void;
  children: ReactNode;
}

/** A button's list of devices: it opens under the pointer, and with the arrow down for the keyboard. */
export function DeviceMenu({ label, devices, chosen, onChoose, children }: Props): ReactElement {
  const anchor = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const [at, setAt] = useState<{ left: number; top: number; height: number } | null>(null);
  const [byKey, setByKey] = useState(false);

  const shut = useRef(() => { window.clearTimeout(timer.current); setAt(null); setByKey(false); });
  const stay = () => window.clearTimeout(timer.current);
  const open = () => {
    stay();
    // The whole button of the bar, not only its word.
    const box = (anchor.current?.closest("button") ?? anchor.current)?.getBoundingClientRect();
    if (!box) return;
    if (closeOpen !== shut.current) closeOpen?.();
    closeOpen = shut.current;
    setAt({ left: Math.max(8, Math.min(box.left, window.innerWidth - WIDTH_PX - 8)), top: box.bottom + 4, height: Math.max(80, window.innerHeight - box.bottom - 12) });
  };
  const close = () => shut.current();
  const leave = () => { stay(); timer.current = window.setTimeout(close, CLOSE_MS); };
  useEffect(() => stay, []);

  const shown = at !== null;
  const latest = useRef({ open, close, leave });
  latest.current = { open, close, leave };
  // The button belongs to the bar's switch, so what happens to it is heard here.
  useEffect(() => {
    const button = anchor.current?.closest("button");
    if (!button) return;
    const enter = () => latest.current.open();
    const away = () => latest.current.leave();
    const press = () => latest.current.close();
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      latest.current.open();
      setByKey(true);
    };
    button.addEventListener("pointerenter", enter);
    button.addEventListener("pointerleave", away);
    button.addEventListener("click", press);
    button.addEventListener("keydown", key);
    return () => {
      button.removeEventListener("pointerenter", enter);
      button.removeEventListener("pointerleave", away);
      button.removeEventListener("click", press);
      button.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (!shown) return;
    const press = (event: PointerEvent) => { if (!list.current?.contains(event.target as Node)) latest.current.close(); };
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") latest.current.close(); };
    // A press on the website, or another window.
    const gone = () => latest.current.close();
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [shown]);
  useLayoutEffect(() => { if (shown && byKey) list.current?.querySelector("button")?.focus(); }, [shown, byKey]);

  const step = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = [...(list.current?.querySelectorAll("button") ?? [])];
    const now = rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[(now + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus();
  };

  return (
    <span ref={anchor} className="comp-browser-devices__anchor">
      {children}
      {at && createPortal(
        <div ref={list} role="menu" aria-label={`${label} devices`} className="comp-browser-devices" data-native-occluder="" style={{ left: at.left, top: at.top, width: WIDTH_PX, maxHeight: at.height }}
          onPointerEnter={stay} onPointerLeave={leave}
          // It stands in the button for React: a press here is not one of the button.
          onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { event.stopPropagation(); step(event); }}>
          {devices.map((device) => (
            <button key={device.name} type="button" role="menuitemradio" aria-checked={device === chosen} className="comp-browser-devices__item" onClick={() => { close(); onChoose(device); }}>
              <Check size={14} aria-hidden className="comp-browser-devices__check" style={{ visibility: device === chosen ? "visible" : "hidden" }} />
              <span className="comp-browser-devices__name">{device.name}</span>
              <span className="comp-browser-devices__size">{device.width} × {device.height}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}
