// Notes on pages, as this Applet's backend answers them.
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

/** A part of a page, as RightPlace named it (`browserView.marks.pick`). */
export interface NoteAnchor { path: string; text: string; tag: string; x: number; y: number }
export interface NoteAuthor { kind: "user" | "agent"; accountId?: string | null; name: string }
export interface NoteReply { id: string; body: string; author: NoteAuthor; createdAt: number; editedAt: number | null }
export interface PageNote {
  id: string;
  /** The page's address without what follows a person around. */
  page: string;
  title: string;
  /** Null: about the whole page. */
  anchor: NoteAnchor | null;
  /** What stands on its pin: its place among the notes of its page. */
  number: number;
  body: string;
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
export interface NoteList { page: string | null; me?: string | null; notes: PageNote[] }

export const NOTES_CHANGED = "@rightplace/browser.updated";

interface Calls {
  listNotes(params: { page?: string }): Promise<NoteList>;
  addNote(params: { page: string; title: string; anchor: NoteAnchor | null; body: string }): Promise<{ id: string }>;
  replyToNote(params: { noteId: string; body: string }): Promise<{ id: string }>;
  resolveNote(params: { noteId: string; resolved: boolean }): Promise<unknown>;
  /** A note with its replies, or one reply. */
  deleteNote(params: { id: string }): Promise<unknown>;
}

/** The calls, for one Browser. */
export function notesOf(ctx: AppletCtx, resourceId: string): Calls {
  const methods = ctx.methods as unknown as Record<string, ((params: unknown) => Promise<unknown>) | undefined>;
  const call = (verb: keyof Calls) => (params: object) => {
    const method = methods[`@rightplace/browser.${verb}`];
    return typeof method === "function" ? method({ resourceId, ...params }) : Promise.reject(new Error(`${verb} is not available`));
  };
  return {
    listNotes: call("listNotes"), addNote: call("addNote"), replyToNote: call("replyToNote"),
    resolveNote: call("resolveNote"), deleteNote: call("deleteNote"),
  } as unknown as Calls;
}

/** Tells the person at this computer of the notes that name them, each once. */
export async function tellMentions(ctx: AppletCtx, resourceId: string): Promise<void> {
  const methods = ctx.methods as unknown as Record<string, ((params: unknown) => Promise<unknown>) | undefined>;
  await methods["@rightplace/browser.tellMentions"]?.({ resourceId });
}
