import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { NOTES_CHANGED, notesOf, type NoteList } from "./api.js";

/** What another view of this window changed is told at once; this is for a time when nothing tells. */
const LOOK_MS = 60_000;

/**
 * The notes of one Browser, on `page` or on all pages (null), kept current. `list` null: not read yet. `arrived`: read again when
 * it changes. `on` false: nothing is read.
 */
export function useNotes(ctx: AppletCtx, resourceId: string, page: string | null, arrived: number, on = true) {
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
  useEffect(() => { setFailed(false); if (on) void reload(); }, [reload, page, arrived, on]);
  // A refusal right after RightPlace started passes by itself.
  useEffect(() => {
    if (!failed || !on) return;
    const timer = setTimeout(() => void reload(), 4000);
    return () => clearTimeout(timer);
  });
  useEffect(() => {
    if (!on) return;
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
  }, [ctx, reload, resourceId, on]);
  return { calls, list: on && read && read.of === page ? read.list : null, failed, reload };
}
