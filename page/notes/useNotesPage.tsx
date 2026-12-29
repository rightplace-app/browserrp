import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BrowserViewEventLike, BrowserViewSdkLike } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { hostOf } from "../address.js";
import { usePeople, useSmallPictures } from "../people.js";
import type { PageSize } from "../size.js";
import { iconsOf, siteOf, type FoundVisit } from "../tabs.js";
import type { NoteAnchor, PageNote } from "./api.js";
import { NOTES_TOPIC, picture, readFromWidget, type FromPage, type Pin } from "./link.js";
import { NotePopup, type Draft } from "./NotePopup.js";
import type { Box } from "./popupPlace.js";
import { useNotes } from "./useNotes.js";
import { usePinsShown } from "./usePinsShown.js";

interface Marks {
  set(args: { viewId: string; marks: Pin[]; hot?: string }): Promise<void>;
  pick(args: { viewId: string }): Promise<NoteAnchor | null>;
  cancelPick(args: { viewId: string }): Promise<void>;
  show(args: { viewId: string; id: string }): Promise<boolean>;
}
const marksOf = (sdk: BrowserViewSdkLike | undefined) => (sdk as { marks?: Marks } | undefined)?.marks;
/** What a RightPlace that knows where a pin is says of it. */
type MarkEvent = { type: "mark"; id: string; at?: Box } | { type: "mark-at"; id: string; at: Box | null } | { type: "marks"; missing: string[] };

/** The pin of a note that is being written. */
const DRAFT = "draft";
/** The website is laid out anew for another width before a part of it is brought into sight. */
const SETTLE_MS = 400;
/** How long a note waits for its page. */
const WAIT_MS = 20_000;

