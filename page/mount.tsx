import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import BrowserPage from "./BrowserPage.js";

export interface MountReturn {
  unmount: () => void;
}

interface MountCtxLike extends AppletCtx {
  tabPath?: string;
}

export function mount(container: HTMLElement, ctx: MountCtxLike): MountReturn {
  // Host-managed tabs: the host's own section draws them.
  if (ctx.tabPath === "settings" || ctx.tabPath === "agent" || ctx.tabPath === "automate") {
    return { unmount: () => {} };
  }
  const root = createRoot(container);
  root.render(createElement(BrowserPage, { ctx }));
  return { unmount: () => root.unmount() };
}
