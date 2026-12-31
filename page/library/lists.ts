// How the lists of the Browser widget are put together. No imports of the page, so it is tested on its own.
import type { Bookmark, Login, Visit } from "./api.js";

export const TOP = "";
const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
const has = (text: string, asked: string[]) => { const all = text.toLowerCase(); return asked.every((word) => all.includes(word)); };

export interface TreeRow { item: Bookmark; depth: number; open: boolean }

/** The rows of the tree, or, while something is searched, every match with no folders around it. */
export function treeRows(items: readonly Bookmark[], open: ReadonlySet<string>, search: string): TreeRow[] {
  const asked = words(search);
  if (asked.length > 0) return items.filter((item) => has(`${item.title} ${item.url}`, asked)).map((item) => ({ item, depth: 0, open: open.has(item.id) }));
  const below = new Map<string, Bookmark[]>();
  for (const item of items) below.set(item.parentId, [...(below.get(item.parentId) ?? []), item]);
  const rows: TreeRow[] = [];
  const add = (parent: string, depth: number) => {
    for (const item of below.get(parent) ?? []) {
      const shown = item.kind === "folder" && open.has(item.id);
      rows.push({ item, depth, open: shown });
      if (shown) add(item.id, depth + 1);
    }
  };
  add(TOP, 0);
  return rows;
}

/** Folders as "Work / Clients", for a choice. Without `except` and what is in it. */
export function folderPaths(items: readonly Bookmark[], except?: string): { id: string; path: string }[] {
  const folders = items.filter((item) => item.kind === "folder");
  const paths: { id: string; path: string }[] = [];
  const add = (parent: string, path: string) => {
    for (const folder of folders) {
      if (folder.parentId !== parent || folder.id === except) continue;
      const own = path ? `${path} / ${folder.title}` : folder.title;
      paths.push({ id: folder.id, path: own });
      add(folder.id, own);
    }
  };
  add(TOP, "");
  return paths;
}

/** What `item` goes in front of to stand one higher or lower among its siblings. `null`: it cannot. `undefined`: the end. */
export function stepTo(items: readonly Bookmark[], item: Bookmark, by: 1 | -1): string | undefined | null {
  const siblings = items.filter((one) => one.parentId === item.parentId);
  const at = siblings.findIndex((one) => one.id === item.id);
  if (at < 0 || (by < 0 ? at === 0 : at === siblings.length - 1)) return null;
  return by < 0 ? siblings[at - 1].id : siblings[at + 2]?.id;
}

/** An address as a bookmark keeps it is the one that is shown, also without the part after "#". */
export function bookmarkOf(items: readonly Bookmark[], url: string): Bookmark | null {
  const plain = (address: string) => address.replace(/#.*$/, "").replace(/\/$/, "");
  return items.find((item) => item.kind === "link" && item.url === url) ?? items.find((item) => item.kind === "link" && plain(item.url) === plain(url)) ?? null;
}

const dayOf = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate()).getTime();

/** Visits under the person's own days, in the order they came. */
export function byDay(visits: readonly Visit[], now = new Date()): { label: string; visits: Visit[] }[] {
  const days: { day: number; label: string; visits: Visit[] }[] = [];
  const today = dayOf(now);
  const yesterday = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  for (const visit of visits) {
    const time = new Date(visit.visitedAt);
    const day = dayOf(time);
    if (days.at(-1)?.day !== day) {
      const label = day === today ? "Today" : day === yesterday ? "Yesterday"
        : time.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(time.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const }) });
      days.push({ day, label, visits: [] });
    }
    days.at(-1)!.visits.push(visit);
  }
  return days;
}

export const siteName = (origin: string) => origin.replace(/^https?:\/\/(www\.)?/, "");

/** By site, then by user name. A search looks at both; user names are only there while unlocked. */
export function loginRows(logins: readonly Login[], search: string): Login[] {
  const asked = words(search);
  return logins
    .filter((login) => asked.length === 0 || has(`${login.origin} ${login.user ?? ""}`, asked))
    .sort((a, b) => siteName(a.origin).localeCompare(siteName(b.origin)) || (a.user ?? "").localeCompare(b.user ?? ""));
}
