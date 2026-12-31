// "Page Notes": the Browser's global widget, in the app's right panel (180 to 450 px). It follows the website that is shown
// beside it: a Browser page in this window says what it shows (`link.ts`), and the widget reads that Browser's notes.
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { Check, ChevronLeft, EllipsisVertical, MessageSquarePlus, RotateCcw, Save, Send, Trash2 } from "lucide-react";
import { Button, ConfirmProvider, ContextMenu, Favicon, SegmentedToggle, Switch, useConfirm, type ContextMenuState } from "@rightplace/ui";
import type { AppletCtx, DataSendAnswer } from "@rightplace/applet-sdk/v2";
import { hostOf } from "../address.js";
import { Tip } from "../Tip.js";
import { near, noteView, sizeLabel } from "../size.js";
import type { NoteAuthor, PageNote } from "./api.js";
import { EVERY_FORM, handedNote, NOTE_OFFERS } from "./handed.js";
import { NOTES_TOPIC, readFromPage, type FromWidget, type Here } from "./link.js";
import { isForNote, noteMenu, registeredActions, registeredOf, type DataAction } from "./noteMenu.js";
import { PictureThumb } from "./NotePicture.js";
import { NoteField } from "./NoteField.js";
import { Tool } from "./Tool.js";
import { preview, sentReply } from "./noteText.js";
import { Face, nameOf, NoteThread, Time } from "./Thread.js";
import { useNotes } from "./useNotes.js";
import { usePinsShown } from "./usePinsShown.js";

/** Its id in applet.json. */
export const NOTES_PATH = "panel/page-notes";

type Scope = "page" | "all";

export function NotesWidget({ ctx }: { ctx: AppletCtx }): ReactElement {
  const here = useHere(ctx);
  return (
    <ConfirmProvider>
      <section className="comp-page-notes" aria-label="Page Notes">
        {here.shown ? <BrowserNotes key={here.shown.resourceId} ctx={ctx} link={here} here={here.shown} /> : (
          <>
            <header className="comp-page-notes__bar"><span className="comp-page-notes__title">Page Notes</span></header>
            {here.tool ? <InTool savable={here.tool.savable} onSave={here.save} /> : (
              <p className="comp-page-notes__empty">Open a website in a Browser to see its notes, or to leave one.</p>
            )}
          </>
        )}
      </section>
    </ConfirmProvider>
  );
}

/** Beside a Browser that was opened as a tool. */
function InTool({ savable, onSave }: { savable: boolean; onSave(): void }): ReactElement {
  return (
    <div className="comp-page-notes__tool-notice" role="note">
      <p>Page Notes work only in a Browser resource.</p>
      {savable ? (
        <>
          <p className="comp-page-notes__small">Save this session into a browser resource. Its tabs stay open.</p>
          <Button className="comp-page-notes__save" onClick={onSave}><Save size={16} aria-hidden />Save as resource</Button>
        </>
      ) : <p className="comp-page-notes__small">Open or add a Browser in a project to leave notes.</p>}
    </div>
  );
}

interface Link {
  shown: Here | null;
  /** The Browser beside this is a tool, with no Resource and no notes. */
  tool: { from: string; savable: boolean } | null;
  /** Saves it as a resource: RightPlace asks where. */
  save(): void;
  say(message: FromWidget): void;
  /** The pins the page did not find. */
  missing: ReadonlySet<string>;
  /** Grows when rows of this Browser arrived from another computer. */
  arrived: number;
  /** Small pictures by account; "me" is the person at this computer. */
  faces: ReadonlyMap<string, string>;
  /** Lets the person choose a part of the page, and write beside it. Ends when they chose or left. */
  pick(): Promise<void>;
  cancelPick(): void;
}

