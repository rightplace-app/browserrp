import type { BrowserViewSdkLike } from "@rightplace/ui";

/** An agent asks for one of this browser's tabs (its saved id is the view's key). */
export interface WantedView {
  key: string;
  /** Also show it: a hidden page takes no real clicks, and the person should see them. */
  show: boolean;
  /** What the agent says it is doing, in a few words. */
  label: string | null;
}

/** The parts of `ctx.sdk.browserView` that agents need. An older RightPlace has none. */
export interface AgentViewSdk {
  onWanted?(callback: (wanted: WantedView) => void): () => void;
  stopAgent?(args: { viewId: string; stopped: boolean }): Promise<void>;
}

export function agentSdk(sdk: BrowserViewSdkLike | undefined): AgentViewSdk {
  return (sdk ?? {}) as unknown as AgentViewSdk;
}

/** Opens RightPlace's own window with the visited pages. An older RightPlace lacks it. */
export const historyOf = (sdk: BrowserViewSdkLike | undefined) =>
  (sdk as { manageData?(args: { view: "history" }): Promise<void> } | undefined)?.manageData;

/** How long a tab stays open for an agent after its last call. */
export const HOLD_MS = 120_000;
