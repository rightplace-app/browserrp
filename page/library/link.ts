// What a Browser page and the Browser widget tell each other, passed on by RightPlace between the views of this Applet in
// one window (`ctx.views`). Each side reads what comes as input.
import { isWebAddress } from "../address.js";

export const LIBRARY_TOPIC = "library";

export interface Beside { from: string; url: string | null; title: string }
export type FromBrowser = ({ kind: "here" } & Beside) | { kind: "gone"; from: string } | { kind: "changed" };
export type FromLibrary =
  | { kind: "hello" }
  /** Show this address in the Browser that is meant. */
  | { kind: "open"; to: string; url: string; newTab: boolean }
  /** The bookmarks are others now. Both sides say it. */
  | { kind: "changed" };

const text = (value: unknown, most: number): string | null => (typeof value === "string" && value.length <= most ? value : null);

export function readFromBrowser(value: unknown): FromBrowser | null {
  const said = (value ?? {}) as Record<string, unknown>;
  if (said.kind === "changed") return { kind: "changed" };
  const from = text(said.from, 100);
  if (!from) return null;
  if (said.kind === "gone") return { kind: "gone", from };
  if (said.kind !== "here") return null;
  const url = text(said.url, 8192);
  return { kind: "here", from, url: isWebAddress(url) ? url : null, title: text(said.title, 2000) ?? "" };
}

export function readFromLibrary(value: unknown, me: string): FromLibrary | null {
  const said = (value ?? {}) as Record<string, unknown>;
  if (said.kind === "hello" || said.kind === "changed") return { kind: said.kind };
  const url = text(said.url, 8192);
  return said.kind === "open" && said.to === me && isWebAddress(url) ? { kind: "open", to: me, url, newTab: said.newTab === true } : null;
}
