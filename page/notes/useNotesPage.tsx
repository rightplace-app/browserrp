import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BrowserViewEventLike, BrowserViewSdkLike } from "@rightplace/ui";
import { parseResourceLink, type AppletCtx } from "@rightplace/applet-sdk/v2";
import { hostOf } from "../address.js";
import { usePeople, useSmallPictures } from "../people.js";
import { near, noteView, type PageSize } from "../size.js";
import { iconsOf, siteOf, type FoundVisit } from "../tabs.js";
import { givenOf, type CardSize, type NoteAnchor, type NotePicture, type PageNote, type TakenPicture } from "./api.js";
import { lookOf, noteCard, withoutPictures, withoutSize, type Card, type CardAct } from "./card.js";
import { DeleteQuestion } from "./DeleteQuestion.js";
import { NOTES_TOPIC, picture, readFromWidget, type FromPage, type Pin } from "./link.js";
import { PictureWindow } from "./NotePicture.js";
import { NotePopup, POPUP_WIDTH, type Draft } from "./NotePopup.js";
import { stored, type Mention } from "./noteText.js";
import { roomBeside, standsOutside, type Box } from "./popupPlace.js";
import { useNotes } from "./useNotes.js";
import { usePinsShown } from "./usePinsShown.js";

interface Marks {
  set(args: { viewId: string; marks: Pin[]; hot?: string }): Promise<void>;
  /** Draws the card on the website, right over the number, and lets it move with the page. An older RightPlace lacks it. */
  card?(args: { viewId: string; id: string; card: Card | null }): Promise<void>;
  /** Pictures the part a mark stands at, right after a press in its card. An older RightPlace lacks it. */
  picture?(args: { viewId: string; id: string }): Promise<TakenPicture>;
  /** Where a mark is on the part of the website that is seen, each from 0 to 1. One that has it takes a picture after a press on the mark too. */
  place?(args: { viewId: string; id: string }): Promise<{ x: number; y: number } | null>;
  pick(args: { viewId: string }): Promise<NoteAnchor | null>;
  cancelPick(args: { viewId: string }): Promise<void>;
  show(args: { viewId: string; id: string }): Promise<boolean>;
}
const marksOf = (sdk: BrowserViewSdkLike | undefined) => (sdk as { marks?: Marks } | undefined)?.marks;
type MarkEvent = { type: "mark"; id: string } | ({ type: "mark-card"; id: string } & CardAct) | { type: "marks"; missing: string[] };

/** The pin of a note that is being written. */
const DRAFT = "draft";
/** Why there is no picture. */
function notTaken(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error);
  if (/not_shown/.test(code)) return "This part is not on the screen now. Scroll to it and try again.";
  if (/needs_press/.test(code)) return "Press Take screenshot again.";
  if (/not found|unknown/i.test(code)) return "Update RightPlace to take screenshots.";
  return "The screenshot could not be taken. Try again.";
}

/** The website is laid out anew for another width before a part of it is brought into sight. */
const SETTLE_MS = 400;
/** How long a note waits for its page. */
const WAIT_MS = 20_000;
/** A view that has just been opened takes no pins yet: they are given again, this often and this far apart. */
const GIVE_TIMES = 10;
const GIVE_AGAIN_MS = 400;

export interface NotesPage {
  /** False: a tool tab, private mode, or no page. Then there are no notes, and the widget hears nothing of this view. */
  enabled: boolean;
  resourceId: string;
  viewId: string | undefined;
  url: string | null;
  title: string;
  loading: boolean;
  /** Grows each time a page was loaded. */
  loads: number;
  /** How the website is shown now, and where, in pixels of this page. */
  size: PageSize;
  /** How much of the website is seen from top to bottom, in its own pixels; null where it fills the page. */
  height: number | null;
  /** 1 is the website's own size: the pins stay as large whatever it is. */
  zoom: number;
  room: Box | null;
  view: Box | null;
  go(url: string): void;
  /** Shows the website as it was when this note was left. */
  showAs(size: { width: number; height: number | null; zoom: number | null }, note: number): void;
  /** A note stands beside the website: it moves aside for so many pixels. 0: none. */
  makeRoom(beside: number): void;
  /** Takes the keyboard from the website. */
  takeKeyboard(): void;
}

