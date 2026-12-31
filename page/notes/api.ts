// Notes on pages, as this Applet's backend answers them.
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

/** A part of a page, as RightPlace named it (`browserView.marks.pick`). */
export interface NoteAnchor { path: string; text: string; tag: string; x: number; y: number; /** An area that was drawn: shares of the part, both or neither. */ width?: number; height?: number }
/** What a note says it is about. The words of the part an area lies in are not the area's. */
export const aboutOf = (anchor: NoteAnchor | null | undefined): string => (anchor?.width ? "An area of the page" : anchor?.text ?? "");
/** `height` is not there in older notes. `zoom` in percent; null fits the website into the page. */
export interface NoteView { width: number; height?: number | null; zoom: number | null }
export interface NoteAuthor { kind: "user" | "agent"; accountId?: string | null; name: string }
/** A part of the website as it looked. `preview`: a small one, a `data:` address. */
export interface NotePicture { id: string; width: number; height: number; preview: string | null; /** Only of one that was just taken here: its file. */ file?: string }
/** What RightPlace made: a file of the Browser's folder, on this computer (`browserView.marks.picture`). */
export interface TakenPicture { file: string; bytes: number; width: number; height: number; preview: string }
export interface OriginalPicture { state: "here" | "coming" | "waiting" | "failed"; file: string; reason?: string; bytesDone?: number | null; bytesTotal?: number | null }
export interface NoteReply { id: string; body: string; picture?: NotePicture | null; author: NoteAuthor; createdAt: number; editedAt: number | null }
export interface PageNote {
  id: string;
  /** The page's address without what follows a person around. */
  page: string;
  title: string;
  /** Null: about the whole page. */
  anchor: NoteAnchor | null;
  /** How the website was shown when it was left. Null: it belongs to every width. */
  view: NoteView | null;
  /** What stands on its pin: its place among the notes of its page. */
  number: number;
  body: string;
  picture?: NotePicture | null;
  author: NoteAuthor;
  createdAt: number;
  editedAt: number | null;
  resolvedAt: number | null;
  resolvedBy: NoteAuthor | null;
  replies: NoteReply[];
  /** The address that opens the Browser at this note. */
  link: string;
}
/** `page`: the asked address, as notes name it. `me`: the account of who reads. */
export interface NoteList { page: string | null; me?: string | null; /** What somebody made the card on the website, for everybody. */ card?: CardSize | null; notes: PageNote[] }
/** Null: as large as RightPlace makes it. */
export interface CardSize { width: number | null; height: number | null }

export const NOTES_CHANGED = "@rightplace/browser.updated";

type Given = Pick<TakenPicture, "file" | "width" | "height" | "preview">;

export interface NoteCalls {
  resourceId: string;
  listNotes(params: { page?: string }): Promise<NoteList>;
  addNote(params: { page: string; title: string; anchor: NoteAnchor | null; view: NoteView | null; body: string; picture?: Given }): Promise<{ id: string }>;
  replyToNote(params: { noteId: string; body: string; picture?: Given }): Promise<{ id: string }>;
  resolveNote(params: { noteId: string; resolved: boolean }): Promise<unknown>;
  /** A note with its replies, or one reply. */
  deleteNote(params: { id: string }): Promise<unknown>;
  sizeNoteCard(params: CardSize): Promise<unknown>;
  /** The original of a picture. It is fetched when it is not on this computer: ask again. */
  getPicture(params: { id: string }): Promise<OriginalPicture>;
  /** Deletes one that goes with no note. */
  discardPicture(params: { file: string }): Promise<unknown>;
  /** Stores and deletes what this computer has to. RightPlace runs it too, with no page open. */
  carryPictures(params: Record<string, never>): Promise<unknown>;
}

/** The calls, for one Browser. */
export function notesOf(ctx: AppletCtx, resourceId: string): NoteCalls {
  const methods = ctx.methods as unknown as Record<string, ((params: unknown) => Promise<unknown>) | undefined>;
  const call = (verb: Exclude<keyof NoteCalls, "resourceId">) => (params: object) => {
    const method = methods[`@rightplace/browser.${verb}`];
    return typeof method === "function" ? method({ resourceId, ...params }) : Promise.reject(new Error(`${verb} is not available`));
  };
  return {
    resourceId, listNotes: call("listNotes"), addNote: call("addNote"), replyToNote: call("replyToNote"),
    resolveNote: call("resolveNote"), deleteNote: call("deleteNote"), sizeNoteCard: call("sizeNoteCard"),
    getPicture: call("getPicture"), discardPicture: call("discardPicture"), carryPictures: call("carryPictures"),
  } as unknown as NoteCalls;
}

/** What a method takes of it. */
export const givenOf = ({ file, width, height, preview }: TakenPicture): Given => ({ file, width, height, preview });

/** Tells the person at this computer of the notes that name them, each once. */
export async function tellMentions(ctx: AppletCtx, resourceId: string): Promise<void> {
  const methods = ctx.methods as unknown as Record<string, ((params: unknown) => Promise<unknown>) | undefined>;
  await methods["@rightplace/browser.tellMentions"]?.({ resourceId });
}
