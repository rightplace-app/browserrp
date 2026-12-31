// The small window for a note that has no place on the website: one on a website that is too narrow for it (`popupPlace.ts`), a note
// about the whole page, or one whose part is gone. A RightPlace that cannot draw a card on the website (`card.ts`) shows every note in it.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { Camera, Check, RotateCcw, Trash2, X } from "lucide-react";
import { Button, ConfirmProvider, useConfirm } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { noteView, type PageSize } from "../size.js";
import { aboutOf, givenOf, type CardSize, type NoteAnchor, type NoteCalls, type PageNote, type TakenPicture } from "./api.js";
import type { NotePerson } from "./link.js";
import { NoteField } from "./NoteField.js";
import { PictureTile } from "./NotePicture.js";
import type { Mention } from "./noteText.js";
import { Tool } from "./Tool.js";
import { popupPlace, type Box } from "./popupPlace.js";
import { NoteThread } from "./Thread.js";

export const POPUP_WIDTH = 340;
const MOST_HEIGHT = 440;
const LEAST = { width: 240, height: 160 };

/** The screenshot that goes with the text being written. */
export interface PopupPicture { taken: TakenPicture | null; problem: string | null; /** The next press on the number takes it. */ aims: boolean; take(): void; drop(): void; enlarge(): void; /** It went with a note: nothing is left to drop. */ sent(): void }

export interface Draft { anchor: NoteAnchor; url: string; title: string }

export interface NotePopupProps {
  ctx: AppletCtx;
  /** The note that is open, or the new one that is being written. */
  note: PageNote | null;
  draft: Draft | null;
  size: PageSize;
  /** How much of the website is seen from top to bottom. */
  height: number | null;
  /** Where it may stand, and the website in it, in pixels of this page. */
  room: Box;
  view: Box;
  people: readonly NotePerson[];
  me: string | null;
  faces: ReadonlyMap<string, string>;
  canWrite: boolean;
  missing: boolean;
  calls: NoteCalls;
  after(): Promise<unknown>;
  /** How large somebody made it, for everybody, and how that is changed. */
  own: CardSize | null;
  onSize(size: CardSize): void;
  /** While it is dragged; null: it was broken off. */
  onSizing(size: CardSize | null): void;
  /** How far down the website its number is, from 0 to 1. */
  pin: number | null;
  /** What was already written on the website. */
  first: { text: string; mentions: Mention[] } | null;
  /** Null: RightPlace takes a screenshot only from the website. */
  picture: PopupPicture | null;
  onAdded(id: string): void;
  onTyping(typing: boolean): void;
  onClose(): void;
}

export function NotePopup(props: NotePopupProps): ReactElement {
  // Outside the page's own element: what floats there is cut out of the website, which lies over this page.
  return createPortal(<ConfirmProvider><Popup {...props} /></ConfirmProvider>, document.body);
}

