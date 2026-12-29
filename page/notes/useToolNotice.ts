import { useEffect, useRef } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { NOTES_TOPIC, readFromWidget, type FromPage } from "./link.js";

/** Tells Page Notes that this Browser was opened as a tool, where there are no notes, and saves it as a resource when that is asked for there. */
export function useToolNotice(ctx: AppletCtx, shown: boolean, savable: boolean): void {
  const { views, sdk } = ctx;
  const id = useRef("");
  id.current ||= crypto.randomUUID();
  useEffect(() => {
    if (!views || !shown) return;
    const from = id.current;
    const say = (message: FromPage) => views.post(NOTES_TOPIC, message);
    const tell = () => say({ kind: "tool", from, savable });
    const off = views.on(NOTES_TOPIC, (data) => {
      const said = readFromWidget(data, from);
      if (said?.kind === "hello") tell();
      else if (said?.kind === "save") void sdk.workspaces?.saveAsResource?.().catch(() => {});
    });
    tell();
    return () => { off(); say({ kind: "gone", from }); };
  }, [views, sdk, shown, savable]);
}
