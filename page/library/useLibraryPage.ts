// The Browser page's side of the Browser widget: it says what is shown, opens what is pressed there, and keeps the star.
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { isWebAddress } from "../address.js";
import { libraryOf, type Bookmark } from "./api.js";
import { LIBRARY_TOPIC, readFromLibrary, type FromBrowser } from "./link.js";
import { bookmarkOf } from "./lists.js";

interface Input {
  /** The page is in front and its tabs are read. */
  enabled: boolean;
  url: string | null;
  title: string;
  open(url: string, newTab: boolean): void;
}

/** `starred`: undefined where this RightPlace keeps no bookmarks. */
export function useLibraryPage(ctx: AppletCtx, { enabled, url, title, open }: Input): { starred: boolean | undefined; star(): Promise<void> } {
  const { views } = ctx;
  const me = useRef(`browser-${Math.random().toString(36).slice(2)}`);
  const [items, setItems] = useState<Bookmark[] | null>(null);
  const now = useRef({ url, title, open });
  now.current = { url, title, open };
  const say = useCallback((message: FromBrowser) => views?.post(LIBRARY_TOPIC, message), [views]);
  const read = useCallback(() => {
    void libraryOf(ctx.sdk)?.bookmarks.list().then(setItems, () => setItems(null));
  }, [ctx.sdk]);

  useEffect(() => { if (enabled) read(); }, [enabled, read]);
  useEffect(() => { if (enabled) say({ kind: "here", from: me.current, url, title }); }, [enabled, say, url, title]);
  useEffect(() => {
    if (!views || !enabled) return;
    const off = views.on(LIBRARY_TOPIC, (data) => {
      const told = readFromLibrary(data, me.current);
      if (told?.kind === "hello") say({ kind: "here", from: me.current, url: now.current.url, title: now.current.title });
      else if (told?.kind === "changed") read();
      else if (told?.kind === "open") now.current.open(told.url, told.newTab);
    });
    return () => { off(); say({ kind: "gone", from: me.current }); };
  }, [views, enabled, read, say]);

  const busy = useRef(false);
  const star = useCallback(async () => {
    const library = libraryOf(ctx.sdk);
    const { url: at, title: name } = now.current;
    if (!library || !isWebAddress(at) || busy.current) return;
    busy.current = true;
    try {
      const kept = bookmarkOf(await library.bookmarks.list(), at);
      await (kept ? library.bookmarks.remove({ id: kept.id }) : library.bookmarks.add({ kind: "link", title: name || at, url: at }));
      say({ kind: "changed" });
    } finally {
      busy.current = false;
      read();
    }
  }, [ctx.sdk, read, say]);

  return { starred: items && isWebAddress(url) ? bookmarkOf(items, url) !== null : undefined, star };
}
