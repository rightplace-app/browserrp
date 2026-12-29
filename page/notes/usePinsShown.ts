import { useMemo } from "react";
import { useSharedSetting, type AppletCtx } from "@rightplace/applet-sdk/v2";

/** Whether the pins stand on the page: this person's own choice, the same for every Browser and in every window. */
export function usePinsShown(ctx: AppletCtx): [boolean, (on: boolean) => Promise<void>] {
  // Without the Resource of the page: a widget has none, and both mean the same setting.
  const everywhere = useMemo(() => ({ sdk: ctx.sdk }), [ctx.sdk]);
  const [shown, setShown] = useSharedSetting(everywhere, { appletId: "@rightplace/browser", name: "note-pins", fallback: true, parse: (raw) => raw !== false });
  return [shown, setShown];
}
