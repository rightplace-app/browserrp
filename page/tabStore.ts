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
  saved: SavedTabs | null;
  common: CommonTabs;
}

/** The tabs everybody who uses this Browser has, by id, with the address each has for them. A tab that is
 *  not here is this person's alone. */
export type CommonTabs = ReadonlyMap<string, string>;

export type SaveAnswer =
  | { conflict: false; rev: number; common: CommonTabs }
  /** Somebody else wrote first: nothing was saved, and this is the list now. */
  | { conflict: true; rev: number; saved: SavedTabs; handOffs: HandOff[]; common: CommonTabs };

type Call = (params: Record<string, unknown>) => Promise<unknown>;

function method(ctx: AppletCtx, verb: "loadTabs" | "saveTabs" | "keepTab" | "finishHandOff"): Call {
  const methods = ctx.methods as unknown as Record<string, Call>;
  return methods[`@rightplace/browser.${verb}`];
}

function read(value: unknown): StoredTabs {
  const saved = value && typeof value === "object" ? decodeTabs(JSON.stringify(value)) : null;
  const rev = (value as { rev?: unknown } | null)?.rev;
  const handOffs: HandOff[] = [];
  const common = new Map<string, string>();
  for (const tab of ((value as { tabs?: unknown } | null)?.tabs ?? []) as { id?: unknown; common?: unknown; handOff?: { message?: unknown; done?: unknown } | null }[]) {
    if (typeof tab.id === "string" && typeof tab.common === "string") common.set(tab.id, tab.common);
    if (typeof tab.id === "string" && tab.handOff?.done === false && typeof tab.handOff.message === "string") {
      handOffs.push({ tabId: tab.id, message: tab.handOff.message });
    }
  }
  return { rev: typeof rev === "number" ? rev : 0, handOffs, common, saved: saved && saved.tabs.length > 0 ? saved : null };
}

function readCommon(value: unknown): CommonTabs {
  return new Map(Object.entries((value ?? {}) as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/** The page this person is at in a tab becomes the tab's address for everybody. */
export async function keepTab(ctx: AppletCtx, resourceId: string, tabId: string): Promise<{ rev: number; common: CommonTabs }> {
  const answer = (await method(ctx, "keepTab")({ resourceId, tabId })) as { rev?: unknown; common?: unknown };
  return { rev: typeof answer.rev === "number" ? answer.rev : 0, common: readCommon(answer.common) };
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
  })) as { conflict?: unknown; rev?: unknown; saved?: unknown; common?: unknown };
  const rev = typeof answer.rev === "number" ? answer.rev : baseRev;
  if (answer.conflict !== true) return { conflict: false, rev, common: readCommon(answer.common) };
  const now = read(answer.saved);
  if (!now.saved) throw new Error("The saved tabs could not be read");
  return { conflict: true, rev, saved: now.saved, handOffs: now.handOffs, common: now.common };
}
