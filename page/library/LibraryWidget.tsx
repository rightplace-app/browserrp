// "Browser": bookmarks, saved logins and history in one global widget, in the app's right panel (180 to 450 px). What is
// pressed opens in the Browser that is shown beside it, or in a new Browser tab when there is none.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Copy, ExternalLink, EllipsisVertical, Folder, FolderPlus, KeyRound, LockKeyhole, Pencil, Search, Star, Trash2 } from "lucide-react";
import { Button, ConfirmProvider, ContextMenu, Favicon, Input, SegmentedToggle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, useConfirm, type ContextMenuItem, type ContextMenuState } from "@rightplace/ui";
import { useSharedSetting, type AppletCtx } from "@rightplace/applet-sdk/v2";
import { hostOf } from "../address.js";
import { Tool } from "../notes/Tool.js";
import { Tip } from "../Tip.js";
import { libraryOf, problemOf, TOO_OLD, type Bookmark, type Library, type Login, type Visit } from "./api.js";
import { LIBRARY_TOPIC, readFromBrowser, type Beside, type FromLibrary } from "./link.js";
import { bookmarkOf, byDay, folderPaths, loginRows, siteName, stepTo, TOP, treeRows } from "./lists.js";

/** Its id in applet.json. */
export const LIBRARY_PATH = "panel/browser-library";
const BROWSER = "@rightplace/browser";
/** Visits in one answer. */
const PAGE = 100;
/** The top level in the choice of folders: an empty value is no choice there. */
const AT_TOP = "top";

const TABS = ["bookmarks", "logins", "history"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { bookmarks: "Bookmarks", logins: "Logins", history: "History" };
const readTab = (raw: unknown): Tab => (TABS.includes(raw as Tab) ? (raw as Tab) : "bookmarks");
const LINE: ContextMenuItem = { label: "", separator: true, onAction: () => {} };

export function LibraryWidget({ ctx }: { ctx: AppletCtx }): ReactElement {
  const everywhere = useMemo(() => ({ sdk: ctx.sdk }), [ctx.sdk]);
  const [tab, setTab] = useSharedSetting(everywhere, { appletId: BROWSER, name: "library-tab", fallback: "bookmarks" as Tab, parse: readTab });
  const [search, setSearch] = useState("");
  const library = libraryOf(ctx.sdk);
  const beside = useBeside(ctx);
  const List = { bookmarks: Bookmarks, logins: Logins, history: History }[tab];
  return (
    <ConfirmProvider>
      <section className="comp-browser-library" aria-label="Browser">
        <header className="comp-page-notes__bar"><span className="comp-page-notes__title">Browser</span></header>
        {library ? (
          <>
            <div className="comp-browser-library__top">
              <SegmentedToggle className="comp-browser-library__tabs" aria-label="List" value={tab} onChange={(next: Tab) => { void setTab(next); setSearch(""); }}
                options={TABS.map((value) => ({ value, label: TAB_LABEL[value] }))} />
              <span className="comp-browser-library__search">
                <Search size={14} aria-hidden className="comp-browser-library__search-icon" />
                <Input className="comp-browser-library__search-input" value={search} placeholder={`Search ${TAB_LABEL[tab].toLowerCase()}`} aria-label={`Search ${TAB_LABEL[tab].toLowerCase()}`}
                  onChange={(event) => setSearch(event.target.value)} />
              </span>
            </div>
            <List key={tab} library={library} search={search} beside={beside} />
          </>
        ) : <p className="comp-page-notes__empty">{TOO_OLD}</p>}
      </section>
    </ConfirmProvider>
  );
}

interface Link {
  shown: Beside | null;
  open(url: string, newTab?: boolean): void;
  /** The bookmarks are others now. */
  changed(): void;
  /** Grows when a Browser changed them. */
  changes: number;
}
interface ListProps { library: Library; search: string; beside: Link }

function useBeside(ctx: AppletCtx): Link {
  const { views } = ctx;
  const [shown, setShown] = useState<Beside | null>(null);
  const [changes, setChanges] = useState(0);
  const now = useRef(shown);
  const say = useCallback((message: FromLibrary) => views?.post(LIBRARY_TOPIC, message), [views]);
  useEffect(() => {
    if (!views) return;
    const off = views.on(LIBRARY_TOPIC, (data) => {
      const told = readFromBrowser(data);
      if (told?.kind === "changed") setChanges((times) => times + 1);
      else if (told?.kind === "here") { now.current = { from: told.from, url: told.url, title: told.title }; setShown(now.current); }
      else if (told?.kind === "gone" && told.from === now.current?.from) { now.current = null; setShown(null); }
    });
    say({ kind: "hello" });
    return off;
  }, [views, say]);
  const open = useCallback((url: string, newTab = false) => {
    if (now.current) { say({ kind: "open", to: now.current.from, url, newTab }); return; }
    const tool = (ctx.sdk.workspaces as { openAppletTool?(args: { appletId: string; seed: unknown }): Promise<unknown> } | undefined)?.openAppletTool;
    void tool?.({ appletId: BROWSER, seed: { url } }).catch(() => {});
  }, [ctx.sdk, say]);
  const changed = useCallback(() => say({ kind: "changed" }), [say]);
  return { shown, open, changed, changes };
}

/** Read again when the person comes back to it: another window, computer or the lock can have changed it. */
function useAgain(read: () => void) {
  useEffect(() => {
    const seen = () => { if (document.visibilityState === "visible") read(); };
    window.addEventListener("focus", seen);
    document.addEventListener("visibilitychange", seen);
    return () => { window.removeEventListener("focus", seen); document.removeEventListener("visibilitychange", seen); };
  }, [read]);
}

function useMenu(): { layer: ReactElement; at(items: () => ContextMenuItem[]): { onContextMenu(event: MouseEvent): void; dots: ReactElement } } {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  return {
    layer: <ContextMenu state={menu} onClose={() => setMenu(null)} keyboard />,
    at: (items) => ({
      onContextMenu: (event) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY, items: items() }); },
      dots: <Tool label="More" onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setMenu({ x: box.left, y: box.bottom + 4, items: items() }); }}><EllipsisVertical size={16} aria-hidden /></Tool>,
    }),
  };
}

