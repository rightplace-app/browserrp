import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { decodeTabs, type SavedTabs } from "./tabs.js";

/**
 * The saved tab list of a Browser Resource. This Applet's backend owns it, because an
 * agent may change it while no page is open; the page loads it, and saves by naming the
 * revision it last took.
 */
export interface HandOff {
  tabId: string;
  /** What the person is asked to do, in the agent's words. */
  message: string;
}

export interface StoredTabs {
  rev: number;
  /** The tabs an agent handed to the person and waits for. */
  handOffs: HandOff[];
  /** Null for a Browser that kept nothing yet. */
  saved: SavedTabs | null;
}

export type SaveAnswer =
  | { conflict: false; rev: number }
  /** Somebody else wrote first: nothing was saved, and this is the list now. */
  | { conflict: true; rev: number; saved: SavedTabs; handOffs: HandOff[] };

type Call = (params: Record<string, unknown>) => Promise<unknown>;

function method(ctx: AppletCtx, verb: "loadTabs" | "saveTabs" | "finishHandOff"): Call {
  const methods = ctx.methods as unknown as Record<string, Call>;
  return methods[`@rightplace/browser.${verb}`];
}

function read(value: unknown): StoredTabs {
  const saved = value && typeof value === "object" ? decodeTabs(JSON.stringify(value)) : null;
  const rev = (value as { rev?: unknown } | null)?.rev;
  const handOffs: HandOff[] = [];
  for (const tab of ((value as { tabs?: unknown } | null)?.tabs ?? []) as { id?: unknown; handOff?: { message?: unknown; done?: unknown } | null }[]) {
    if (typeof tab.id === "string" && tab.handOff?.done === false && typeof tab.handOff.message === "string") {
      handOffs.push({ tabId: tab.id, message: tab.handOff.message });
    }
  }
  return { rev: typeof rev === "number" ? rev : 0, handOffs, saved: saved && saved.tabs.length > 0 ? saved : null };
}

/** The person did what an agent asked in a tab. */
export async function finishHandOff(ctx: AppletCtx, resourceId: string, tabId: string): Promise<void> {
  await method(ctx, "finishHandOff")({ resourceId, tabId });
}

export async function loadTabs(ctx: AppletCtx, resourceId: string): Promise<StoredTabs & { start: string }> {
  const answer = (await method(ctx, "loadTabs")({ resourceId })) as { start?: unknown; saved?: unknown };
  return { start: typeof answer.start === "string" ? answer.start : "", ...read(answer.saved) };
}

export async function saveTabs(
  ctx: AppletCtx,
  resourceId: string,
  baseRev: number,
  value: SavedTabs,
): Promise<SaveAnswer> {
  const answer = (await method(ctx, "saveTabs")({
    resourceId, baseRev, start: value.start, tabs: value.tabs, activeId: value.activeId,
  })) as { conflict?: unknown; rev?: unknown; saved?: unknown };
  const rev = typeof answer.rev === "number" ? answer.rev : baseRev;
  if (answer.conflict !== true) return { conflict: false, rev };
  const now = read(answer.saved);
  if (!now.saved) throw new Error("The saved tabs could not be read");
  return { conflict: true, rev, saved: now.saved, handOffs: now.handOffs };
}
