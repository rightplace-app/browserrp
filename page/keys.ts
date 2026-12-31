// The keys of a browser: Cmd on a Mac, Ctrl elsewhere. They come from the website (RightPlace takes them there) or from this page.

/** `key` as on an English keyboard: "l", "[", "=", "-", "0"; "Escape" alone. */
export interface PressedKey { key: string; shift: boolean; alt?: boolean }

const BY_CODE: Record<string, string> = {
  BracketLeft: "[", BracketRight: "]", Equal: "=", Minus: "-", Period: ".", NumpadAdd: "=", NumpadSubtract: "-", Numpad0: "0",
};

/** What was pressed here with Cmd or Ctrl, whatever language is typed in; null for anything else. */
export function pressed(event: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): PressedKey | null {
  if (!(event.metaKey || event.ctrlKey) || (event.altKey && event.code !== "KeyP")) return null;
  const letter = /^[a-z]$/i.test(event.key) ? event.key : /^Key([A-Z])$/.exec(event.code)?.[1];
  const key = letter?.toLowerCase() ?? BY_CODE[event.code] ?? /^Digit(\d)$/.exec(event.code)?.[1];
  return key ? { key, shift: event.shiftKey, ...(event.altKey ? { alt: true } : {}) } : null;
}

export type BrowserCommand =
  | { do: "address" | "reload" | "reload-fresh" | "back" | "forward" | "stop" | "stop-loading" | "print" | "reopen" | "history" | "zoom-fit" | "find" }
  | { do: "zoom" | "step" | "find-step"; by: 1 | -1 }
  | { do: "tab"; at: number };

/** What a browser does for it. "tab" 9 is the last one. */
export function commandOf({ key, shift, alt }: PressedKey): BrowserCommand | null {
  if (key === "Escape") return { do: "stop-loading" };
  // Cmd+P is RightPlace's own. Chrome has these two for the system's print dialog.
  if (key === "p" && (alt || shift)) return { do: "print" };
  if (alt) return null;
  if (key === "=" || key === "+") return { do: "zoom", by: 1 };
  if (key === "-" && !shift) return { do: "zoom", by: -1 };
  if (key === "g") return { do: "find-step", by: shift ? -1 : 1 };
  if (shift) {
    if (key === "[" || key === "]") return { do: "step", by: key === "]" ? 1 : -1 };
    return key === "t" ? { do: "reopen" } : key === "r" ? { do: "reload-fresh" } : null;
  }
  if (/^[1-9]$/.test(key)) return { do: "tab", at: Number(key) };
  const plain: Record<string, BrowserCommand> = {
    l: { do: "address" }, r: { do: "reload" }, "[": { do: "back" }, "]": { do: "forward" }, ".": { do: "stop" }, y: { do: "history" }, f: { do: "find" }, "0": { do: "zoom-fit" },
  };
  return plain[key] ?? null;
}

const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
/** How a key is shown to the person: "⌘0", "Ctrl+0". */
export const keyText = (key: string) => (mac ? `⌘${key}` : `Ctrl+${key}`);