function Row({ type, id, label, icon, title, small, depth = 0, expanded, onOpen, menu, tip }: {
  type: string; id: string; label: string; icon: ReactNode; title: string; small?: string; depth?: number; expanded?: boolean;
  onOpen(event: MouseEvent): void; menu: ReturnType<ReturnType<typeof useMenu>["at"]>; tip?: string;
}): ReactElement {
  return (
    <div className="comp-browser-library__row" data-rp-id={id} data-rp-type={type} data-rp-label={label} style={depth > 0 ? { paddingLeft: Math.min(depth, 8) * 14 } : undefined} onContextMenu={menu.onContextMenu}>
      <button type="button" className="comp-browser-library__open" aria-expanded={expanded} onClick={onOpen} onAuxClick={(event) => { if (event.button === 1) onOpen(event); }}>
        <span className="comp-browser-library__icon">{icon}</span>
        <Tip className="comp-browser-library__tip" label={(tip ?? "").length > 80 ? `${tip!.slice(0, 79)}…` : (tip ?? "")} hidden={!tip}>
          <span className="comp-browser-library__text">
            <span className="comp-browser-library__name">{title}</span>
            {small && <span className="comp-browser-library__small">{small}</span>}
          </span>
        </Tip>
      </button>
      {menu.dots}
    </div>
  );
}

const inNewTab = (event: MouseEvent) => event.metaKey || event.ctrlKey || event.button === 1;
const copy = (text: string) => { void navigator.clipboard?.writeText(text).catch(() => {}); };
const Problem = ({ text }: { text: string | null }) => (text ? <div role="alert" className="comp-page-notes__problem comp-browser-library__problem">{text}</div> : null);
const Empty = ({ children }: { children: ReactNode }) => <p className="comp-page-notes__empty">{children}</p>;

// ── Bookmarks ────────────────────────────────────────────────────────

type Editing = { item: Bookmark } | { newFolder: true };

