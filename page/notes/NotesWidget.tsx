// "Page Notes": the Browser's global widget, in the app's right panel (180 to 450 px). It follows the website that is shown
// beside it: a Browser page in this window says what it shows (`link.ts`), and the widget reads that Browser's notes.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Bot, Check, ChevronLeft, MessageSquarePlus, RotateCcw, Send, Trash2 } from "lucide-react";
import { Avatar, Button, ConfirmProvider, Favicon, PersonAvatar, SegmentedToggle, Switch, useConfirm } from "@rightplace/ui";
import { useSharedSetting, type AppletCtx } from "@rightplace/applet-sdk/v2";
import { hostOf } from "../address.js";
import { NOTES_CHANGED, notesOf, type NoteAnchor, type NoteAuthor, type NoteList, type PageNote } from "./api.js";
import { EVERY_FORM, handedNote, NOTE_OFFERS } from "./handed.js";
import { NOTES_TOPIC, readFromPage, type FromWidget, type Here, type NotePerson } from "./link.js";
import { NoteField } from "./NoteField.js";
import { pieces, preview, sentReply } from "./noteText.js";

/** Its id in applet.json. */
export const NOTES_PATH = "panel/page-notes";
const LOOK_MS = 60_000;
const NO_PEOPLE: NotePerson[] = [];

type Scope = "page" | "all";

export function NotesWidget({ ctx }: { ctx: AppletCtx }): ReactElement {
  const here = useHere(ctx);
  return (
    <ConfirmProvider>
      <section className="comp-page-notes" aria-label="Page Notes">
        {here.shown ? <BrowserNotes key={here.shown.resourceId} ctx={ctx} link={here} here={here.shown} /> : (
          <>
            <header className="comp-page-notes__bar"><span className="comp-page-notes__title">Page Notes</span></header>
            <p className="comp-page-notes__empty">Open a website in a Browser to see its notes, or to leave one.</p>
          </>
        )}
      </section>
    </ConfirmProvider>
  );
}

interface Link {
  shown: Here | null;
  say(message: FromWidget): void;
  /** What the page told last: a pressed pin, or the pins it did not find. */
  pressed: { id: string } | null;
  missing: ReadonlySet<string>;
  /** Grows when rows of this Browser arrived from another computer. */
  arrived: number;
  /** Small pictures by account; "me" is the person at this computer. */
  faces: ReadonlyMap<string, string>;
  pick(): Promise<NoteAnchor | null>;
  cancelPick(): void;
}

function useHere(ctx: AppletCtx): Link {
  const { views } = ctx;
  const [shown, setShown] = useState<Here | null>(null);
  const [pressed, setPressed] = useState<{ id: string } | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [arrived, setArrived] = useState(0);
  const [faces, setFaces] = useState<ReadonlyMap<string, string>>(new Map());
  const now = useRef(shown);
  now.current = shown;
  const picking = useRef<((anchor: NoteAnchor | null) => void) | null>(null);
  const say = useCallback((message: FromWidget) => views?.post(NOTES_TOPIC, message), [views]);
  const endPick = useCallback((anchor: NoteAnchor | null) => { picking.current?.(anchor); picking.current = null; }, []);

  useEffect(() => {
    if (!views) return;
    const off = views.on(NOTES_TOPIC, (data) => {
      const told = readFromPage(data);
      if (!told) return;
      if (told.kind === "here") {
        const { kind: _, ...next } = told;
        if (now.current?.from !== next.from || now.current.url !== next.url) { setMissing(new Set()); endPick(null); }
        // The next message can come before this is drawn.
        now.current = next;
        setShown(next);
        return;
      }
      if (told.from !== now.current?.from) return;
      if (told.kind === "gone") { now.current = null; setShown(null); endPick(null); }
      else if (told.kind === "picked") endPick(told.anchor);
      else if (told.kind === "pressed") setPressed({ id: told.id });
      else if (told.kind === "arrived") setArrived((times) => times + 1);
      else if (told.kind === "face") setFaces((known) => (known.get(told.who) === told.picture ? known : new Map(known).set(told.who, told.picture)));
      else setMissing(new Set(told.ids));
    });
    say({ kind: "hello" });
    return off;
  }, [views, say, endPick]);

  const pick = useCallback(() => new Promise<NoteAnchor | null>((done) => {
    endPick(null);
    if (!now.current) { done(null); return; }
    picking.current = done;
    say({ kind: "pick", to: now.current.from });
  }), [say, endPick]);
  const cancelPick = useCallback(() => {
    if (now.current) say({ kind: "cancelPick", to: now.current.from });
    endPick(null);
  }, [say, endPick]);
  return { shown, say, pressed, missing, arrived, faces, pick, cancelPick };
}