function useHere(ctx: AppletCtx): Link {
  const { views } = ctx;
  const [shown, setShown] = useState<Here | null>(null);
  const [tool, setTool] = useState<Link["tool"]>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [arrived, setArrived] = useState(0);
  const [faces, setFaces] = useState<ReadonlyMap<string, string>>(new Map());
  const now = useRef(shown);
  now.current = shown;
  const picking = useRef<(() => void) | null>(null);
  const say = useCallback((message: FromWidget) => views?.post(NOTES_TOPIC, message), [views]);
  const endPick = useCallback(() => { picking.current?.(); picking.current = null; }, []);

  useEffect(() => {
    if (!views) return;
    const off = views.on(NOTES_TOPIC, (data) => {
      const told = readFromPage(data);
      if (!told) return;
      if (told.kind === "here") {
        const { kind: _, ...next } = told;
        if (now.current?.from !== next.from || now.current.url !== next.url) { setMissing(new Set()); endPick(); }
        // The next message can come before this is drawn.
        now.current = next;
        setShown(next);
        setTool(null);
        return;
      }
      if (told.kind === "tool") {
        now.current = null;
        setShown(null);
        setTool({ from: told.from, savable: told.savable });
        endPick();
        return;
      }
      if (told.kind === "gone") setTool((one) => (one?.from === told.from ? null : one));
      if (told.from !== now.current?.from) return;
      if (told.kind === "gone") { now.current = null; setShown(null); endPick(); }
      else if (told.kind === "picked") endPick();
      else if (told.kind === "arrived") setArrived((times) => times + 1);
      else if (told.kind === "face") setFaces((known) => (known.get(told.who) === told.picture ? known : new Map(known).set(told.who, told.picture)));
      else setMissing(new Set(told.ids));
    });
    say({ kind: "hello" });
    return off;
  }, [views, say, endPick]);

  const pick = useCallback(() => new Promise<void>((done) => {
    endPick();
    if (!now.current) { done(); return; }
    picking.current = done;
    say({ kind: "pick", to: now.current.from });
  }), [say, endPick]);
  const cancelPick = useCallback(() => {
    if (now.current) say({ kind: "cancelPick", to: now.current.from });
    endPick();
  }, [say, endPick]);
  const save = useCallback(() => { if (tool) say({ kind: "save", to: tool.from }); }, [say, tool]);
  return { shown, tool, save, say, missing, arrived, faces, pick, cancelPick };
}