function Bookmarks({ library, search, beside }: ListProps): ReactElement {
  const confirm = useConfirm();
  const menu = useMenu();
  const [items, setItems] = useState<Bookmark[] | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { bookmarks } = library;
  const read = useCallback(() => {
    bookmarks.list().then((all) => { setItems(all); setProblem(null); }, (error) => { setItems((had) => had ?? []); setProblem(problemOf(error)); });
  }, [bookmarks]);
  useEffect(read, [read, beside.changes]);
  useAgain(read);

  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    setProblem(null);
    try { await work(); } catch (error) { setProblem(problemOf(error)); return false; }
    setItems(await bookmarks.list().catch(() => items));
    beside.changed();
    return true;
  };
  const toggle = (id: string) => setOpen((had) => { const next = new Set(had); if (!next.delete(id)) next.add(id); return next; });
  const remove = async (item: Bookmark) => {
    const full = item.kind === "folder" && items?.some((one) => one.parentId === item.id);
    if (full && !(await confirm({ title: `Delete “${item.title}”?`, description: "The bookmarks in this folder are deleted with it. This cannot be undone.", confirmLabel: "Delete", variant: "danger" }))) return;
    await act(() => bookmarks.remove({ id: item.id }));
  };

  if (!items) return <Empty>Loading…</Empty>;
  const here = beside.shown;
  const kept = here?.url ? bookmarkOf(items, here.url) : null;
  const step = (item: Bookmark, by: 1 | -1): ContextMenuItem => {
    const before = stepTo(items, item, by);
    return {
      label: by < 0 ? "Move up" : "Move down", icon: by < 0 ? ChevronUp : ChevronDown, disabled: before === null || search.trim() !== "",
      onAction: () => void act(() => bookmarks.move({ id: item.id, parentId: item.parentId, ...(before ? { beforeId: before } : {}) })),
    };
  };
  const entries = (item: Bookmark): ContextMenuItem[] => [
    ...(item.kind === "link" ? [
      { label: "Open", icon: ExternalLink, onAction: () => beside.open(item.url) },
      { label: "Open in a new tab", icon: ExternalLink, onAction: () => beside.open(item.url, true) },
      { label: "Copy address", icon: Copy, onAction: () => copy(item.url) },
      LINE,
    ] : []),
    { label: "Edit", icon: Pencil, onAction: () => setEditing({ item }) },
    step(item, -1), step(item, 1), LINE,
    { label: item.kind === "folder" ? "Delete folder" : "Delete", icon: Trash2, danger: true, onAction: () => void remove(item) },
  ];

  const rows = treeRows(items, open, search);
  return (
    <>
      <div className="comp-browser-library__tools">
        <Button size="sm" variant="outline" className="comp-browser-library__keep" disabled={!here?.url || !!kept}
          onClick={() => here?.url && void act(() => bookmarks.add({ kind: "link", title: here.title || here.url!, url: here.url! }))}><Star size={14} aria-hidden />{kept ? "Bookmarked" : "Add this page"}</Button>
        <Tool label="New folder" onClick={() => setEditing({ newFolder: true })}><FolderPlus size={16} aria-hidden /></Tool>
      </div>
      <Problem text={problem} />
      {editing && (
        <Edit key={"item" in editing ? editing.item.id : "new"} item={"item" in editing ? editing.item : null} items={items} onLeave={() => setEditing(null)}
          onSave={async (title, url, parentId) => {
            const done = await act(async () => {
              if (!("item" in editing)) { await bookmarks.add({ kind: "folder", title, parentId }); return; }
              const { item } = editing;
              if (title !== item.title || url !== item.url) await bookmarks.update({ id: item.id, title, ...(item.kind === "link" ? { url } : {}) });
              if (parentId !== item.parentId) await bookmarks.move({ id: item.id, parentId });
            });
            if (done) setEditing(null);
          }} />
      )}
      <div className="comp-browser-library__list">
        {rows.length === 0 && !problem && <Empty>{search.trim() ? "Nothing found" : "No bookmarks yet. Open a website and press “Add this page”, or the star beside its address."}</Empty>}
        {rows.map(({ item, depth, open: shown }) => (
          <Row key={item.id} type={item.kind === "folder" ? "browser.bookmark-folder" : "browser.bookmark"} id={item.id} label={item.title || item.url} depth={depth} menu={menu.at(() => entries(item))}
            {...(item.kind === "folder" ? { expanded: shown } : { tip: item.url })}
            icon={item.kind === "folder" ? <>{shown ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}<Folder size={16} aria-hidden /></> : <Favicon url={item.url} size={16} lookup="site" />}
            title={item.title || hostOf(item.url) || item.url} {...(search.trim() && item.kind === "link" ? { small: hostOf(item.url) ?? "" } : {})}
            onOpen={(event) => (item.kind === "folder" ? toggle(item.id) : beside.open(item.url, inNewTab(event)))} />
        ))}
      </div>
      {menu.layer}
    </>
  );
}