export interface NotesPage {
  /** False: a tool tab, private mode, or no page. Then there are no notes, and the widget hears nothing of this view. */
  enabled: boolean;
  resourceId: string;
  viewId: string | undefined;
  url: string | null;
  title: string;
  loading: boolean;
  /** How the website is shown now, and where, in pixels of this page. */
  size: PageSize;
  room: Box | null;
  view: Box | null;
  go(url: string): void;
  /** Shows the website as it was when this note was left. */
  showAs(size: PageSize, note: number): void;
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
  const [pinAt, setPinAt] = useState<{ id: string; at: Box | null } | null>(null);
  /** This RightPlace says where a pin is. */
  const tellsPlace = useRef(false);
  const typing = useRef(false);
  const close = () => { setOpen(null); setDraft(null); typing.current = false; };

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
    say.current({ kind: "here", from: from.current, resourceId, url, title, icon, marks: !!marksOf(sdk) && !!viewId, size: { width: size.width, zoom: size.zoom }, canWrite, people: named });
    for (const face of faces) say.current({ kind: "face", from: from.current, ...face });
  };
  useEffect(() => {
    if (!enabled || !url) return;
    tell.current();
  }, [enabled, resourceId, viewId, url, title, icon, size.width, size.zoom, canWrite, people, me, facesKey]);
  useEffect(() => {
    if (!enabled) return;
    const id = from.current;
    return () => say.current({ kind: "gone", from: id });
  }, [enabled]);

  // Another page, or another tab: what was open there is not here.
  useEffect(() => { close(); setMissing(new Set()); setPinAt(null); }, [enabled, viewId, url]);

  // ── The pins ──
  const list = notes.list?.notes;
  const opened = draft ? null : list?.find((one) => one.id === open) ?? null;
  // The note that is open keeps its pin, whatever else is shown.
  const stands = (one: PageNote) => one.anchor !== null && (one.view === null || one.view.width === size.width)
    && ((pinsShown && one.resolvedAt === null) || one.id === open || one.id === hotInWidget);
  const pins: Pin[] = (enabled ? list ?? [] : []).filter(stands).slice(0, 199).map((one) => ({ id: one.id, anchor: one.anchor!, label: String(one.number).slice(0, 3) }));
  if (enabled && draft) pins.push({ id: DRAFT, anchor: draft.anchor, label: "+" });
  const pinned = (id: string | null) => id !== null && pins.some((pin) => pin.id === id);
  const hot = draft ? DRAFT : [open, hotInWidget].find(pinned) ?? null;
  const pinsKey = JSON.stringify([pins, hot]);
  useEffect(() => {
    // Marks go with their document: they are given again after each load.
    if (!viewId || loading) return;
    const [marks, stands_] = JSON.parse(pinsKey) as [Pin[], string | null];
    void marksOf(sdk)?.set({ viewId, marks, ...(stands_ ? { hot: stands_ } : {}) }).catch(() => {});
  }, [sdk, viewId, url, loading, pinsKey]);

  // ── Bringing a note into sight ──
  const target = wanted ? list?.find((one) => one.id === wanted.id) : undefined;
  useEffect(() => {
    if (!wanted || !target || loading) return;
    // At another width first: its pins stand only there.
    if (target.view && (target.view.width !== size.width || target.view.zoom !== size.zoom)) { now.current.showAs(target.view, target.number); return; }
    if (wanted.popup) { setDraft(null); setOpen(target.id); }
    setWanted(null);
    const view = now.current.viewId;
    if (target.anchor && view) window.setTimeout(() => void marksOf(sdk)?.show({ viewId: view, id: target.id }).catch(() => {}), SETTLE_MS);
  }, [wanted, target, loading, size.width, size.zoom, sdk]);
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
          setPinAt(null);
          setDraft({ anchor, url: at, title: name });
          now.current.takeKeyboard();
        };
        void ((view && marksOf(sdk)?.pick({ viewId: view })) || Promise.resolve(null)).then(chosen, () => chosen(null));
      }
    });
  }, [views, enabled, sdk]);

  const bring = useRef<(id: string, url: string, popup: boolean) => void>(() => {});
  bring.current = (id, page, popup) => {
    setWanted({ id, popup });
    if (!list?.some((one) => one.id === id)) shown.go(page);
  };

  const side = useRef<NotesPageSide>({
    open: (id, page) => bring.current(id, page, true),
    arrived: () => {
      if (!now.current.enabled) return;
      setArrivals((times) => times + 1);
      say.current({ kind: "arrived", from: from.current });
    },
    heard: (id, event) => {
      if (!now.current.enabled || id !== now.current.viewId) return;
      const said = event as MarkEvent | { type: "focus" };
      if (said.type === "mark") {
        if (said.at) { tellsPlace.current = true; setPinAt({ id: said.id, at: said.at }); }
        if (said.id === DRAFT || typing.current) return;
        setDraft(null);
        setOpen(said.id);
        now.current.takeKeyboard();
      } else if (said.type === "mark-at") {
        tellsPlace.current = true;
        setPinAt({ id: said.id, at: said.at });
      } else if (said.type === "marks") {
        setMissing(new Set(said.missing));
        say.current({ kind: "missing", from: from.current, ids: said.missing });
      } else if (said.type === "focus" && !typing.current) {
        // A press elsewhere on the website closes the small window, unless something is written in it.
        close();
      }
    },
  });

  const about = draft ? DRAFT : open;
  const pin = pinned(about) && !missing.has(about!) ? (pinAt?.id === about ? pinAt.at : null) : null;
  const popup = enabled && shown.room && shown.view && (draft || opened) ? (
    <NotePopup key={about} ctx={ctx} note={opened} draft={draft} size={size} room={shown.room} view={shown.view} pin={pin}
      away={tellsPlace.current && pinned(about) && !missing.has(about!) && pin === null}
      people={named} me={notes.list?.me ?? me?.accountId ?? null} faces={new Map(faces.map((one) => [one.who, one.picture]))} canWrite={canWrite}
      missing={missing.has(about!)} calls={notes.calls} after={notes.reload}
      onAdded={(id) => {
        typing.current = false;
        if (!pinsShown) void setPinsShown(true);
        // Its pin stands where the new one stood.
        setPinAt((last) => (last?.id === DRAFT ? { ...last, id } : last));
        setDraft(null);
        setOpen(id);
      }}
      onTyping={(on) => { typing.current = on; }} onClose={close} />
  ) : null;
  return { side: side.current, popup };
}
