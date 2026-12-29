import { useEffect, useMemo, useRef, useState } from "react";
import type { BrowserViewEventLike, BrowserViewSdkLike } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { hostOf } from "../address.js";
import { usePeople, useSmallPictures } from "../people.js";
import { iconsOf, siteOf, type FoundVisit } from "../tabs.js";
import type { NoteAnchor } from "./api.js";
import { NOTES_TOPIC, picture, readFromWidget, type FromPage, type Pin } from "./link.js";

interface Marks {
  set(args: { viewId: string; marks: Pin[]; hot?: string }): Promise<void>;
  pick(args: { viewId: string }): Promise<NoteAnchor | null>;
  cancelPick(args: { viewId: string }): Promise<void>;
  show(args: { viewId: string; id: string }): Promise<boolean>;
}
const marksOf = (sdk: BrowserViewSdkLike | undefined) => (sdk as { marks?: Marks } | undefined)?.marks;

export interface NotesPage {
  /** False: a tool tab, private mode, or no page. Then the widget hears nothing of this view. */
  enabled: boolean;
  resourceId: string;
  viewId: string | undefined;
  url: string | null;
  title: string;
  loading: boolean;
  go(url: string): void;
}

export interface NotesPageSide {
  /** What a view of this page reports. */
  heard(viewId: string | undefined, event: BrowserViewEventLike): void;
  /** Open this note in the widget. */
  open(id: string): void;
  /** Rows came from another computer: the widget reads again. */
  arrived(): void;
}

/** This Browser page's side of the notes: it says what it shows, draws the pins and lets a part be chosen. */
export function useNotesPage(ctx: AppletCtx, sdk: BrowserViewSdkLike | undefined, shown: NotesPage): NotesPageSide {
  const { views } = ctx;
  const { people, me } = usePeople(ctx);
  const from = useRef("");
  from.current ||= crypto.randomUUID();
  const now = useRef(shown);
  now.current = shown;
  /** The pins the widget gave, and the address they are for. */
  const pins = useRef<{ url: string; pins: Pin[]; hot: string | null }>({ url: "", pins: [], hot: null });
  const { enabled, resourceId, viewId, url, title, loading } = shown;
  const canWrite = (ctx as { resource?: { access?: string } }).resource?.access !== "read";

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

  const say = useRef<(message: FromPage) => void>(() => {});
  say.current = (message) => views?.post(NOTES_TOPIC, message);
  const tell = useRef(() => {});
  tell.current = () => {
    if (!enabled || !url) return;
    say.current({
      kind: "here", from: from.current, resourceId, url, title, icon, marks: !!marksOf(sdk) && !!viewId, canWrite,
      people: people.slice(0, 200).map((one) => ({ accountId: one.accountId, name: one.name, me: one.accountId === me?.accountId })),
    });
    for (const face of faces) say.current({ kind: "face", from: from.current, ...face });
  };
  const draw = useRef(() => {});
  draw.current = () => {
    const { viewId: view, url: at, loading: busy, enabled: on } = now.current;
    if (!view || busy) return;
    const own = on && at === pins.current.url ? pins.current : { pins: [], hot: null };
    void marksOf(sdk)?.set({ viewId: view, marks: own.pins, hot: own.hot ?? undefined }).catch(() => {});
  };

  useEffect(() => {
    if (!enabled || !url) return;
    tell.current();
  }, [enabled, resourceId, viewId, url, title, icon, canWrite, people, me, facesKey]);
  useEffect(() => {
    if (!enabled) return;
    const id = from.current;
    return () => say.current({ kind: "gone", from: id });
  }, [enabled]);
  // Marks go with their document.
  useEffect(() => { if (!loading) draw.current(); }, [enabled, viewId, url, loading]);

  useEffect(() => {
    if (!views || !enabled) return;
    return views.on(NOTES_TOPIC, (data) => {
      const said = readFromWidget(data, from.current);
      const view = now.current.viewId;
      if (!said) return;
      if (said.kind === "hello") tell.current();
      else if (said.kind === "go") now.current.go(said.url);
      else if (said.kind === "pins") { pins.current = said; draw.current(); }
      else if (!view) { if (said.kind === "pick") say.current({ kind: "picked", from: from.current, anchor: null }); }
      else if (said.kind === "show") void marksOf(sdk)?.show({ viewId: view, id: said.id }).catch(() => {});
      else if (said.kind === "cancelPick") void marksOf(sdk)?.cancelPick({ viewId: view }).catch(() => {});
      else if (said.kind === "pick") {
        const answer = (anchor: NoteAnchor | null) => say.current({ kind: "picked", from: from.current, anchor });
        void (marksOf(sdk)?.pick({ viewId: view }) ?? Promise.resolve(null)).then(answer, () => answer(null));
      }
    });
  }, [views, enabled, sdk]);

  const side = useRef<NotesPageSide>({ open: (id) => say.current({ kind: "pressed", from: from.current, id }), arrived: () => {
    if (now.current.enabled) say.current({ kind: "arrived", from: from.current });
  }, heard: (id, event) => {
    if (!now.current.enabled || id !== now.current.viewId) return;
    if (event.type === "mark") say.current({ kind: "pressed", from: from.current, id: event.id });
    else if (event.type === "marks") say.current({ kind: "missing", from: from.current, ids: event.missing });
  } });
  return side.current;
}