function Edit({ item, items, onSave, onLeave }: { item: Bookmark | null; items: Bookmark[]; onSave(title: string, url: string, parentId: string): Promise<void>; onLeave(): void }): ReactElement {
  const [title, setTitle] = useState(item?.title ?? "");
  const [url, setUrl] = useState(item?.url ?? "");
  const [parent, setParent] = useState(item?.parentId || AT_TOP);
  const [saving, setSaving] = useState(false);
  const link = item?.kind === "link";
  const ready = !saving && (link ? url.trim() !== "" : title.trim() !== "");
  const save = async () => {
    if (!ready) return;
    setSaving(true);
    await onSave(title.trim(), url.trim(), parent === AT_TOP ? TOP : parent);
    setSaving(false);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { event.stopPropagation(); onLeave(); } else if (event.key === "Enter" && (event.target as Element).tagName === "INPUT") void save();
  };
  return (
    <div className="comp-browser-library__edit" role="group" aria-label={item ? "Edit" : "New folder"} onKeyDown={keys}>
      <Input autoFocus value={title} placeholder="Name" aria-label="Name" onChange={(event) => setTitle(event.target.value)} />
      {link && <Input value={url} placeholder="Address" aria-label="Address" onChange={(event) => setUrl(event.target.value)} />}
      <Select value={parent} onValueChange={setParent}>
        <SelectTrigger aria-label="Folder"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={AT_TOP}>Not in a folder</SelectItem>
          {folderPaths(items, item?.id).map((folder) => <SelectItem key={folder.id} value={folder.id}>{folder.path}</SelectItem>)}
        </SelectContent>
      </Select>
      <span className="comp-browser-library__edit-buttons">
        <Button size="sm" variant="outline" onClick={onLeave}>Cancel</Button>
        <Button size="sm" disabled={!ready} onClick={() => void save()}>Save</Button>
      </span>
    </div>
  );
}

// ── Saved logins ─────────────────────────────────────────────────────