function BrowserNotes({ ctx, link, here }: { ctx: AppletCtx; link: Link; here: Here }): ReactElement {
  const confirm = useConfirm();
  const [scope, setScope] = useState<Scope>("page");
  const [resolved, setResolved] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ url: string; title: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const page = useNotes(ctx, here.resourceId, here.url, link.arrived);
  const all = useNotes(ctx, here.resourceId, null, link.arrived);
  const shownList = scope === "page" ? page : all;
  const { say, missing, faces } = link;
  const [pinsShown, setPinsShown] = usePinsShown(ctx);
  const me = page.list?.me ?? all.list?.me ?? null;
  useEffect(() => { say({ kind: "hot", to: here.from, id: open }); }, [say, here.from, open]);

  const note = open === null ? undefined : (page.list?.notes.find((one) => one.id === open) ?? all.list?.notes.find((one) => one.id === open));
  const face = (who: NoteAuthor, size: number) => <Face ctx={ctx} who={who} mine={me !== null && who.accountId === me} faces={faces} size={size} />;
  const after = () => Promise.all([page.reload(), all.reload()]);
  const act = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try { await work(); await after(); } catch { setProblem("This was not saved. Try again."); }
  };
  const aboutPage = () => { link.cancelPick(); setAdding({ url: here.url, title: here.title }); };
  const choose = async () => {
    setProblem(null);
    if (!here.marks) { aboutPage(); return; }
    setChoosing(true);
    await link.pick();
    setChoosing(false);
  };
  const show = (one: PageNote) => {
    setOpen(one.id);
    say({ kind: "show", to: here.from, id: one.id, url: one.page });
  };
  const remove = async (id: string, what: string) => {
    if (await confirm({ title: `Delete this ${what}?`, description: "It is deleted for everybody who uses this Browser. This cannot be undone.", confirmLabel: "Delete", variant: "danger" })) {
      await act(() => page.calls.deleteNote({ id }));
    }
  };

  // RightPlace asks for the place, sends, and tells the person; what was made there is kept as an answer to the note.
  const sendNote = ctx.sdk.dataTypes?.send;
  const handOn = async (one: PageNote, hand: (() => Promise<DataSendAnswer>) | undefined) => {
    setProblem(null);
    const sent = await hand?.().catch(() => null);
    if (sent === null) { setProblem("This note could not be sent. Try again."); return; }
    const reply = sent?.state === "done" ? sentReply(sent.label, sent.open) : null;
    if (reply && here.canWrite) await act(() => page.calls.replyToNote({ noteId: one.id, body: reply }));
  };
  const sendOn = (one: PageNote) => handOn(one, sendNote && (() => sendNote(handedNote(one, here.resourceId, EVERY_FORM))));
  // The same words for an Applet that registered an action of its own: its window makes the thing.
  const runOn = (one: PageNote, action: DataAction) => handOn(one, async () => registeredOf(ctx.sdk).run!(action.id, handedNote(one, here.resourceId, EVERY_FORM)));
  const resolve = (one: PageNote) => act(() => page.calls.resolveNote({ noteId: one.id, resolved: one.resolvedAt === null }));

  // One menu for a note, by a right-click and by its three dots.
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const asked = useRef(0);
  const openMenu = async (one: PageNote, x: number, y: number) => {
    const turn = ++asked.current;
    const actions = await registeredActions(ctx.sdk);
    if (asked.current !== turn) return;
    const items = noteMenu({
      actions, resolved: one.resolvedAt !== null, canWrite: here.canWrite,
      onRun: (action) => void runOn(one, action), ...(sendNote ? { onSend: () => void sendOn(one) } : {}),
      onResolve: () => void resolve(one), onDelete: () => void remove(one.id, "note"),
    });
    if (items.length > 0) setMenu({ x, y, items });
  };
  const menuAt = (one: PageNote) => (event: MouseEvent) => {
    if (!isForNote(event.target, String(window.getSelection() ?? ""))) return;
    event.preventDefault();
    void openMenu(one, event.clientX, event.clientY);
  };
  const dots = (one: PageNote) => (
    <Tool label="More" onClick={(event) => { const at = event.currentTarget.getBoundingClientRect(); void openMenu(one, at.left, at.bottom + 4); }}><EllipsisVertical size={16} aria-hidden /></Tool>
  );
  const menuLayer = <ContextMenu state={menu} onClose={() => setMenu(null)} keyboard />;

  const top = (title: string, back?: () => void, tools?: ReactNode) => (
    <header className="comp-page-notes__bar">
      {back && <Tool label="Back to the notes" onClick={back}><ChevronLeft size={18} aria-hidden /></Tool>}
      <span className="comp-page-notes__title">{title}</span>
      {tools}
    </header>
  );
  const alert = problem && <div role="alert" className="comp-page-notes__problem">{problem}</div>;

  if (adding) {
    return (
      <>
        {top("New note", () => setAdding(null))}
        <div className="comp-page-notes__body">
          <p className="comp-page-notes__quote">About the whole page</p>
          <NoteField people={here.people} placeholder="Write a note. @ names somebody." action="Add note" autoFocus onCancel={() => setAdding(null)}
            onSend={async (body) => {
              const { id } = await page.calls.addNote({ page: adding.url, title: adding.title, anchor: null, view: noteView(here.size), body });
              setAdding(null);
              setScope("page");
              setOpen(id);
              await after();
            }} />
          <p className="comp-page-notes__small">Everybody who uses this Browser can read it.</p>
        </div>
      </>
    );
  }

  if (open !== null) {
    if (!note) return <>{top("Note", () => setOpen(null))}<p className="comp-page-notes__empty">{page.list && all.list ? "This note is not there any more." : "Loading…"}</p></>;
    const isResolved = note.resolvedAt !== null;
    return (
      <>
        {top(`Note ${note.number}`, () => setOpen(null), (
          <span className="comp-page-notes__tools">
            {sendNote && <Tool label="Send to…" onClick={() => void sendOn(note)}><Send size={16} aria-hidden /></Tool>}
            {here.canWrite && <>
              <Tool label={isResolved ? "Open again" : "Resolve"}
                onClick={() => void resolve(note)}>{isResolved ? <RotateCcw size={16} aria-hidden /> : <Check size={16} aria-hidden />}</Tool>
              <Tool label="Delete note" onClick={() => void remove(note.id, "note")}><Trash2 size={16} aria-hidden /></Tool>
            </>}
            {dots(note)}
          </span>
        ))}
        <div className="comp-page-notes__body" onContextMenu={menuAt(note)}>
          {alert}
          <NoteThread ctx={ctx} note={note} people={here.people} me={me} faces={faces} canWrite={here.canWrite} missing={missing.has(note.id)}
            calls={page.calls} after={after} remove={(id, what) => void remove(id, what)} />
        </div>
        {menuLayer}
      </>
    );
  }

  const listed = shownList.list?.notes.filter((one) => (one.resolvedAt !== null) === resolved);
  // On this page, a note of another width has no pin now. It is shown at its own width when it is opened.
  const standsHere = (one: PageNote) => scope === "all" || one.view === null || near(one.view.width, here.size.width);
  const elsewhere = listed?.filter((one) => !standsHere(one)) ?? [];
  const row = (one: PageNote) => (
    <Row key={one.id} ctx={ctx} note={one} resourceId={here.resourceId} name={nameOf(one.author, here.people, me)} face={face(one.author, 28)} onOpen={() => show(one)} onMenu={menuAt(one)} dots={dots(one)}
      more={[scope === "all" && (one.title || hostOf(one.page)), one.view && sizeLabel(one.view), one.replies.length > 0 && `${one.replies.length} ${one.replies.length === 1 ? "reply" : "replies"}`,
        scope === "page" && missing.has(one.id) && "Not on the page any more"].filter(Boolean).join(" · ")} />
  );
  return (
    <>
      <header className="comp-page-notes__bar comp-page-notes__site">
        <span className="comp-page-notes__site-icon">{here.icon ? <img src={here.icon} alt="" width={16} height={16} /> : <Favicon url={here.url} size={16} lookup="site" />}</span>
        <Tip className="comp-page-notes__site-name" label={here.url.length > 60 ? `${here.url.slice(0, 59)}…` : here.url}>
          <span className="comp-page-notes__title">{here.title || hostOf(here.url) || "Page Notes"}</span>
        </Tip>
      </header>
      {here.canWrite && (choosing ? (
        <div className="comp-page-notes__choosing" role="status">
          <span className="comp-page-notes__choosing-text">{here.areas ? "Click a part of the page, or drag to draw an area." : "Click a part of the page to put a note on it."}</span>
          <Button variant="outline" size="sm" onClick={aboutPage}>Whole page</Button>
          <Button variant="outline" size="sm" onClick={link.cancelPick}>Cancel</Button>
        </div>
      ) : (
        <div className="comp-page-notes__start">
          <Button className="comp-page-notes__add" size="lg" onClick={() => void choose()}><MessageSquarePlus size={18} aria-hidden />Add note</Button>
        </div>
      ))}
      <div className="comp-page-notes__filters">
        <SegmentedToggle value={scope} onChange={(value: Scope) => setScope(value)} options={[{ value: "page", label: "This page" }, { value: "all", label: "All pages" }]} />
        <button type="button" className={`comp-page-notes__resolved${resolved ? " comp-page-notes__resolved--on" : ""}`} aria-pressed={resolved} onClick={() => setResolved((on) => !on)}>Resolved</button>
      </div>
      {here.marks && (
        <label className="comp-page-notes__pins">
          <span>Show on the page</span>
          <Switch checked={pinsShown} onCheckedChange={(on: boolean) => void setPinsShown(on)} aria-label="Show notes on the page" />
        </label>
      )}
      <div className="comp-page-notes__body">
        {alert}
        {!listed ? (shownList.failed ? <p className="comp-page-notes__empty">The notes could not be read. Trying again.</p> : <Lines />)
          : listed.length === 0 ? <p className="comp-page-notes__empty">{resolved ? "No resolved notes" : scope === "page" ? "No notes on this page yet" : "No notes yet"}</p>
          : (
            <>
              {listed.filter(standsHere).map(row)}
              {elsewhere.length > 0 && <h3 className="comp-page-notes__heading">At other widths</h3>}
              {elsewhere.map(row)}
            </>
          )}
      </div>
      {menuLayer}
    </>
  );
}

