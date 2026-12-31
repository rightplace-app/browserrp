// What the Browser widget reads and changes. RightPlace keeps all of it: this Applet stores no copy.
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

export interface Visit { id: number; url: string; title: string; visitedAt: string; icon?: string | null }
export interface Bookmark { id: string; kind: "folder" | "link"; title: string; url: string; parentId: string; position: number; addedAt: number }
export interface Login { id: string; origin: string; user: string | null }

export interface NewBookmark { kind: "folder" | "link"; title: string; url?: string; parentId?: string; beforeId?: string }
export interface Library {
  history: {
    list(args: { text?: string; before?: { visitedAt: string; id: number }; limit?: number }): Promise<{ visits: Visit[]; more: boolean }>;
    remove(args: { ids: number[] }): Promise<{ removed: number }>;
  };
  bookmarks: {
    list(): Promise<Bookmark[]>;
    add(args: NewBookmark): Promise<Bookmark>;
    update(args: { id: string; title?: string; url?: string }): Promise<Bookmark>;
    move(args: { id: string; parentId: string; beforeId?: string }): Promise<Bookmark>;
    remove(args: { id: string }): Promise<{ removed: number }>;
  };
  logins: {
    /** Core asks the person's system with `unlock`. It never answers with a password. */
    list(args?: { unlock?: boolean }): Promise<{ locked: boolean; logins: Login[] }>;
    manage(): Promise<void>;
  };
}

/** `null` in a RightPlace whose kit has none of it. An older app behind a newer kit refuses the calls instead (`problemOf`). */
export function libraryOf(sdk: AppletCtx["sdk"]): Library | null {
  const view = sdk.browserView as unknown as Partial<Library> | undefined;
  return view?.history?.list && view.bookmarks?.list && view.logins?.list ? (view as Library) : null;
}

export const TOO_OLD = "Update RightPlace to use this here.";
const WORDS: Record<string, string> = {
  bookmark_address: "Only web addresses can be kept.",
  bookmark_title: "Give the folder a name.",
  bookmark_folder_gone: "That folder is not there any more.",
  bookmark_gone: "This bookmark is not there any more.",
  bookmark_cycle: "A folder cannot go into itself.",
  bookmark_too_deep: "There are too many folders inside each other.",
  bookmarks_full: "There is no room for more bookmarks.",
  login_auth_unavailable: "This computer has no way to confirm that it is you, so the user names stay hidden.",
  login_auth_failed: "That did not work. Try again.",
};

/** A sentence for the person, or null where they stopped it themselves. */
export function problemOf(error: unknown): string | null {
  const said = error instanceof Error ? error.message : String(error);
  if (/login_auth_cancelled/.test(said)) return null;
  const known = Object.keys(WORDS).find((code) => said.includes(code));
  if (known) return WORDS[known];
  return /unknown|not found|not available|no such|unsupported/i.test(said) ? TOO_OLD : "This did not work. Try again.";
}