function Logins({ library, search, beside }: ListProps): ReactElement {
  const menu = useMenu();
  const [list, setList] = useState<{ locked: boolean; logins: Login[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const { logins } = library;
  const read = useCallback(() => {
    logins.list().then(setList, (error) => { setList((had) => had ?? { locked: false, logins: [] }); setProblem(problemOf(error)); });
  }, [logins]);
  useEffect(read, [read]);
  useAgain(read);
  const unlock = async () => {
    setProblem(null);
    setAsking(true);
    try { setList(await logins.list({ unlock: true })); } catch (error) { setProblem(problemOf(error)); }
    setAsking(false);
  };
  const rows = useMemo(() => loginRows(list?.logins ?? [], search), [list, search]);
  if (!list) return <Empty>Loading…</Empty>;
  const manage = () => { void logins.manage().catch((error) => setProblem(problemOf(error))); };
  const entries = (login: Login): ContextMenuItem[] => [
    { label: "Open the site", icon: ExternalLink, onAction: () => beside.open(login.origin) },
    { label: "Open in a new tab", icon: ExternalLink, onAction: () => beside.open(login.origin, true) },
    ...(login.user ? [{ label: "Copy user name", icon: Copy, onAction: () => copy(login.user!) }] : []),
    LINE,
    { label: "Passwords, in Settings", icon: KeyRound, onAction: manage },
  ];
  return (
    <>
      <div className="comp-browser-library__tools">
        {list.locked && list.logins.length > 0
          ? <Button size="sm" variant="outline" className="comp-browser-library__keep" disabled={asking} onClick={() => void unlock()}><LockKeyhole size={14} aria-hidden />Show user names</Button>
          : <span className="comp-browser-library__count">{list.logins.length === 1 ? "1 login" : `${list.logins.length.toLocaleString()} logins`}</span>}
        <Tool label="Passwords, in Settings" onClick={manage}><KeyRound size={16} aria-hidden /></Tool>
      </div>
      <Problem text={problem} />
      <div className="comp-browser-library__list">
        {rows.length === 0 && !problem && <Empty>{search.trim() ? "Nothing found" : "No saved logins yet"}</Empty>}
        {rows.map((login) => (
          <Row key={login.id} type="browser.saved-login" id={login.id} label={siteName(login.origin)} menu={menu.at(() => entries(login))} tip={login.origin}
            icon={<Favicon url={login.origin} size={16} lookup="site" />} title={siteName(login.origin)} {...(list.locked ? {} : { small: login.user || "No user name" })}
            onOpen={(event) => beside.open(login.origin, inNewTab(event))} />
        ))}
      </div>
      {menu.layer}
    </>
  );
}

// ── History ──────────────────────────────────────────────────────────

function History({ library, search, beside }: ListProps): ReactElement {
  const menu = useMenu();
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const turn = useRef(0);
  const loading = useRef(false);
  const { history } = library;
  const text = search.trim();
  const read = useCallback(() => {
    const own = ++turn.current;
    loading.current = false;
    history.list({ text, limit: PAGE }).then(
      (page) => { if (own !== turn.current) return; setVisits(page.visits); setMore(page.more); setProblem(null); },
      (error) => { if (own !== turn.current) return; setVisits((had) => had ?? []); setProblem(problemOf(error)); },
    );
  }, [history, text]);
  useEffect(() => { const wait = window.setTimeout(read, 150); return () => window.clearTimeout(wait); }, [read, beside.shown?.url]);

  const last = visits?.at(-1);
  const next = () => {
    if (loading.current || !last) return;
    const own = turn.current;
    loading.current = true;
    history.list({ text, limit: PAGE, before: { visitedAt: last.visitedAt, id: last.id } }).then((page) => {
      if (own !== turn.current) return;
      setVisits((had) => [...(had ?? []), ...page.visits]);
      setMore(page.more);
    }, () => { if (own === turn.current) setMore(false); }).finally(() => { if (own === turn.current) loading.current = false; });
  };
  const nextNow = useRef(next);
  nextNow.current = next;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more || !end.current) return;
    const seen = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) nextNow.current(); }, { rootMargin: "300px" });
    seen.observe(end.current);
    return () => seen.disconnect();
    // Again after each page: an end that stays in sight says nothing new.
  }, [more, visits]);

  const remove = async (visit: Visit) => {
    try { await history.remove({ ids: [visit.id] }); setVisits((had) => had?.filter((one) => one.id !== visit.id) ?? null); } catch (error) { setProblem(problemOf(error)); }
  };
  if (!visits) return <Empty>Loading…</Empty>;
  const entries = (visit: Visit): ContextMenuItem[] => [
    { label: "Open", icon: ExternalLink, onAction: () => beside.open(visit.url) },
    { label: "Open in a new tab", icon: ExternalLink, onAction: () => beside.open(visit.url, true) },
    { label: "Copy address", icon: Copy, onAction: () => copy(visit.url) },
    LINE,
    { label: "Remove from history", icon: Trash2, danger: true, onAction: () => void remove(visit) },
  ];
  return (
    <>
      <Problem text={problem} />
      <div className="comp-browser-library__list">
        {visits.length === 0 && !problem && <Empty>{text ? "Nothing found" : "No history yet"}</Empty>}
        {byDay(visits).map((day) => (
          <section key={`${day.label}-${day.visits[0].id}`} aria-label={day.label}>
            <h3 className="comp-page-notes__heading">{day.label}</h3>
            {day.visits.map((visit) => (
              <Row key={visit.id} type="browser.visit" id={String(visit.id)} label={visit.title || visit.url} menu={menu.at(() => entries(visit))} tip={visit.url}
                icon={visit.icon ? <img src={visit.icon} alt="" width={16} height={16} /> : <Favicon url={visit.url} size={16} lookup="site" />}
                title={visit.title || visit.url} small={`${new Date(visit.visitedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} · ${hostOf(visit.url) ?? ""}`}
                onOpen={(event) => beside.open(visit.url, inNewTab(event))} />
            ))}
          </section>
        ))}
        {more && <div ref={end} className="comp-browser-library__end" aria-hidden />}
      </div>
      {menu.layer}
    </>
  );
}
