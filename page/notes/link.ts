// What a Browser page and the notes widget tell each other. RightPlace passes it between the views of this Applet in one
// window (`ctx.views`). Each side reads what comes as input.
import type { NoteAnchor } from "./api.js";

export const NOTES_TOPIC = "notes";

export interface NotePerson { accountId: string; name: string; me: boolean }
/** The page a Browser shows now. */
export interface Here {
  /** The view that speaks: two panes may show one Browser. */
  from: string;
  resourceId: string;
  url: string;
  title: string;
  /** The website's icon as a `data:` address, when RightPlace keeps one. */
  icon: string | null;
  /** Pins can be drawn and a part can be chosen in this view. */
  marks: boolean;
  /** The person may write in this Browser. */
  canWrite: boolean;
  people: NotePerson[];
}
export interface Pin { id: string; anchor: NoteAnchor; label: string }

/** From a Browser page. */
export type FromPage =
  | ({ kind: "here" } & Here)
  | { kind: "gone"; from: string }
  /** Rows of this Browser arrived from another computer. The widget belongs to no Resource, so RightPlace tells the page alone. */
  | { kind: "arrived"; from: string }
  /** Somebody's small picture: `who` is their account, or "me" for the person at this computer. */
  | { kind: "face"; from: string; who: string; picture: string }
  | { kind: "picked"; from: string; anchor: NoteAnchor | null }
  | { kind: "pressed"; from: string; id: string }
  | { kind: "missing"; from: string; ids: string[] };
/** From the widget. `to`: the view that is meant. */
export type FromWidget =
  | { kind: "hello" }
  | { kind: "pins"; to: string; url: string; pins: Pin[]; hot: string | null }
  | { kind: "pick"; to: string }
  | { kind: "cancelPick"; to: string }
  | { kind: "show"; to: string; id: string }
  | { kind: "go"; to: string; url: string };

const text = (value: unknown, most = 8192): string | null => (typeof value === "string" && value.length <= most ? value : null);
/** A small picture; one that is larger does not fit in a message beside the rest. */
export const picture = (value: unknown): string | null =>
  typeof value === "string" && value.length <= 40_000 && /^data:image\/[a-z.+-]+;base64,[A-Za-z0-9+/]+=*$/.test(value) ? value : null;
const share = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

export function readAnchor(value: unknown): NoteAnchor | null {
  if (!value || typeof value !== "object") return null;
  const { path, text: words, tag, x, y } = value as Record<string, unknown>;
  if (!text(path, 4000) || text(words, 400) === null || !text(tag, 60) || !share(x) || !share(y)) return null;
  return { path: path as string, text: words as string, tag: tag as string, x, y };
}

const list = (value: unknown, most: number): unknown[] => (Array.isArray(value) ? value.slice(0, most) : []);

export function readFromPage(value: unknown): FromPage | null {
  if (!value || typeof value !== "object") return null;
  const said = value as Record<string, unknown>;
  const from = text(said.from, 100);
  if (!from) return null;
  switch (said.kind) {
    case "here": {
      const [resourceId, url, title] = [text(said.resourceId, 200), text(said.url), text(said.title, 2000)];
      if (!resourceId || url === null || title === null) return null;
      const people = list(said.people, 200).flatMap((one): NotePerson[] => {
        const { accountId, name, me } = (one ?? {}) as Record<string, unknown>;
        return text(accountId, 200) && text(name, 200) ? [{ accountId: accountId as string, name: name as string, me: me === true }] : [];
      });
      return { kind: "here", from, resourceId, url, title, icon: picture(said.icon), marks: said.marks === true, canWrite: said.canWrite === true, people };
    }
    case "gone": case "arrived": return { kind: said.kind, from };
    case "face": {
      const [who, drawn] = [text(said.who, 200), picture(said.picture)];
      return who && drawn ? { kind: "face", from, who, picture: drawn } : null;
    }
    case "picked": return { kind: "picked", from, anchor: readAnchor(said.anchor) };
    case "pressed": { const id = text(said.id, 100); return id ? { kind: "pressed", from, id } : null; }
    case "missing": return { kind: "missing", from, ids: list(said.ids, 200).filter((id): id is string => !!text(id, 100)) };
    default: return null;
  }
}

/** What the widget says to the view `me`, or to everybody. */
export function readFromWidget(value: unknown, me: string): FromWidget | null {
  if (!value || typeof value !== "object") return null;
  const said = value as Record<string, unknown>;
  if (said.kind === "hello") return { kind: "hello" };
  if (said.to !== me) return null;
  switch (said.kind) {
    case "pick": case "cancelPick": return { kind: said.kind, to: me };
    case "show": { const id = text(said.id, 100); return id ? { kind: "show", to: me, id } : null; }
    case "go": { const url = text(said.url); return url && /^https?:\/\//i.test(url) ? { kind: "go", to: me, url } : null; }
    case "pins": {
      const url = text(said.url);
      if (url === null) return null;
      const pins = list(said.pins, 200).flatMap((one): Pin[] => {
        const { id, anchor, label } = (one ?? {}) as Record<string, unknown>;
        const place = readAnchor(anchor);
        return text(id, 80) && place && text(label, 3) ? [{ id: id as string, anchor: place, label: label as string }] : [];
      });
      return { kind: "pins", to: me, url, pins, hot: text(said.hot, 80) };
    }
    default: return null;
  }
}
