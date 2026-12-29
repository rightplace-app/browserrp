// RightPlace's own tooltip (HeaderTooltip of @rightplace/ui), as in the app's header, instead of the system's. A RightPlace
// without that export shows what it is about without one.
import type { ComponentType, ReactElement, ReactNode } from "react";
import * as RPUI from "@rightplace/ui";

export interface TipProps {
  label: string;
  /** As it is read, for example "⌘0" (`keyText`). */
  shortcut?: string;
  hidden?: boolean;
  className?: string;
  children: ReactNode;
}

const HeaderTooltip = Reflect.get(RPUI, "HeaderTooltip") as ComponentType<TipProps> | undefined;

export function Tip(props: TipProps): ReactElement {
  return HeaderTooltip ? <HeaderTooltip {...props} /> : <span className={props.className}>{props.children}</span>;
}
