// A note with its answers, as the widget and the small window beside a pin show it.
import { useState, type ReactElement, type ReactNode } from "react";
import { Bot, Trash2 } from "lucide-react";
import { Avatar, PersonAvatar } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { sizeLabel } from "../size.js";
import { Tip } from "../Tip.js";
import { aboutOf, type NoteAuthor, type NoteCalls, type NotePicture, type PageNote } from "./api.js";
import type { NotePerson } from "./link.js";
import { NoteField } from "./NoteField.js";
import { PictureTile, PictureWindow } from "./NotePicture.js";
import { pieces, type Mention } from "./noteText.js";
import { Tool } from "./Tool.js";

/** How a name is shown: the reader is "You". */
export function nameOf(who: NoteAuthor, people: readonly NotePerson[], me: string | null): string {
  if (who.kind !== "user") return who.name;
  const known = people.find((one) => one.accountId === who.accountId);
  return known?.me || (me !== null && who.accountId === me) ? "You" : known?.name ?? who.name;
}

interface ThreadProps {
  ctx: AppletCtx;
  note: PageNote;
  people: readonly NotePerson[];
  /** The account of who reads. */
  me: string | null;
  /** Small pictures by account; "me" is the person at this computer. */
  faces: ReadonlyMap<string, string>;
  canWrite: boolean;
  /** Its part is not on the page any more. */
  missing: boolean;
  calls: NoteCalls;
  /** Reads the notes again. */
  after(): Promise<unknown>;
  remove(id: string, what: "note" | "reply"): void;
  onTyping?(typing: boolean): void;
  /** What was already written for an answer, and what stands beside its buttons. */
  first?: { text: string; mentions: Mention[] } | null;
  beside?: ReactNode;
  autoFocus?: boolean;
  onReply?(body: string): Promise<unknown>;
}

export function NoteThread({ ctx, note, people, me, faces, canWrite, missing, calls, after, remove, onTyping, first, beside, autoFocus, onReply }: ThreadProps): ReactElement {
  const [enlarged, setEnlarged] = useState<NotePicture | null>(null);
  const tile = (picture: NotePicture | null | undefined) => picture && <PictureTile picture={picture} onOpen={() => setEnlarged(picture)} />;
  const face = (who: NoteAuthor) => <Face ctx={ctx} who={who} mine={me !== null && who.accountId === me} faces={faces} size={26} />;
  return (
    <>
      {aboutOf(note.anchor) && <p className="comp-page-notes__quote">{aboutOf(note.anchor)}</p>}
      {missing && <p className="comp-page-notes__small">This part is not on the page any more.</p>}
      {note.view && <p className="comp-page-notes__small">Left at {sizeLabel(note.view)}</p>}
      {note.resolvedAt !== null && <p className="comp-page-notes__small">Resolved{note.resolvedBy ? ` by ${nameOf(note.resolvedBy, people, me)}` : ""}</p>}
      <Said ctx={ctx} face={face(note.author)} author={note.author} name={nameOf(note.author, people, me)} at={note.createdAt} body={note.body} people={people} picture={tile(note.picture)} />
      {note.replies.map((reply) => (
        <Said key={reply.id} ctx={ctx} face={face(reply.author)} author={reply.author} name={nameOf(reply.author, people, me)} at={reply.createdAt} body={reply.body} people={people} picture={tile(reply.picture)}
          onDelete={canWrite ? () => remove(reply.id, "reply") : undefined} />
      ))}
      {canWrite && (
        <NoteField key={note.id} people={people} placeholder="Reply" action="Reply" onTyping={onTyping} first={first} beside={beside} autoFocus={autoFocus}
          onSend={async (body) => { await (onReply ? onReply(body) : calls.replyToNote({ noteId: note.id, body })); await after(); }} />
      )}
      {enlarged && <PictureWindow ctx={ctx} calls={calls} picture={enlarged} onClose={() => setEnlarged(null)} />}
    </>
  );
}

/** Who wrote it. An agent has its own mark, never its person's picture. */
export function Face({ ctx, who, mine, faces, size }: { ctx: AppletCtx; who: NoteAuthor; mine: boolean; faces: ReadonlyMap<string, string>; size: number }) {
  if (who.kind === "agent") return <span className="comp-page-notes__robot" style={{ width: size, height: size }} aria-hidden><Bot size={Math.round(size * 0.6)} /></span>;
  const picture = (mine ? faces.get("me") : undefined) ?? faces.get(who.accountId ?? "");
  if (mine && !picture) return <PersonAvatar ctx={ctx} person="me" size={size} />;
  return <Avatar name={who.name} src={picture} size={size} />;
}

function Said({ ctx, face, author, name, at, body, people, picture, onDelete }: { ctx: AppletCtx; face: ReactNode; author: NoteAuthor; name: string; at: number; body: string; people: readonly NotePerson[]; picture?: ReactNode; onDelete?(): void }) {
  return (
    <article className="comp-page-notes__said">
      {face}
      <div className="comp-page-notes__said-text">
        <div className="comp-page-notes__row-head">
          <b>{name}</b>{author.kind === "agent" && <span className="comp-page-notes__agent">Agent</span>}<Time at={at} />
          {onDelete && <Tool label="Delete reply" className="comp-page-notes__said-delete" onClick={onDelete}><Trash2 size={14} aria-hidden /></Tool>}
        </div>
        <p className="comp-page-notes__words">
          {pieces(body).map((piece, index) => {
            if ("text" in piece) return <span key={index}>{piece.text}</span>;
            if ("mention" in piece) {
              const known = people.find((one) => one.accountId === piece.accountId);
              return <span key={index} className="comp-page-notes__mention">{known ? `@${known.name}` : piece.mention}</span>;
            }
            // RightPlace opens a link to one of its own places and shows its card.
            if ("place" in piece) return <a key={index} href={piece.link} className="comp-page-notes__link">{piece.place}</a>;
            return <a key={index} href={piece.link} className="comp-page-notes__link" onClick={(event) => { event.preventDefault(); void ctx.sdk.openExternal?.(piece.link).catch(() => {}); }}>{piece.link}</a>;
          })}
        </p>
        {picture}
      </div>
    </article>
  );
}

/** The time of a day, or the day. */
export function timeOf(at: number): string {
  const date = new Date(at);
  const today = date.toDateString() === new Date().toDateString();
  return today ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function Time({ at }: { at: number }) {
  const date = new Date(at);
  return <Tip label={date.toLocaleString()}><time className="comp-page-notes__small" dateTime={date.toISOString()}>{timeOf(at)}</time></Tip>;
}
