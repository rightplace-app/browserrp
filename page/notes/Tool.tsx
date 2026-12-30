import type { MouseEvent, ReactElement, ReactNode } from "react";
import { Tip } from "../Tip.js";

/** One of the small buttons of a note: an icon, with its name in RightPlace's tooltip. */
export function Tool({ label, className, onClick, children }: { label: string; className?: string; onClick(event: MouseEvent<HTMLButtonElement>): void; children: ReactNode }): ReactElement {
  return (
    <Tip label={label} className={className}>
      <button type="button" className="comp-page-notes__tool" aria-label={label} onClick={onClick}>{children}</button>
    </Tip>
  );
}