/** The notes of one Browser, kept current. `null`: not read yet. `arrived`: read again when it changes. */
function useNotes(ctx: AppletCtx, resourceId: string, page: string | null, arrived: number) {
  const calls = useMemo(() => notesOf(ctx, resourceId), [ctx, resourceId]);
  const [read, setRead] = useState<{ of: string | null; list: NoteList } | null>(null);
  const [failed, setFailed] = useState(false);
  const wanted = useRef(page);
  wanted.current = page;
  const reload = useCallback(async () => {
    const of = wanted.current;
    try {
      const list = await calls.listNotes(of === null ? {} : { page: of });
      if (wanted.current === of) { setRead({ of, list }); setFailed(false); }
    } catch {
      if (wanted.current === of) setFailed(true);
    }
  }, [calls]);
  useEffect(() => { setFailed(false); void reload(); }, [reload, page, arrived]);
  // A refusal right after RightPlace started passes by itself.
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => void reload(), 4000);
    return () => clearTimeout(timer);
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Changes close together are read once.
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => void reload(), 100); };
    const look = () => { if (document.visibilityState !== "hidden") soon(); };
    const events = ctx.events as { on(name: string, heard: (payload: unknown) => void): unknown } | undefined;
    const off = events?.on(NOTES_CHANGED, (payload) => {
      if ((payload as { resourceId?: unknown } | null)?.resourceId === resourceId) soon();
    });
    const every = setInterval(look, LOOK_MS);
    window.addEventListener("focus", look);
    return () => {
      clearTimeout(timer);
      clearInterval(every);
      window.removeEventListener("focus", look);
      if (typeof off === "function") off();
    };
  }, [ctx, reload, resourceId]);
  return { calls, list: read && read.of === page ? read.list : null, failed, reload };
}

