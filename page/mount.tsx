import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import BrowserPage from "./BrowserPage.js";
import BrowserSettings from "./BrowserSettings.js";
import { NOTES_PATH, NotesWidget } from "./notes/NotesWidget.js";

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
  // `browser`: its own section in the settings window (`applet.json` tabs). The notes: the widget in the right panel.
  const page = ctx.tabPath === "browser" ? BrowserSettings : ctx.tabPath?.split("?")[0] === NOTES_PATH ? NotesWidget : BrowserPage;
  root.render(createElement(ToastProvider, null, createElement(page, { ctx })));
  return { unmount: () => root.unmount() };
}
