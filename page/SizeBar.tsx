import { useEffect, useState, type ReactElement } from "react";
import { MonitorSmartphone, X } from "lucide-react";
import { Button, Input, SegmentedToggle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rightplace/ui";
import { PRESETS, WIDTH, ZOOMS, zoomLabel, type Laid, type PageSize } from "./size.js";

interface Props {
  size: PageSize;
  laid: Laid;
  /** Pixels there are for the website. */
  room: number;
  /** This RightPlace can show a website larger or smaller. */
  canZoom: boolean;
  /** The number of the note whose width and zoom are shown for now. */
  lentBy: number | null;
  onSize(size: PageSize): void;
  onBack(): void;
  onClose(): void;
}

/** Above the website: how wide it is laid out and how large it is shown. */
export function SizeBar({ size, laid, room, canZoom, lentBy, onSize, onBack, onClose }: Props): ReactElement {
  const preset = PRESETS.find((one) => one.width === size.width)?.id ?? "own";
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => setTyped(null), [size.width]);
  const take = () => {
    const width = Math.round(Number(typed));
    setTyped(null);
    if (typed !== null && typed.trim() !== "" && Number.isFinite(width)) onSize({ ...size, width: Math.min(Math.max(width, WIDTH.min), WIDTH.max) });
  };
  // The bar offers steps; a note may have been left at another.
  const steps = size.zoom !== null && !(ZOOMS as readonly number[]).includes(size.zoom) ? [...ZOOMS, size.zoom].sort((a, b) => a - b) : ZOOMS;
  return (
    <div className="comp-browser-size" role="toolbar" aria-label="Width and zoom of the website">
      <MonitorSmartphone className="comp-browser-size__icon" size={16} aria-hidden />
      <SegmentedToggle className="comp-browser-size__presets" aria-label="Width" value={preset as string}
        onChange={(id: string) => { const chosen = PRESETS.find((one) => one.id === id); if (chosen) onSize({ ...size, width: chosen.width }); }}
        options={PRESETS.map((one) => ({
          value: one.id as string,
          label: one.label,
          title: one.width === null ? "As wide as there is room" : `${one.width} pixels`,
          // Wider than the page, a website has to be made smaller.
          disabled: !canZoom && one.width !== null && one.width > room,
        }))} />
      <span className="comp-browser-size__field">
        <Input className="comp-browser-size__width" inputMode="numeric" aria-label="Width in pixels" value={typed ?? String(laid.site || "")}
          onChange={(event) => setTyped(event.target.value.replace(/\D/g, "").slice(0, 4))} onFocus={(event) => event.target.select()} onBlur={take}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") { event.preventDefault(); take(); } else if (event.key === "Escape") { event.preventDefault(); setTyped(null); }
          }} />
        <span className="comp-browser-size__unit">px</span>
      </span>
      {canZoom && (
        <Select value={size.zoom === null ? "fit" : String(size.zoom)} onValueChange={(value: string) => onSize({ ...size, zoom: value === "fit" ? null : Number(value) })}>
          <SelectTrigger className="comp-browser-size__zoom" aria-label="Zoom"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="fit">{size.width !== null && laid.zoom < 1 && size.zoom === null ? `Fit (${Math.round(laid.zoom * 100)}%)` : "Fit"}</SelectItem>
            {steps.map((zoom) => <SelectItem key={zoom} value={String(zoom)}>{zoomLabel(zoom)}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      <span className="comp-browser-size__space" />
      {lentBy !== null ? (
        <span className="comp-browser-size__lent">
          <span className="comp-browser-size__lent-text">Shown as in note {lentBy}</span>
          <Button size="sm" variant="outline" onClick={onBack}>Back to mine</Button>
        </span>
      ) : (
        <Button className="comp-browser-size__close" size="sm" variant="ghost" aria-label="Close, show the website full" title="Close, show the website full" onClick={onClose}>
          <X size={16} aria-hidden />
        </Button>
      )}
    </div>
  );
}