function Popup({ ctx, note, draft, size, height, room, view, people, me, faces, canWrite, missing, calls, after, own, onSize, onSizing, pin, first, picture, onAdded, onTyping, onClose }: NotePopupProps): ReactElement {
  const confirm = useConfirm();
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const from = useRef<{ x: number; y: number; width: number; height: number; last: CardSize; moved: boolean } | null>(null);
  const chosen = own;
  const highest = Math.max(120, Math.min(chosen?.height ?? MOST_HEIGHT, room.height - 16));
  const [high, setHigh] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setHigh(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const subject = draft ? "draft" : note?.id;

  // Escape reaches it, also when nothing in it was pressed yet. A new note's field takes the keyboard itself.
  useEffect(() => { if (!draft) box.current?.focus({ preventScroll: true }); }, [subject]);
  // The newest answer is the one to read.
  const answers = note?.replies.length ?? 0;
  useEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [subject, answers]);

  const act = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try { await work(); await after(); } catch { setProblem("This was not saved. Try again."); }
  };
  const remove = async (id: string, what: "note" | "reply") => {
    if (!await confirm({ title: `Delete this ${what}?`, description: "It is deleted for everybody who uses this Browser. This cannot be undone.", confirmLabel: "Delete", variant: "danger" })) return;
    await act(() => calls.deleteNote({ id }));
    if (what === "note") onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) { event.preventDefault(); onClose(); }
  };

  const at = popupPlace(room, view, { width: chosen?.width ?? POPUP_WIDTH, height: high }, pin);
  // By its left edge (-1) or its right one (1), and down.
  const drag = (wide: -1 | 0 | 1, tall: boolean) => ({
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0 || !box.current) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      from.current = { x: event.clientX, y: event.clientY, width: box.current.offsetWidth, height: box.current.offsetHeight, last: { width: own?.width ?? null, height: own?.height ?? null }, moved: false };
    },
    onPointerMove: (event: PointerEvent) => {
      const start = from.current;
      if (!start) return;
      const within = (value: number, least: number, most: number) => Math.round(Math.max(least, Math.min(value, Math.max(least, most))));
      start.last = {
        width: wide ? within(start.width + (event.clientX - start.x) * wide, LEAST.width, Math.min(900, room.width - 16)) : start.last.width,
        height: tall ? within(start.height + event.clientY - start.y, LEAST.height, room.height - 16) : start.last.height,
      };
      start.moved = true;
      onSizing(start.last);
    },
    onPointerUp: () => { const start = from.current; from.current = null; if (start?.moved) onSize(start.last); },
    onPointerCancel: () => { from.current = null; onSizing(null); },
  });
  const beside = picture && (picture.taken
    ? <Button variant="outline" size="sm" onClick={picture.drop}><Trash2 size={15} aria-hidden />Remove screenshot</Button>
    : <Button variant="outline" size="sm" onClick={picture.take}><Camera size={15} aria-hidden />{picture.aims ? "Cancel screenshot" : "Take screenshot"}</Button>);
  const withPicture = picture?.taken ? { picture: givenOf(picture.taken) } : {};
  const shot = picture?.taken && <PictureTile picture={{ id: picture.taken.file, ...picture.taken }} onOpen={picture.enlarge} />;
  const isResolved = note?.resolvedAt != null;
  return (
    <div ref={box} role="dialog" aria-label={draft ? "New note" : `Note ${note?.number ?? ""}`} tabIndex={-1} className="comp-note-popup" onKeyDown={onKeyDown}
      data-rp-id={note?.id} data-rp-type={note ? "browser.note" : undefined} data-rp-label={note ? `Note ${note.number}` : undefined}
      style={{ left: at.x, top: at.y, width: at.width, maxHeight: highest, height: chosen?.height ? highest : undefined }}>
      {([-1, 1] as const).map((side) => <div key={side} className={`comp-note-popup__grip comp-note-popup__grip--wide comp-note-popup__grip--${side > 0 ? "right" : "left"}`} role="separator" aria-label="Drag to change the width" {...drag(side, false)} />)}
      <div className="comp-note-popup__grip comp-note-popup__grip--tall" role="separator" aria-label="Drag to change the height" {...drag(0, true)} />
      {([-1, 1] as const).map((side) => <div key={side} className={`comp-note-popup__grip comp-note-popup__grip--both comp-note-popup__grip--${side > 0 ? "right" : "left"}`} role="separator" aria-label="Drag to change the width and height" {...drag(side, true)} />)}
      <header className="comp-page-notes__bar">
        <span className="comp-page-notes__title">{draft ? "New note" : `Note ${note?.number ?? ""}`}</span>
        <span className="comp-page-notes__tools">
          {note && canWrite && (
            <>
              <Tool label={isResolved ? "Open again" : "Resolve"}
                onClick={() => void act(() => calls.resolveNote({ noteId: note.id, resolved: !isResolved }))}>{isResolved ? <RotateCcw size={16} aria-hidden /> : <Check size={16} aria-hidden />}</Tool>
              <Tool label="Delete note" onClick={() => void remove(note.id, "note")}><Trash2 size={16} aria-hidden /></Tool>
            </>
          )}
          <Tool label="Close" onClick={onClose}><X size={16} aria-hidden /></Tool>
        </span>
      </header>
      <div ref={body} className="comp-page-notes__body">
        {(problem ?? picture?.problem) && <div role="alert" className="comp-page-notes__problem">{problem ?? picture?.problem}</div>}
        {picture?.aims && <p role="status" className="comp-page-notes__problem">{draft ? "Click the + on the website to take the screenshot." : `Click number ${note?.number ?? ""} on the website to take the screenshot.`}</p>}
        {draft ? (
          <>
            <p className="comp-page-notes__quote">{aboutOf(draft.anchor) || "The part you chose"}</p>
            {shot}
            <NoteField first={first} beside={beside} people={people} placeholder="Write a note. @ names somebody." action="Add note" autoFocus onCancel={onClose} onTyping={onTyping}
              onSend={async (words) => {
                const { id } = await calls.addNote({ page: draft.url, title: draft.title, anchor: draft.anchor, view: noteView(size, height), body: words, ...withPicture });
                picture?.sent();
                await after();
                onAdded(id);
              }} />
            {people.length > 1 && <p className="comp-page-notes__small">Everybody who uses this Browser can read it.</p>}
          </>
        ) : note ? (
          <>
          <NoteThread first={first} beside={beside} autoFocus={!!first?.text} onReply={async (words) => { await calls.replyToNote({ noteId: note.id, body: words, ...withPicture }); picture?.sent(); }} ctx={ctx} note={note} people={people} me={me} faces={faces} canWrite={canWrite} missing={missing} calls={calls} after={after}
            remove={(id, what) => void remove(id, what)} onTyping={onTyping} />
          {shot}
          </>
        ) : null}
      </div>
    </div>
  );
}
