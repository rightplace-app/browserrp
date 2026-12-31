// A note as the card that RightPlace draws on the website, right over the note's number (`browserView.marks.card`).
import { sizeLabel } from "../size.js";
import { aboutOf, type CardSize, type NotePicture, type PageNote, type TakenPicture } from "./api.js";
import type { NotePerson } from "./link.js";
import type { Draft } from "./NotePopup.js";
import { pieces } from "./noteText.js";
import { nameOf, timeOf } from "./Thread.js";

interface Button { id: string; icon: "check" | "undo" | "trash" | "camera"; label: string }
interface Image { id: string; src: string; label: string }
interface Text { text: string; strong?: boolean; href?: string }
interface Entry { id: string; name: string; badge?: string; time: string; picture?: string; text: Text[]; images?: Image[]; buttons?: Button[] }
export interface Card {
  title: string;
  buttons?: Button[];
  alert?: string;
  quote?: string;
  lines?: string[];
  entries?: Entry[];
  images?: Image[];
  field?: { tools?: Button[]; placeholder: string; action: string; hint?: string; people?: { id: string; name: string }[]; answered?: number };
  focus?: boolean;
  /** Given, the person can drag the card to another size. */
  size?: CardSize;
  /** What is being written is told too, so that it is not lost when the note goes to another place. */
  drafts?: boolean;
  look: Look;
}
/** What the person did in it. */
export type CardAct =
  | { action: "close" }
  | { action: "button"; button: string; entry?: string }
  | { action: "link"; href: string }
  | ({ action: "size" } & CardSize)
  | { action: "text"; text: string; mentions: { token: string; id: string }[] }
  | { action: "send"; n: number; text: string; mentions: { token: string; id: string }[] };

interface Look { back: string; text: string; quiet: string; line: string; accent: string }
const LOOK: [keyof Look, string][] = [["back", "--popover"], ["text", "--popover-foreground"], ["quiet", "--muted-foreground"], ["line", "--border"], ["accent", "--primary"]];

/** The app's colours as this page has them now, worked out: the website knows none of their names. */
export function lookOf(doc: Document): Look {
  const probe = doc.createElement("i");
  doc.body.append(probe);
  const look = Object.fromEntries(LOOK.map(([name, token]) => {
    probe.style.color = `var(${token})`;
    return [name, doc.defaultView?.getComputedStyle(probe).color || "#808080"];
  })) as unknown as Look;
  probe.remove();
  return look;
}

const textOf = (body: string, people: readonly NotePerson[]): Text[] => pieces(body).map((piece) => {
  if ("text" in piece) return { text: piece.text };
  if ("place" in piece) return { text: piece.place, href: piece.link };
  if ("link" in piece) return { text: piece.link, href: piece.link };
  const known = people.find((one) => one.accountId === piece.accountId);
  return { text: known ? `@${known.name}` : piece.mention, strong: true };
});

export interface CardInput {
  note: PageNote | null;
  draft: Draft | null;
  people: readonly NotePerson[];
  me: string | null;
  faces: ReadonlyMap<string, string>;
  canWrite: boolean;
  /** RightPlace can picture the part the note is about. */
  canPicture?: boolean;
  /** What was taken for the text that is being written. */
  taken?: TakenPicture | null;
  alert: string | null;
  /** The sent text this card answers. */
  answered: number;
  size?: CardSize | null;
  look: Look;
}

const pictured = (picture: NotePicture | null | undefined): { images?: Image[] } =>
  (picture?.preview ? { images: [{ id: "picture", src: picture.preview, label: "Open the screenshot" }] } : {});

/** The same card for a RightPlace that cannot change its size. */
export const withoutSize = ({ size: _, drafts: __, ...card }: Card): Card => card;

/** The same card for a RightPlace that knows no pictures: it refuses a card with something it does not know. */
export const withoutPictures = ({ images: _, ...card }: Card): Card => ({
  ...card,
  ...(card.field ? { field: { ...card.field, tools: undefined } } : {}),
  ...(card.entries ? { entries: card.entries.map(({ images: __, ...entry }) => entry) } : {}),
});

export function noteCard({ note, draft, people, me, faces, canWrite, canPicture, taken, alert, answered, size, look }: CardInput): Card {
  const tools: Button[] = taken ? [{ id: "untake", icon: "trash", label: "Remove screenshot" }] : [{ id: "take", icon: "camera", label: "Take screenshot" }];
  const field = (placeholder: string, action: string) => ({
    ...(canPicture ? { tools } : {}), placeholder, action, people: people.filter((one) => !one.me).map((one) => ({ id: one.accountId, name: one.name })), answered,
  });
  const common = { ...(alert ? { alert } : {}), ...(taken ? { images: [{ id: "taken", src: taken.preview, label: "Open the screenshot" }] } : {}), size: { width: size?.width ?? null, height: size?.height ?? null }, drafts: true, look };
  if (!note) {
    return {
      ...common, title: "New note", quote: aboutOf(draft?.anchor) || "The part you chose", focus: true,
      // Not the field's hint: beside two buttons it has no room.
      ...(people.length > 1 ? { lines: ["Everybody who uses this Browser can read it."] } : {}),
      field: field("Write a note. @ names somebody.", "Add note"),
    };
  }
  const resolved = note.resolvedAt !== null;
  const entry = (one: Pick<PageNote, "id" | "author" | "createdAt" | "body" | "picture">, own: boolean): Entry => {
    const mine = me !== null && one.author.accountId === me;
    const picture = one.author.kind === "agent" ? undefined : (mine ? faces.get("me") : undefined) ?? faces.get(one.author.accountId ?? "");
    return {
      id: one.id, name: nameOf(one.author, people, me), time: timeOf(one.createdAt), text: textOf(one.body, people), ...pictured(one.picture),
      ...(one.author.kind === "agent" ? { badge: "Agent" } : {}), ...(picture ? { picture } : {}),
      ...(own && canWrite ? { buttons: [{ id: "delete", icon: "trash" as const, label: "Delete reply" }] } : {}),
    };
  };
  return {
    ...common,
    title: `Note ${note.number}`,
    ...(canWrite ? { buttons: [resolved ? { id: "open", icon: "undo" as const, label: "Open again" } : { id: "resolve", icon: "check" as const, label: "Resolve" }, { id: "delete", icon: "trash" as const, label: "Delete note" }] } : {}),
    ...(aboutOf(note.anchor) ? { quote: aboutOf(note.anchor) } : {}),
    lines: [note.view && `Left at ${sizeLabel(note.view)}`, resolved && `Resolved${note.resolvedBy ? ` by ${nameOf(note.resolvedBy, people, me)}` : ""}`].filter((line): line is string => !!line),
    entries: [entry(note, false), ...note.replies.map((reply) => entry(reply, true))],
    ...(canWrite ? { field: field("Reply", "Reply") } : {}),
  };
}
