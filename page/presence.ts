import { useEffect, useMemo, useRef, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { hostOf } from "./address.js";
import type { BrowserTab } from "./tabs.js";
import type { CommonTabs } from "./tabStore.js";

/** Who looks at which tab's website now. Nothing of it is stored, and an address is never sent: only the tab. */
interface Here {
  v: 1;
  who: string;
  tab: string;
}
interface Peer {
  peerId: string;
  state: unknown;
}
interface Stream {
  set(value: Here | null): Promise<void>;
  subscribe(listener: (snapshot: { status: string; peers: Peer[] }) => void): () => void;
  close(): Promise<void>;
}
interface Live {
  open(stream: string): Promise<Stream>;
}

const STREAM = "tabs";
/** A closed or refused stream is asked for again after this long. */
const AGAIN_MS = 30_000;
const MOST_ID = 64;
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MOST_ID;

/** The website of an address, the same with and without `www.`. */
const siteOf = (url: string | null | undefined): string => hostOf(url ?? "").replace(/^www\./, "");

/** The tab to tell the others: one they have too, while this person is on the website it is for. */
export function tabToTell(tab: BrowserTab | null, common: CommonTabs): string | null {
  if (!tab?.url) return null;
  const site = siteOf(common.get(tab.id));
  return site && siteOf(tab.url) === site ? tab.id : null;
}

/** The people at each tab, by account id: everybody once, without the person who looks, and only those who use this Browser. */
export function peopleAt(peers: readonly Peer[], users: ReadonlySet<string>, me: string | null): Map<string, string[]> {
  const at = new Map<string, string[]>();
  for (const { state } of peers) {
    const { v, who, tab } = (state ?? {}) as Partial<Here>;
    if (v !== 1 || !isId(who) || !isId(tab) || who === me || !users.has(who)) continue;
    const there = at.get(tab) ?? [];
    if (!there.includes(who)) at.set(tab, [...there, who]);
  }
  return at;
}

/** Tells the others which tab this person is at, and answers who is at which. */
export function usePresence(
  ctx: AppletCtx,
  /** Off while the page is not on screen, in private mode, and for a Browser nobody else uses. */
  on: boolean,
  tab: string | null,
  me: string | null,
  people: readonly { accountId: string }[],
): Map<string, string[]> {
  const [peers, setPeers] = useState<Peer[]>([]);
  const stream = useRef<Stream | null>(null);
  const value = useRef<Here | null>(null);
  value.current = tab && me ? { v: 1, who: me, tab } : null;
  useEffect(() => {
    const live = (ctx.sdk as { ephemeral?: Live }).ephemeral;
    if (!live || !on) return;
    let alive = true;
    let timer: number | undefined;
    const open = () => {
      live.open(STREAM).then(
        (opened) => {
          if (!alive) return void opened.close();
          stream.current = opened;
          opened.subscribe((snapshot) => {
            if (alive) setPeers(snapshot.status === "ready" ? snapshot.peers : []);
          });
          void opened.set(value.current).catch(() => {});
        },
        () => {
          if (alive) timer = window.setTimeout(open, AGAIN_MS);
        },
      );
    };
    open();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      void stream.current?.close().catch(() => {});
      stream.current = null;
      setPeers([]);
    };
  }, [ctx, on]);
  useEffect(() => {
    void stream.current?.set(value.current).catch(() => {});
  }, [tab, me]);
  return useMemo(() => peopleAt(peers, new Set(people.map((one) => one.accountId)), me), [peers, people, me]);
}
