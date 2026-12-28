import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import BrowserPage from "./BrowserPage.js";
import BrowserSettings from "./BrowserSettings.js";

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
  // Its own section in the settings window (`applet.json` tabs), not a Browser with pages.
  root.render(createElement(ctx.tabPath === "browser" ? BrowserSettings : BrowserPage, { ctx }));
  return { unmount: () => root.unmount() };
}