function BrowserNotes({ ctx, link, here }: { ctx: AppletCtx; link: Link; here: Here }): ReactElement {
  const confirm = useConfirm();
  const [scope, setScope] = useState<Scope>("page");
  const [resolved, setResolved] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ anchor: NoteAnchor | null; url: string; title: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const page = useNotes(ctx, here.resourceId, here.url, link.arrived);
  const all = useNotes(ctx, here.resourceId, null, link.arrived);
  const shownList = scope === "page" ? page : all;
  const { say, pressed, missing, faces } = link;
  // Whether the pins stand on the page: this person's own choice, the same in every window.
  const [pinsShown, setPinsShown] = useSharedSetting(ctx, { appletId: "@rightplace/browser", name: "note-pins", fallback: true, parse: (raw) => raw !== false });
  const me = page.list?.me ?? all.list?.me ?? null;

  const onPage = page.list?.notes;
  const pins = useMemo(() => (onPage ?? []).flatMap((note) =>
    note.anchor && note.resolvedAt === null ? [{ id: note.id, anchor: note.anchor, label: String(note.number).slice(0, 3) }] : []).slice(0, 200), [onPage]);
  useEffect(() => {
    if (onPage) say({ kind: "pins", to: here.from, url: here.url, pins: pinsShown ? pins : [], hot: pinsShown ? open : null });
  }, [say, here.from, here.url, onPage, pins, pinsShown, open]);
  useEffect(() => { if (pressed) { setScope("page"); setOpen(pressed.id); setAdding(null); } }, [pressed]);

  const note = open === null ? undefined : (onPage?.find((one) => one.id === open) ?? all.list?.notes.find((one) => one.id === open));
  const nameOf = (who: NoteAuthor) => {
    if (who.kind !== "user") return who.name;
    const known = here.people.find((one) => one.accountId === who.accountId);
    return known?.me || (me !== null && who.accountId === me) ? "You" : known?.name ?? who.name;
  };
  const face = (who: NoteAuthor, size: number) => <Face ctx={ctx} who={who} mine={me !== null && who.accountId === me} faces={faces} size={size} />;
  const after = () => Promise.all([page.reload(), all.reload()]);
  const act = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try { await work(); await after(); } catch { setProblem("This was not saved. Try again."); }
  };
  const choose = async () => {
    setProblem(null);
    if (!here.marks) { setAdding({ anchor: null, url: here.url, title: here.title }); return; }
    setChoosing(true);
    const { url, title } = here;
    const anchor = await link.pick();
    setChoosing(false);
    if (anchor) setAdding({ anchor, url, title });
  };
  const aboutPage = () => { link.cancelPick(); setAdding({ anchor: null, url: here.url, title: here.title }); };
  const show = (one: PageNote) => {
    setOpen(one.id);
    if (onPage?.some((each) => each.id === one.id)) { if (pinsShown) say({ kind: "show", to: here.from, id: one.id }); }
    else say({ kind: "go", to: here.from, url: one.page });
  };
  const remove = async (id: string, what: string) => {
    if (await confirm({ title: `Delete this ${what}?`, description: "It is deleted for everybody who uses this Browser. This cannot be undone.", confirmLabel: "Delete", variant: "danger" })) {
      await act(() => page.calls.deleteNote({ id }));
    }
  };

  // RightPlace asks for the place, sends, and tells the person; what was made there is kept as an answer to the note.
  const sendNote = ctx.sdk.dataTypes?.send;
  const sendOn = async (one: PageNote) => {
    setProblem(null);
    const sent = await sendNote?.(handedNote(one, here.resourceId, EVERY_FORM)).catch(() => null);
    if (sent === null) { setProblem("This note could not be sent. Try again."); return; }
    const reply = sent?.state === "done" ? sentReply(sent.label, sent.open) : null;
    if (reply && here.canWrite) await act(() => page.calls.replyToNote({ noteId: one.id, body: reply }));
  };

  const top = (title: string, back?: () => void, tools?: ReactNode) => (
    <header className="comp-page-notes__bar">
      {back && <button type="button" className="comp-page-notes__tool" aria-label="Back to the notes" onClick={back}><ChevronLeft size={18} aria-hidden /></button>}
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
          <p className="comp-page-notes__quote">{adding.anchor?.text || (adding.anchor ? "The part you chose" : "About the whole page")}</p>
          <NoteField people={here.people} placeholder="Write a note. @ names somebody." action="Add note" autoFocus onCancel={() => setAdding(null)}
            onSend={async (body) => {
              const { id } = await page.calls.addNote({ page: adding.url, title: adding.title, anchor: adding.anchor, body });
              setAdding(null);
              if (!pinsShown) void setPinsShown(true);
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
            {sendNote && <button type="button" className="comp-page-notes__tool" aria-label="Send to…" title="Send to…" onClick={() => void sendOn(note)}><Send size={16} aria-hidden /></button>}
            {here.canWrite && <>
              <button type="button" className="comp-page-notes__tool" aria-label={isResolved ? "Open again" : "Resolve"} title={isResolved ? "Open again" : "Resolve"}
                onClick={() => void act(() => page.calls.resolveNote({ noteId: note.id, resolved: !isResolved }))}>{isResolved ? <RotateCcw size={16} aria-hidden /> : <Check size={16} aria-hidden />}</button>
              <button type="button" className="comp-page-notes__tool" aria-label="Delete note" title="Delete note" onClick={() => void remove(note.id, "note")}><Trash2 size={16} aria-hidden /></button>
            </>}
          </span>
        ))}
        <div className="comp-page-notes__body">
          {alert}
          {note.anchor?.text && <p className="comp-page-notes__quote">{note.anchor.text}</p>}
          {missing.has(note.id) && <p className="comp-page-notes__small">This part is not on the page any more.</p>}
          {isResolved && <p className="comp-page-notes__small">Resolved{note.resolvedBy ? ` by ${nameOf(note.resolvedBy)}` : ""}</p>}
          <Said ctx={ctx} face={face(note.author, 26)} author={note.author} name={nameOf(note.author)} at={note.createdAt} body={note.body} people={here.people} />
          {note.replies.map((reply) => (
            <Said key={reply.id} ctx={ctx} face={face(reply.author, 26)} author={reply.author} name={nameOf(reply.author)} at={reply.createdAt} body={reply.body} people={here.people}
              onDelete={here.canWrite ? () => void remove(reply.id, "reply") : undefined} />
          ))}
          {here.canWrite && (
            <NoteField key={note.id} people={here.people} placeholder="Reply" action="Reply"
              onSend={async (body) => { await page.calls.replyToNote({ noteId: note.id, body }); await after(); }} />
          )}
        </div>
      </>
    );
  }

  const listed = shownList.list?.notes.filter((one) => (one.resolvedAt !== null) === resolved);
  return (
    <>
      <header className="comp-page-notes__bar comp-page-notes__site" title={here.url}>
        <span className="comp-page-notes__site-icon">{here.icon ? <img src={here.icon} alt="" width={16} height={16} /> : <Favicon url={here.url} size={16} lookup="site" />}</span>
        <span className="comp-page-notes__title">{here.title || hostOf(here.url) || "Page Notes"}</span>
      </header>
      {here.canWrite && (choosing ? (
        <div className="comp-page-notes__choosing" role="status">
          <span className="comp-page-notes__choosing-text">Click a part of the page to put a note on it.</span>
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
          : listed.map((one) => (
            <Row key={one.id} ctx={ctx} note={one} resourceId={here.resourceId} name={nameOf(one.author)} face={face(one.author, 28)} onOpen={() => show(one)}
              more={[scope === "all" && (one.title || hostOf(one.page)), one.replies.length > 0 && `${one.replies.length} ${one.replies.length === 1 ? "reply" : "replies"}`,
                scope === "page" && missing.has(one.id) && "Not on the page any more"].filter(Boolean).join(" · ")} />
          ))}
      </div>
    </>
  );
}

/** A note in the list. It can be dragged onto another Applet. */
function Row({ ctx, note, resourceId, name, face, more, onOpen }: { ctx: AppletCtx; note: PageNote; resourceId: string; name: string; face: ReactNode; more: string; onOpen(): void }) {
  const row = useRef<HTMLButtonElement>(null);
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
    <button ref={row} type="button" className="comp-page-notes__row" onClick={onOpen} data-rp-data={NOTE_OFFERS}
      data-rp-id={note.id} data-rp-type="browser.note" data-rp-label={preview(note.body).slice(0, 120)} data-rp-source={resourceId}>
      {face}
      <span className="comp-page-notes__row-text">
        <span className="comp-page-notes__row-head"><b>{name}</b><Time at={note.createdAt} /><span className="comp-page-notes__pin" aria-label={`Note ${note.number}`}>{note.number}</span></span>
        <span className="comp-page-notes__row-body">{preview(note.body)}</span>
        {more && <span className="comp-page-notes__small">{more}</span>}
      </span>
    </button>
  );
}

