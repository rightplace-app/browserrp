import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { Favicon } from "@rightplace/ui";
import { displayAddress, hostOf, isSearch, siteName, toAddress } from "./address.js";
import { injectBrowserStyles } from "./browserStyles.js";
import { iconsOf, recentSites, siteOf, suggest, whenVisited, type BrowserTab, type FoundVisit } from "./tabs.js";
import { Tip } from "./Tip.js";

injectBrowserStyles();

/** Rows shown before anything is typed. */
const RECENT_ROWS = 6;

export type AddressChoice =
  | { type: "tab"; tabId: string }
  | { type: "url"; url: string };

export interface AddressPanelProps {
  initialText: string;
  tabs: BrowserTab[];
  /** Visited addresses for a text, from RightPlace. */
  findVisits: (text: string) => Promise<FoundVisit[]>;
  onChoose: (choice: AddressChoice) => void;
  /** Escape with nothing typed. */
  onEscape?: () => void;
  /** Puts the keyboard in the field when it becomes true, and again when `focusKey` changes. */
  focus: boolean;
  focusKey?: number;
}

interface Row {
  key: string;
  choice: AddressChoice;
  title: string;
  url: string;
  /** The first row while typing: what Enter does with the text itself. */
  typed?: "search" | "open";
  openTab?: boolean;
  when?: string;
}

/** The icon RightPlace keeps for the site; without one, what the page can find itself. */
function SiteIcon({ url, icons }: { url: string; icons: Map<string, string> }) {
  const icon = icons.get(siteOf(url));
  return icon
    ? <img src={icon} alt="" width={16} height={16} className="comp-browser-applet__site-icon shrink-0 rounded-sm" />
    : <Favicon url={url} size={16} lookup="site" />;
}

/**
 * The one place an address is typed: a field, the sites visited last, and rows below it.
 * An empty tab shows it as its page, and the address box shows it in a dialog.
 */
export default function AddressPanel({
  initialText,
  tabs,
  findVisits,
  onChoose,
  onEscape,
  focus,
  focusKey = 0,
}: AddressPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [text, setText] = useState(initialText);
  // The address already there is not a search: the last visits show until the person types.
  const [edited, setEdited] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [recent, setRecent] = useState<FoundVisit[]>([]);
  // The visits found for a text belong to that text only.
  const [found, setFound] = useState<{ text: string; visits: FoundVisit[] }>({ text: "", visits: [] });

  const query = edited ? text.trim() : "";

  useEffect(() => {
    let live = true;
    void findVisits("").then((visits) => {
      if (live) setRecent(visits);
    });
    return () => {
      live = false;
    };
    // Read again each time the keyboard comes here: the last visits may have changed.
  }, [findVisits, focus, focusKey]);

  useEffect(() => {
    if (!query) return;
    let live = true;
    void findVisits(query).then((visits) => {
      if (live) setFound({ text: query, visits });
    });
    return () => {
      live = false;
    };
  }, [findVisits, query]);

  useEffect(() => {
    if (!focus) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focus, focusKey]);

  const sites = useMemo(() => recentSites(recent), [recent]);
  const icons = useMemo(() => iconsOf(recent, found.visits), [found, recent]);

  const rows = useMemo<Row[]>(() => {
    if (!query) {
      return recent.slice(0, RECENT_ROWS).map((visit) => ({
        key: `recent:${visit.url}`,
        choice: { type: "url", url: visit.url },
        title: visit.title || hostOf(visit.url) || visit.url,
        url: visit.url,
        when: whenVisited(visit.visitedAt, Date.now()),
      }));
    }
    const typedAddress = toAddress(query);
    const typed: Row[] = typedAddress
      ? [{
          key: "typed",
          choice: { type: "url", url: typedAddress },
          title: isSearch(typedAddress) ? `Search Google for “${query}”` : `Open ${displayAddress(typedAddress)}`,
          url: typedAddress,
          typed: isSearch(typedAddress) ? "search" : "open",
        }]
      : [];
    const matches = suggest(query, tabs, found.text === query ? found.visits : []).map((entry): Row => ({
      key: entry.id,
      choice: entry.kind === "tab" && entry.tabId
        ? { type: "tab", tabId: entry.tabId }
        : { type: "url", url: entry.url },
      title: entry.title || hostOf(entry.url) || entry.url,
      url: entry.url,
      openTab: entry.kind === "tab",
    }));
    return [...typed, ...matches];
  }, [found, query, recent, tabs]);

  // While typing, Enter goes where the first row says; before that no row is chosen.
  const current = highlight ?? (query ? 0 : null);

  const submit = () => {
    const row = current === null ? undefined : rows[current];
    if (row) {
      onChoose(row.choice);
      return;
    }
    const target = toAddress(text);
    if (target) onChoose({ type: "url", url: target });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter and the arrows belong to the input method while it composes (Korean, Japanese).
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (rows.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight(
        current === null ? (step === 1 ? 0 : rows.length - 1) : (current + step + rows.length) % rows.length,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape" && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };

  const rowId = (index: number) => `${listId}-${index}`;

  return (
    <div className="comp-browser-applet__address-panel">
      <div className="comp-browser-applet__address-field">
        <Search size={18} className="shrink-0 opacity-70" aria-hidden />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className="comp-browser-applet__address-input"
          aria-label="Search or type an address"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-activedescendant={current !== null && rows[current] ? rowId(current) : undefined}
          placeholder="Search or type an address"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setEdited(true);
            setHighlight(null);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {sites.length > 0 ? (
        <div className="comp-browser-applet__sites" aria-label="Sites" role="group">
          {sites.map((site) => (
            <Tip key={site.url} label={site.host}>
              <button
                type="button"
                className="comp-browser-applet__site"
                data-rp-id={site.url}
                data-rp-type="browser.site"
                data-rp-label={site.host}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onChoose({ type: "url", url: site.url })}
              >
                <SiteIcon url={site.url} icons={icons} />
                <span className="comp-browser-applet__site-name">{siteName(site.host)}</span>
              </button>
            </Tip>
          ))}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <div
          id={listId}
          className="comp-browser-applet__suggestions"
          role="listbox"
          aria-label={query ? "Suggestions" : "Recently visited"}
        >
          {rows.map((row, index) => (
            <button
              key={row.key}
              id={rowId(index)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={current === index}
              className={`comp-browser-applet__suggestion ${
                current === index ? "comp-browser-applet__suggestion--highlighted" : ""
              }`}
              data-rp-id={row.key}
              data-rp-type="browser.suggestion"
              data-rp-label={row.title}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onChoose(row.choice)}
            >
              {row.typed === "search" ? (
                <Search size={16} className="shrink-0 opacity-70" aria-hidden />
              ) : (
                <SiteIcon url={row.url} icons={icons} />
              )}
              <span className="comp-browser-applet__suggestion-title">{row.title}</span>
              <span className="comp-browser-applet__suggestion-address">
                {row.typed ? "" : displayAddress(row.url)}
              </span>
              {row.openTab ? (
                <span className="comp-browser-applet__suggestion-note">Switch to tab</span>
              ) : row.when ? (
                <span className="comp-browser-applet__suggestion-note">{row.when}</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