/** A note in the list. It can be dragged onto another Applet. */
function Row({ ctx, note, resourceId, name, face, more, onOpen, onMenu, dots }: {
  ctx: AppletCtx; note: PageNote; resourceId: string; name: string; face: ReactNode; more: string; onOpen(): void; onMenu(event: MouseEvent): void; dots: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const latest = useRef(note);
  latest.current = note;
  useEffect(() => {
    if (!row.current) return;
    return ctx.sdk.dataTypes?.source?.(row.current, {
      label: () => preview(latest.current.body).slice(0, 60),
      get: (wants) => handedNote(latest.current, resourceId, wants),
    });
  }, [ctx, resourceId]);
  return (
    <div ref={row} className="comp-page-notes__row" onContextMenu={onMenu} data-rp-data={NOTE_OFFERS}
      data-rp-id={note.id} data-rp-type="browser.note" data-rp-label={preview(note.body).slice(0, 120)} data-rp-source={resourceId}>
      <button type="button" className="comp-page-notes__row-open" onClick={onOpen}>
        {face}
        <span className="comp-page-notes__row-text">
          <span className="comp-page-notes__row-head"><b>{name}</b><Time at={note.createdAt} /><span className="comp-page-notes__pin" aria-label={`Note ${note.number}`}>{note.number}</span></span>
          <span className="comp-page-notes__row-body">{preview(note.body)}</span>
          {more && <span className="comp-page-notes__small">{more}</span>}
          {note.picture && <PictureThumb picture={note.picture} />}
        </span>
      </button>
      {dots}
    </div>
  );
}

const Lines = () => <div className="comp-page-notes__lines" role="status" aria-label="Loading notes">{[70, 90, 55].map((width) => <i key={width} style={{ width: `${width}%` }} />)}</div>;