/** Who wrote it. An agent has its own mark, never its person's picture. */
function Face({ ctx, who, mine, faces, size }: { ctx: AppletCtx; who: NoteAuthor; mine: boolean; faces: ReadonlyMap<string, string>; size: number }) {
  if (who.kind === "agent") return <span className="comp-page-notes__robot" style={{ width: size, height: size }} aria-hidden><Bot size={Math.round(size * 0.6)} /></span>;
  const picture = (mine ? faces.get("me") : undefined) ?? faces.get(who.accountId ?? "");
  if (mine && !picture) return <PersonAvatar ctx={ctx} person="me" size={size} />;
  return <Avatar name={who.name} src={picture} size={size} />;
}

function Said({ ctx, face, author, name, at, body, people, onDelete }: { ctx: AppletCtx; face: ReactNode; author: NoteAuthor; name: string; at: number; body: string; people: readonly NotePerson[]; onDelete?(): void }) {
  return (
    <article className="comp-page-notes__said">
      {face}
      <div className="comp-page-notes__said-text">
        <div className="comp-page-notes__row-head">
          <b>{name}</b>{author.kind === "agent" && <span className="comp-page-notes__agent">Agent</span>}<Time at={at} />
          {onDelete && <button type="button" className="comp-page-notes__tool comp-page-notes__said-delete" aria-label="Delete reply" title="Delete reply" onClick={onDelete}><Trash2 size={14} aria-hidden /></button>}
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
      </div>
    </article>
  );
}

function Time({ at }: { at: number }) {
  const date = new Date(at);
  const today = date.toDateString() === new Date().toDateString();
  return (
    <time className="comp-page-notes__small" dateTime={date.toISOString()} title={date.toLocaleString()}>
      {today ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : date.toLocaleDateString([], { month: "short", day: "numeric" })}
    </time>
  );
}

const Lines = () => <div className="comp-page-notes__lines" role="status" aria-label="Loading notes">{[70, 90, 55].map((width) => <i key={width} style={{ width: `${width}%` }} />)}</div>;