export interface NotesPageSide {
  /** What a view of this page reports. */
  heard(viewId: string | undefined, event: BrowserViewEventLike): void;
  /** Opens this note beside its pin; `url` is its page. */
  open(id: string, url: string): void;
  /** Rows came from another computer: what is shown is read again, here and in the widget. */
  arrived(): void;
}

/**
 * The notes of the website this Browser page shows: their pins, the small window beside one, and what the widget is told.
 */
export function useNotesPage(ctx: AppletCtx, sdk: BrowserViewSdkLike | undefined, shown: NotesPage): { side: NotesPageSide; popup: ReactNode } {
  const { views } = ctx;
  const { people, me } = usePeople(ctx);
  const from = useRef("");
  from.current ||= crypto.randomUUID();
  const now = useRef(shown);
  now.current = shown;
  const { enabled, resourceId, viewId, url, title, loading, size } = shown;
  const canWrite = (ctx as { resource?: { access?: string } }).resource?.access !== "read";

  const [arrivals, setArrivals] = useState(0);
  const notes = useNotes(ctx, resourceId, url, arrivals, enabled && url !== null);
  const [pinsShown, setPinsShown] = usePinsShown(ctx);
  /** The note in the small window, and the one that is open in the widget. */
  const [open, setOpen] = useState<string | null>(null);
  const [hotInWidget, setHotInWidget] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** A note to bring into sight once its page and its pins are there. */
  const [wanted, setWanted] = useState<{ id: string; popup: boolean } | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  /** What the card says of the text that was sent last. */
  const [answer, setAnswer] = useState<{ n: number; alert: string | null }>({ n: 0, alert: null });
  /** A card RightPlace would not draw: the note is shown in the small window. */
  const [refused, setRefused] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ id: string; what: "note" | "reply" } | null>(null);
  /** The screenshot that goes with the text being written, and the note it is for. */
  const [taken, setTaken] = useState<{ of: string; picture: TakenPicture } | null>(null);
  /** Outside the website a screenshot is taken by a press on the number: RightPlace takes none after a click in the app. */
  const [aims, setAims] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState<NotePicture | null>(null);
  /** The size the card was dragged to here, until it is read back. */
  const [sized, setSized] = useState<CardSize | null>(null);
  /** What is written on the website and not sent. */
  const written = useRef<{ of: string; text: string; mentions: Mention[] } | null>(null);
  const aiming = useRef(false);
  aiming.current = aims !== null;
  const kept = useRef(taken);
  kept.current = taken;
  const typing = useRef(false);
  const close = () => { setOpen(null); setDraft(null); setAsking(null); typing.current = false; };

  // The icon RightPlace keeps for the site, from its history: it is there once the page was loaded.
  const site = url ? siteOf(url) : "";
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !url || loading) return;
    let live = true;
    const ask = (sdk as { suggest?(args: { text: string; limit: number }): Promise<FoundVisit[]> } | undefined)?.suggest;
    void ask?.({ text: hostOf(url), limit: 20 }).then((visits) => { if (live) setIcon(picture(iconsOf(visits).get(site))); }, () => {});
    return () => { live = false; };
  }, [enabled, loading, sdk, site]);
  useEffect(() => setIcon(null), [site]);

  // The widget belongs to no Resource, so RightPlace does not tell it who these people are.
  const own = me?.picture ?? null;
  const pictured = useMemo(() => people.flatMap((one) => (one.picture ? [{ who: one.accountId, from: one.picture }] : [])).slice(0, 50).concat(own ? [{ who: "me", from: own }] : []), [people, own]);
  const small = useSmallPictures(pictured.map((one) => one.from));
  const faces = pictured.flatMap(({ who, from: source }) => { const drawn = picture(small.get(source)); return drawn ? [{ who, picture: drawn }] : []; });
  const facesKey = faces.map((one) => `${one.who}:${one.picture.length}`).join();
  const named = people.slice(0, 200).map((one) => ({ accountId: one.accountId, name: one.name, me: one.accountId === me?.accountId }));

  const say = useRef<(message: FromPage) => void>(() => {});
  say.current = (message) => views?.post(NOTES_TOPIC, message);
  const tell = useRef(() => {});
  tell.current = () => {
    if (!enabled || !url) return;
    say.current({ kind: "here", from: from.current, resourceId, url, title, icon, marks: !!marksOf(sdk) && !!viewId, areas: !!marksOf(sdk)?.picture, size: { width: size.width, height: shown.height, zoom: size.zoom }, canWrite, people: named });
    for (const face of faces) say.current({ kind: "face", from: from.current, ...face });
  };
  useEffect(() => {
    if (!enabled || !url) return;
    tell.current();
  }, [enabled, resourceId, viewId, url, title, icon, size.width, shown.height, size.zoom, canWrite, people, me, facesKey]);
  useEffect(() => {
    if (!enabled) return;
    const id = from.current;
    return () => say.current({ kind: "gone", from: id });
  }, [enabled]);

  // Another page, or another tab: what was open there is not here.
  useEffect(() => { close(); setMissing(new Set()); setRefused(null); }, [enabled, viewId, url]);

  // ── The pins ──
  const list = notes.list?.notes;
  const opened = draft ? null : list?.find((one) => one.id === open) ?? null;
  // The note that is open keeps its pin, whatever else is shown.
  const stands = (one: PageNote) => one.anchor !== null && (one.view === null || near(one.view.width, size.width))
    && ((pinsShown && one.resolvedAt === null) || one.id === open || one.id === hotInWidget);
  const pins: Pin[] = (enabled ? list ?? [] : []).filter(stands).slice(0, 199).map((one) => ({ id: one.id, anchor: one.anchor!, label: String(one.number).slice(0, 3) }));
  if (enabled && draft) pins.push({ id: DRAFT, anchor: draft.anchor, label: "+" });
  const pinned = (id: string | null) => id !== null && pins.some((pin) => pin.id === id);
  const hot = draft ? DRAFT : [open, hotInWidget].find(pinned) ?? null;
  const pinsKey = JSON.stringify([pins, hot]);
  const drawn = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    // Marks go with their document: they are given again after each load.
    if (!viewId || loading) return;
    const [marks, stands_] = JSON.parse(pinsKey) as [Pin[], string | null];
    const give = (pins: Pin[]) => marksOf(sdk)?.set({ viewId, marks: pins, ...(stands_ ? { hot: stands_ } : {}) }) ?? Promise.resolve();
    // An older RightPlace takes no area: its note stands at the corner alone.
    const plain = () => give(marks.map((pin) => ({ ...pin, anchor: { ...pin.anchor, width: undefined, height: undefined } })));
    let live = true;
    const giveAll = async () => {
      for (let time = 1; live; time += 1) {
        try { await give(marks).catch((error) => (marks.some((pin) => pin.anchor.width) ? plain() : Promise.reject(error))); return; } catch {
          if (time >= GIVE_TIMES) return;
          await new Promise((done) => window.setTimeout(done, GIVE_AGAIN_MS));
        }
      }
    };
    drawn.current = giveAll();
    return () => { live = false; };
  }, [sdk, viewId, url, loading, shown.loads, pinsKey, shown.zoom]);

  // ── The conversation over its number ──
  const about = draft ? DRAFT : open;
  /** The app is older than this page: its card knows no size, or no pictures either. The first form it takes is given from then on. */
  const form = useRef(0);
  // Inside the website, or outside where that is too narrow. What is being written is not lost: it goes along, or the note stays.
  const stood = useRef<{ of: string | null; outside: boolean }>({ of: null, outside: false });
  const narrow = shown.view !== null && standsOutside(shown.view.width, stood.current.outside);
  if (stood.current.of !== about) stood.current = { of: about, outside: about !== null && narrow };
  else if (narrow && !stood.current.outside && form.current === 0) stood.current = { of: about, outside: true };
  else if (!narrow && stood.current.outside && !typing.current) stood.current = { of: about, outside: false };
  const { outside } = stood.current;
  const [pinAt, setPinAt] = useState<number | null>(null);
  const withIt = taken?.of === about ? taken.picture : null;
  const drop = (sent = false) => {
    if (!sent && kept.current) void notes.calls.discardPicture({ file: kept.current.picture.file }).catch(() => {});
    kept.current = null;
    setTaken(null);
  };
  const dropped = useRef(drop);
  dropped.current = drop;
  const reader = notes.list?.me ?? me?.accountId ?? null;
  const look = useMemo(() => lookOf(document), [about]);
  const pictures = new Map(faces.map((one) => [one.who, one.picture]));
  const onPage = enabled && !outside && !!marksOf(sdk)?.card && pinned(about) && !missing.has(about!) && refused !== about && (draft !== null || opened !== null);
  const cardKey = onPage
    ? JSON.stringify([about, noteCard({ note: opened, draft, people: named, me: reader, faces: pictures, canWrite, canPicture: !!marksOf(sdk)?.picture, taken: withIt, alert: answer.alert, answered: answer.n, size: sized ?? notes.list?.card, look })])
    : null;
  const cardShown = useRef<string | null>(null);
  useEffect(() => {
    const marks = marksOf(sdk);
    if (!marks?.card || !viewId || loading) return;
    if (cardKey === null) {
      const last = cardShown.current;
      cardShown.current = null;
      if (last !== null) void marks.card({ viewId, id: last, card: null }).catch(() => {});
      return;
    }
    const [id, card] = JSON.parse(cardKey) as [string, Card];
    cardShown.current = id;
    // Its number has to be there first.
    const give = async () => {
      const forms = [card, withoutSize(card), withoutPictures(withoutSize(card))];
      for (let at = form.current; ; at += 1) {
        try { await marks.card!({ viewId, id, card: forms[at] }); form.current = at; return; } catch (error) {
          if (at === forms.length - 1 || cardShown.current !== id) throw error;
        }
      }
    };
    void drawn.current.then(give).catch(() => {
      // The app is older than its Core UI: the small window has the note, and the keyboard.
      if (cardShown.current !== id) return;
      cardShown.current = null;
      setRefused(id);
      now.current.takeKeyboard();
    });
  }, [sdk, viewId, loading, cardKey]);
  // Outside, it is this page that has the keyboard, and it stands as high as its number.
  useEffect(() => {
    if (!outside || about === null) return;
    now.current.takeKeyboard();
    let live = true;
    setPinAt(null);
    // A website that was just made narrower lays itself out first, and may be scrolled to the number.
    const timer = window.setTimeout(() => {
      if (viewId) void marksOf(sdk)?.place?.({ viewId, id: about }).then((at) => { if (live && at) setPinAt(at.y); }, () => {});
    }, SETTLE_MS);
    return () => { live = false; window.clearTimeout(timer); };
  }, [outside, about, sdk, viewId]);
  // Another note, or a new one: nothing was sent from it yet.
  useEffect(() => {
    setAnswer({ n: 0, alert: null });
    setAsking(null);
    setAims(null);
    // A picture whose text was never sent goes with it.
    return () => {
      written.current = null; if (kept.current?.of === about) dropped.current();
    };
  }, [about]);

  const added = (id: string) => {
    typing.current = false;
    if (!pinsShown) void setPinsShown(true);
    setDraft(null);
    setOpen(id);
  };
  const remove = async (id: string, what: "note" | "reply") => {
    try {
      await notes.calls.deleteNote({ id });
      await notes.reload();
      if (what === "note") close();
    } catch {
      setAnswer((last) => ({ ...last, alert: "This was not saved. Try again." }));
    }
  };
  const resize = (size: CardSize) => {
    setSized(size);
    if (canWrite) void notes.calls.sizeNoteCard(size).then(notes.reload).then(() => setSized((last) => (last === size ? null : last)), () => {});
  };
  const take = () => {
    setAims(null);
    if (!about || !viewId) return;
    void marksOf(sdk)?.picture?.({ viewId, id: about }).then((picture) => {
      // The person went on meanwhile.
      if (stood.current.of !== about) { void notes.calls.discardPicture({ file: picture.file }).catch(() => {}); return; }
      drop();
      kept.current = { of: about, picture };
      setTaken(kept.current);
      setAnswer((last) => ({ ...last, alert: null }));
    }, (error) => setAnswer((last) => ({ ...last, alert: notTaken(error) })));
  };
  const beside = enabled && outside && about !== null ? roomBeside((sized ?? notes.list?.card)?.width ?? POPUP_WIDTH) : 0;
  useEffect(() => { now.current.makeRoom(beside); }, [beside]);
  const pressed = useRef<(id: string) => boolean>(() => false);
  pressed.current = (id) => { if (aims === null || id !== aims) return false; take(); return true; };
  const act = useRef<(did: CardAct) => void>(() => {});
  act.current = (did) => {
    const saved = async (n: number, work: () => Promise<unknown>) => {
      try {
        await work();
        await notes.reload();
        setAnswer({ n, alert: null });
      } catch {
        setAnswer({ n, alert: "This was not saved. Try again." });
      }
    };
    if (did.action === "close") close();
    else if (did.action === "link") {
      // RightPlace opens one of its own places only after a click in this window, and a press on the website is none.
      void ctx.sdk.openExternal?.(did.href).catch(() => {
        if (parseResourceLink(did.href)) setAnswer((last) => ({ ...last, alert: "Open this link in Page Notes, in the right panel." }));
      });
    }
    else if (did.action === "size") resize({ width: did.width, height: did.height });
    else if (did.action === "text") { if (about) written.current = { of: about, text: did.text, mentions: did.mentions.map((one) => ({ token: one.token, accountId: one.id })) }; }
    else if (did.action === "send") {
      const body = stored(did.text, did.mentions.map((one) => ({ token: one.token, accountId: one.id })));
      const withPicture = withIt ? { picture: givenOf(withIt) } : {};
      if (draft) {
        void saved(did.n, async () => {
          const { id } = await notes.calls.addNote({ page: draft.url, title: draft.title, anchor: draft.anchor, view: noteView(size, shown.height), body, ...withPicture });
          drop(true);
          await notes.reload();
          added(id);
        });
      } else if (opened) {
        void saved(did.n, async () => {
          await notes.calls.replyToNote({ noteId: opened.id, body, ...withPicture });
          drop(true);
        });
      }
    } else if (did.button === "take") take();
    else if (did.button === "untake") drop();
    else if (did.button === "taken" && withIt) setEnlarged({ id: withIt.file, ...withIt });
    else if (did.button === "picture" && opened) {
      setEnlarged((did.entry === opened.id ? opened.picture : opened.replies.find((one) => one.id === did.entry)?.picture) ?? null);
    } else if (opened) {
      if (did.button === "delete") setAsking(did.entry ? { id: did.entry, what: "reply" } : { id: opened.id, what: "note" });
      else void saved(answer.n, () => notes.calls.resolveNote({ noteId: opened.id, resolved: did.button === "resolve" }));
    }
  };

  // ── Bringing a note into sight ──
  const target = wanted ? list?.find((one) => one.id === wanted.id) : undefined;
  useEffect(() => {
    if (!wanted || !target || loading) return;
    // At another width first: its pins stand only there.
    const { view: left } = target;
    if (left && (left.width !== size.width || left.zoom !== size.zoom || (left.height != null && left.height !== size.height))) {
      now.current.showAs({ width: left.width, height: left.height ?? null, zoom: left.zoom }, target.number);
      return;
    }
    if (wanted.popup) { setDraft(null); setOpen(target.id); }
    // The conversation of another note would lie over this one.
    else setOpen((last) => (last === target.id ? last : null));
    setWanted(null);
    const view = now.current.viewId;
    if (target.anchor && view) window.setTimeout(() => void marksOf(sdk)?.show({ viewId: view, id: target.id }).catch(() => {}), SETTLE_MS);
  }, [wanted, target, loading, size.width, size.height, size.zoom, sdk]);
  // A note that is gone, or a page that does not load: it is not waited for.
  useEffect(() => {
    if (!wanted) return;
    const timer = window.setTimeout(() => setWanted(null), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [wanted]);

  // ── What the widget asks ──
  useEffect(() => {
    if (!views || !enabled) return;
    return views.on(NOTES_TOPIC, (data) => {
      const said = readFromWidget(data, from.current);
      if (!said) return;
      const { viewId: view, url: at, title: name } = now.current;
      if (said.kind === "hello") tell.current();
      else if (said.kind === "hot") setHotInWidget(said.id);
      else if (said.kind === "show") bring.current(said.id, said.url, false);
      else if (said.kind === "cancelPick") { if (view) void marksOf(sdk)?.cancelPick({ viewId: view }).catch(() => {}); }
      else if (said.kind === "pick") {
        const chosen = (anchor: NoteAnchor | null) => {
          say.current({ kind: "picked", from: from.current });
          if (!anchor || !at || now.current.url !== at) return;
          setOpen(null);
          setRefused(null);
          // One of the part that was chosen before.
          dropped.current();
          setDraft({ anchor, url: at, title: name });
          // The card is on the website and takes the keyboard there.
          if (!marksOf(sdk)?.card) now.current.takeKeyboard();
        };
        void ((view && marksOf(sdk)?.pick({ viewId: view })) || Promise.resolve(null)).then(chosen, () => chosen(null));
      }
    });
  }, [views, enabled, sdk]);

  const bring = useRef<(id: string, url: string, popup: boolean) => void>(() => {});
  bring.current = (id, page, popup) => {
    setWanted({ id, popup });
    // Its page may be here with its notes not read yet.
    const plain = (address: string | null) => address?.replace(/#.*$/, "").replace(/\/$/, "");
    if (!list?.some((one) => one.id === id) && plain(url) !== plain(page)) shown.go(page);
  };

  const carry = useRef(() => notes.calls.carryPictures({}));
  carry.current = () => notes.calls.carryPictures({});
  const side = useRef<NotesPageSide>({
    open: (id, page) => bring.current(id, page, true),
    arrived: () => {
      if (!now.current.enabled) return;
      setArrivals((times) => times + 1);
      // A note that was deleted elsewhere may have left its picture here.
      void carry.current().catch(() => {});
      say.current({ kind: "arrived", from: from.current });
    },
    heard: (id, event) => {
      if (!now.current.enabled || id !== now.current.viewId) return;
      const said = event as MarkEvent | { type: "focus" };
      if (said.type === "mark" && pressed.current(said.id)) return;
      if (said.type === "mark") {
        if (said.id === DRAFT || typing.current) return;
        setRefused(null);
        setDraft(null);
        setOpen(said.id);
        if (!marksOf(sdk)?.card) now.current.takeKeyboard();
      } else if (said.type === "mark-card") {
        if (said.id === cardShown.current) act.current(said);
      } else if (said.type === "marks") {
        setMissing(new Set(said.missing));
        say.current({ kind: "missing", from: from.current, ids: said.missing });
      } else if (said.type === "focus" && !typing.current && !aiming.current && cardShown.current === null) {
        // A press on the website closes the small window, unless something is written in it. A card closes itself.
        close();
      }
    },
  });

  const popup = (
    <>
      {enabled && !onPage && shown.room && shown.view && (draft || opened) && (
        <NotePopup key={about} ctx={ctx} note={opened} draft={draft} size={size} height={shown.height} room={shown.room} view={shown.view}
          people={named} me={reader} faces={pictures} canWrite={canWrite} missing={missing.has(about!)} calls={notes.calls} after={notes.reload}
          own={sized ?? notes.list?.card ?? null} onSize={resize} onSizing={setSized} pin={outside ? pinAt : null} first={written.current?.of === about ? written.current : null}
          picture={marksOf(sdk)?.place && pinned(about) && !missing.has(about!) ? { taken: withIt, problem: answer.alert, aims: aims === about, take: () => setAims((last) => (last === about ? null : about)), drop: () => drop(), sent: () => drop(true), enlarge: () => { if (withIt) setEnlarged({ id: withIt.file, ...withIt }); } } : null}
          onAdded={added} onTyping={(on) => { typing.current = on; }} onClose={close} />
      )}
      {enlarged && <PictureWindow ctx={ctx} calls={notes.calls} picture={enlarged} onClose={() => setEnlarged(null)} />}
      {asking && (
        <DeleteQuestion key={asking.id} what={asking.what} onAnswer={(yes) => {
          setAsking(null);
          if (yes) void remove(asking.id, asking.what);
        }} />
      )}
    </>
  );
  return { side: side.current, popup };
}
