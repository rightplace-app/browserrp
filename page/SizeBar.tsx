import { useEffect, useRef, useState, type ReactElement } from "react";
import { MonitorSmartphone, RotateCcw, X } from "lucide-react";
import { Button, Input, SegmentedToggle } from "@rightplace/ui";
import { DeviceMenu } from "./DeviceMenu.js";
import { deviceOf, DEVICES, type DeviceKind } from "./devices.js";
import { keyText } from "./keys.js";
import { HEIGHT, PRESETS, SLIDER, WIDTH, type Laid, type PageSize } from "./size.js";
import { Tip } from "./Tip.js";

interface Props {
  size: PageSize;
  laid: Laid;
  /** This RightPlace can show a website larger or smaller. */
  canZoom: boolean;
  /** The largest zoom at which the whole website is seen, in percent. */
  most: number;
  /** The number of the note whose width and zoom are shown for now. */
  lentBy: number | null;
  /** While the slider is held. */
  onZooming(size: PageSize): void;
  onSize(size: PageSize): void;
  onBack(): void;
  onClose(): void;
}

/** Above the website: how wide it is laid out and how large it is shown. */
export function SizeBar({ size, laid, canZoom, most, lentBy, onZooming, onSize, onBack, onClose }: Props): ReactElement {
  const device = deviceOf(size);
  const preset = device?.kind ?? PRESETS.find((one) => one.width === size.width)?.id ?? "own";
  return (
    <div className="comp-browser-size" role="toolbar" aria-label="Width and zoom of the website">
      <MonitorSmartphone className="comp-browser-size__icon" size={16} aria-hidden />
      <SegmentedToggle className="comp-browser-size__presets" aria-label="Width" value={preset as string}
        onChange={(id: string) => { const chosen = PRESETS.find((one) => one.id === id); if (chosen) onSize({ width: chosen.width, height: null, zoom: null }); }}
        options={PRESETS.map((one) => ({
          value: one.id as string,
          label: one.width === null ? <Tip label="As wide as there is room">{one.label}</Tip> : (
            <DeviceMenu label={one.label} devices={DEVICES[one.id as DeviceKind]} chosen={device?.kind === one.id ? device.device : null}
              onChoose={({ width, height }) => onSize({ width, height, zoom: null })}>{one.label}</DeviceMenu>
          ),
        }))} />
      <span className="comp-browser-size__field">
        <Tip label="Width"><Pixels label="Width in pixels" value={laid.site.width} limits={WIDTH} onTake={(width) => onSize({ ...size, width })} /></Tip>
        <span className="comp-browser-size__unit">×</span>
        <Tip label="Height"><Pixels label="Height in pixels" value={laid.site.height} limits={HEIGHT} onTake={(height) => onSize({ ...size, width: size.width ?? laid.site.width, height })} /></Tip>
      </span>
      {canZoom && <Zoom size={size} now={Math.round(laid.zoom * 100)} most={Math.min(SLIDER.max, most)} onZooming={onZooming} onSize={onSize} />}
      {/* An app from before `browserView.zoom` shows it as wide as there is room; the choice stays for the day it can. */}
      {!canZoom && size.width !== null && size.width > laid.site.width && (
        <span className="comp-browser-size__old">{`To see ${size.width} made smaller to fit, update the app interface: Settings, About & updates`}</span>
      )}
      <span className="comp-browser-size__space" />
      {lentBy !== null ? (
        <span className="comp-browser-size__lent">
          <span className="comp-browser-size__lent-text">Shown as in note {lentBy}</span>
          <Button size="sm" variant="outline" onClick={onBack}>Back to mine</Button>
        </span>
      ) : (
        <Tip label="Close, show the website full" className="comp-browser-size__close">
          <Button size="sm" variant="ghost" aria-label="Close, show the website full" onClick={onClose}><X size={16} aria-hidden /></Button>
        </Tip>
      )}
    </div>
  );
}

/** The zoom that is shown now, a press on which goes back to "Fit", and a slider beside it. */
function Zoom({ size, now, most, onZooming, onSize }: { size: PageSize; now: number; most: number; onZooming(size: PageSize): void; onSize(size: PageSize): void }): ReactElement {
  /** What the slider was moved to and not let go of yet. */
  const held = useRef<number | null>(null);
  const reset = size.width === null ? "The website's own size" : "Fit to the page";
  const letGo = () => {
    if (held.current === null) return;
    const zoom = held.current;
    held.current = null;
    onSize({ ...size, zoom });
  };
  return (
    <span className="comp-browser-size__zoom">
      <Tip label={reset} shortcut={keyText("0")}>
        <button type="button" className="comp-browser-size__percent" aria-label={`Zoom ${now}%. ${reset}`} aria-pressed={size.zoom === null} onClick={() => onSize({ ...size, zoom: null })}>{now}%</button>
      </Tip>
      <Tip label="Zoom" shortcut={`${keyText("−")} ${keyText("+")}`}>
        <input type="range" className="comp-browser-size__slider" aria-label="Zoom" aria-valuetext={`${now}%`} min={SLIDER.min} max={Math.max(SLIDER.min + 1, most)} step={1}
          disabled={most <= SLIDER.min} value={Math.min(now, Math.max(SLIDER.min + 1, most))}
          onChange={(event) => { held.current = Number(event.target.value); onZooming({ ...size, zoom: held.current }); }}
          onPointerUp={letGo} onKeyUp={letGo} onBlur={letGo} />
      </Tip>
      <Tip label="Reset zoom" shortcut={keyText("0")}>
        <button type="button" className="comp-browser-size__reset" aria-label="Reset zoom" disabled={size.zoom === null} onClick={() => onSize({ ...size, zoom: null })}><RotateCcw size={14} aria-hidden /></button>
      </Tip>
    </span>
  );
}

/** One number of the size: Enter or leaving the field takes it, Escape does not. */
function Pixels({ label, value, limits, onTake }: { label: string; value: number; limits: { min: number; max: number }; onTake(value: number): void }): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => setTyped(null), [value]);
  const take = () => {
    const wanted = Number(typed);
    if (typed && wanted !== value) onTake(Math.min(Math.max(wanted, limits.min), limits.max));
    setTyped(null);
  };
  return (
    <Input className="comp-browser-size__number" inputMode="numeric" aria-label={label} value={typed ?? String(value || "")}
      onChange={(event) => setTyped(event.target.value.replace(/\D/g, "").slice(0, 4))} onFocus={(event) => event.target.select()} onBlur={take}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") { event.preventDefault(); take(); } else if (event.key === "Escape") { event.preventDefault(); setTyped(null); }
      }} />
  );
}
