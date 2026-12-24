// Addresses of the Browser Applet: what the user typed, what a Resource starts at,
// and what it comes back to. No imports, so it is tested on its own.

/** Where text that is not an address is searched (RightPlace's default engine). */
const SEARCH_URL = "https://www.google.com/search?q=";

/** True for an address a view may be sent to. */
export function isWebAddress(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * The address for what the user typed, or null for nothing. A web address stays;
 * `localhost` and numeric hosts get `http://`; a name with a dot gets `https://`;
 * anything else is searched. The same rules as RightPlace's own address bar.
 */
export function toAddress(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return isWebAddress(text) ? text : null;
  const oneWord = !/\s/.test(text);
  if (oneWord && /^localhost(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
  if (oneWord && /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(text)) return `http://${text}`;
  if (oneWord && /\.[a-z]{2,}(:\d+)?(\/|$)/i.test(text)) {
    const address = `https://${text}`;
    if (isWebAddress(address)) return address;
  }
  return SEARCH_URL + encodeURIComponent(text);
}

/** True for an address `toAddress` made by searching for the text. */
export function isSearch(address: string): boolean {
  return address.startsWith(SEARCH_URL);
}

/**
 * True when the page was opened as a tool of a project, not for a Resource: the
 * host mounts a tool tab with an id of its own that begins with `tool:`.
 */
export function isToolTab(resourceId: string | null | undefined): boolean {
  return typeof resourceId === "string" && resourceId.startsWith("tool:");
}

/** The address a Resource starts at: its optional `url` setting (older Resources and seeds). */
export function startAddress(config: unknown): string | null {
  const raw = typeof config === "string" ? safeParse(config) : config;
  if (!raw || typeof raw !== "object") return null;
  return toAddress((raw as { url?: unknown }).url);
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** What is kept per Resource: the last address, and the start address it belongs to. */
export interface SavedAddress {
  start: string;
  url: string;
}

export function encodeSaved(saved: SavedAddress): string {
  return JSON.stringify(saved);
}

export function decodeSaved(valueJson: string | null | undefined): SavedAddress | null {
  if (!valueJson) return null;
  const value = safeParse(valueJson) as Partial<SavedAddress> | null;
  if (!value || typeof value.start !== "string" || !isWebAddress(value.url)) return null;
  return { start: value.start, url: value.url };
}

/**
 * Where the browser opens: the last address while the Resource's start address is
 * the one it was saved under; the start address once that was changed. A tool tab
 * has no start address (`""`): it opens at its last address, or at nothing.
 */
export function openingAddress(start: string, saved: SavedAddress | null): string | null {
  if (saved && saved.start === start) return saved.url;
  return start || null;
}

/** An address for a one-line field: no scheme, no trailing slash, at most 200 characters. */
export function displayAddress(url: string | null | undefined): string {
  if (!url) return "";
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "").slice(0, 200);
}

/** A site's short name: `github` for `gist.github.com`, `bbc` for `www.bbc.co.uk`. An
 *  address of this computer or a number stays whole, with its port. */
export function siteName(host: string): string {
  const [name, port] = host.split(":");
  const parts = name.split(".");
  if (port || parts.length < 2 || /^[\d.]+$/.test(name)) return host;
  const last = parts.length - 1;
  // A country's own second level, as in `co.uk`.
  const at = last >= 2 && parts[last].length === 2 && parts[last - 1].length <= 3 ? last - 2 : last - 1;
  return parts[at];
}

/** The host of an address, for a short label; empty when it has none. */
export function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return "";
  }
}
