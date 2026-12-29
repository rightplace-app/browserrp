// The small window beside a pin: one note and its answers, or a new note, as comments stand in design tools.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { Check, RotateCcw, Trash2, X } from "lucide-react";
import { ConfirmProvider, useConfirm } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { noteView, type PageSize } from "../size.js";
import type { NoteAnchor, NoteCalls, PageNote } from "./api.js";
import type { NotePerson } from "./link.js";
import { NoteField } from "./NoteField.js";
import { popupPlace, type Box } from "./popupPlace.js";
import { NoteThread } from "./Thread.js";

const WIDTH = 300;
const MOST_HEIGHT = 440;

export interface Draft { anchor: NoteAnchor; url: string; title: string }

export interface NotePopupProps {
  ctx: AppletCtx;
  /** The note that is open, or the new one that is being written. */
  note: PageNote | null;
  draft: Draft | null;
  size: PageSize;
  /** Where it may stand, and the website in it, in pixels of this page. */
  room: Box;
  view: Box;
  /** The pin in pixels of the website's view. Null: nobody says where it is. */
  pin: Box | null;
  /** The pin is out of sight: the window waits with it, and keeps what was typed. */
  away: boolean;
  people: readonly NotePerson[];
  me: string | null;
  faces: ReadonlyMap<string, string>;
  canWrite: boolean;
  missing: boolean;
  calls: NoteCalls;
  after(): Promise<unknown>;
  onAdded(id: string): void;
  onTyping(typing: boolean): void;
  onClose(): void;
}

export function NotePopup(props: NotePopupProps): ReactElement {
  // Outside the page's own element: what floats there is cut out of the website, which lies over this page.
  return createPortal(<ConfirmProvider><Popup {...props} /></ConfirmProvider>, document.body);
}

function Popup({ ctx, note, draft, size, room, view, pin, away, people, me, faces, canWrite, missing, calls, after, onAdded, onTyping, onClose }: NotePopupProps): ReactElement {
  const confirm = useConfirm();
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(180);
  const [problem, setProblem] = useState<string | null>(null);
  const width = Math.max(0, Math.min(WIDTH, room.width - 16));
  const subject = draft ? "draft" : note?.id;

  useLayoutEffect(() => {
    const own = box.current;
    if (!own) return;
    const measure = () => setHeight(own.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(own);
    return () => observer.disconnect();
  }, []);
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

  const at = popupPlace(room, view, pin, { width, height });
  const isResolved = note?.resolvedAt != null;
  return (
    <div ref={box} role="dialog" aria-label={draft ? "New note" : `Note ${note?.number ?? ""}`} tabIndex={-1} className="comp-note-popup" onKeyDown={onKeyDown}
      data-rp-id={note?.id} data-rp-type={note ? "browser.note" : undefined} data-rp-label={note ? `Note ${note.number}` : undefined}
      style={{ left: at.x, top: at.y, width, maxHeight: Math.max(120, Math.min(MOST_HEIGHT, room.height - 16)), ...(away ? { display: "none" } : {}) }}>
      <header className="comp-page-notes__bar">
        <span className="comp-page-notes__title">{draft ? "New note" : `Note ${note?.number ?? ""}`}</span>
        <span className="comp-page-notes__tools">
          {note && canWrite && (
            <>
              <button type="button" className="comp-page-notes__tool" aria-label={isResolved ? "Open again" : "Resolve"} title={isResolved ? "Open again" : "Resolve"}
                onClick={() => void act(() => calls.resolveNote({ noteId: note.id, resolved: !isResolved }))}>{isResolved ? <RotateCcw size={16} aria-hidden /> : <Check size={16} aria-hidden />}</button>
              <button type="button" className="comp-page-notes__tool" aria-label="Delete note" title="Delete note" onClick={() => void remove(note.id, "note")}><Trash2 size={16} aria-hidden /></button>
            </>
          )}
          <button type="button" className="comp-page-notes__tool" aria-label="Close" title="Close" onClick={onClose}><X size={16} aria-hidden /></button>
        </span>
      </header>
      <div ref={body} className="comp-page-notes__body">
        {problem && <div role="alert" className="comp-page-notes__problem">{problem}</div>}
        {draft ? (
          <>
            <p className="comp-page-notes__quote">{draft.anchor.text || "The part you chose"}</p>
            <NoteField people={people} placeholder="Write a note. @ names somebody." action="Add note" autoFocus onCancel={onClose} onTyping={onTyping}
              onSend={async (words) => {
                const { id } = await calls.addNote({ page: draft.url, title: draft.title, anchor: draft.anchor, view: noteView(size), body: words });
                await after();
                onAdded(id);
              }} />
            {people.length > 1 && <p className="comp-page-notes__small">Everybody who uses this Browser can read it.</p>}
          </>
        ) : note ? (
          <NoteThread ctx={ctx} note={note} people={people} me={me} faces={faces} canWrite={canWrite} missing={missing} calls={calls} after={after}
            remove={(id, what) => void remove(id, what)} onTyping={onTyping} />
        ) : null}
      </div>
    </div>
  );
}
