import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, Globe, RotateCw, X } from "lucide-react";
import { BrowserView, Button, Input, type BrowserViewEventLike, type BrowserViewHandle } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import {
  decodeSaved,
  encodeSaved,
  hostOf,
  isToolTab,
  isWebAddress,
  openingAddress,
  startAddress,
  toAddress,
  type SavedAddress,
} from "./address.js";

/** The Applet State key of a Resource's last address. */
const SAVED_KEY = "last-address";
/** How long after the last address change it is saved. */
const SAVE_DELAY_MS = 600;

const NO_SUBSCRIPTION = () => () => {};
const ALWAYS_VISIBLE = () => "visible" as const;

type Opening =
  | { state: "loading" }
  | { state: "ready"; start: string }
  | { state: "no-address" }
  | { state: "error"; message: string };

interface Failure {
  url: string;
  description: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One browser: a toolbar over a web page. The page itself is a view RightPlace
 * places over the element below the toolbar (`ctx.sdk.browserView`); this page
 * knows its address, its title and whether it is loading, and nothing of what is
 * in it.
 */
export default function BrowserPage({ ctx }: { ctx: AppletCtx }) {
  const resourceId = ctx.resourceId ?? "";
  const sdk = ctx.sdk.browserView;
  const viewRef = useRef<BrowserViewHandle>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [opening, setOpening] = useState<Opening>({ state: "loading" });
  const [address, setAddress] = useState("");
  // The address the view was opened at; null until there is one to open.
  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [viewKey, setViewKey] = useState(0);

  const activity = ctx.viewActivity;
  const tabVisible =
    useSyncExternalStore(activity?.subscribe ?? NO_SUBSCRIPTION, activity?.getSnapshot ?? ALWAYS_VISIBLE) === "visible";

  // Where this browser opens: its start address, or the page it was left on.
  useEffect(() => {
    let live = true;
    (async () => {
      if (!resourceId) {
        setOpening({ state: "no-address" });
        return;
      }
      try {
        // A tool tab belongs to no Resource: it starts with an empty address field.
        const start = isToolTab(resourceId) ? "" : startAddress(await ctx.sdk.resource?.getConfig(resourceId));
        if (!live) return;
        if (start === null) {
          setOpening({ state: "no-address" });
          return;
        }
        let saved: SavedAddress | null = null;
        try {
          saved = decodeSaved(await ctx.sdk.appletState?.get({ resourceId, scopeKey: SAVED_KEY }));
        } catch {
          // Without the saved address the browser opens at its start address.
        }
        if (!live) return;
        const url = openingAddress(start, saved);
        setAddress(url ?? "");
        setViewUrl(url);
        setOpening({ state: "ready", start });
      } catch (error) {
        if (live) setOpening({ state: "error", message: messageOf(error) });
      }
    })();
    return () => {
      live = false;
    };
  }, [ctx, resourceId]);

  // Remember the last address, a little after it settles and when the page goes.
  const start = opening.state === "ready" ? opening.start : null;
  const pendingSave = useRef<{ timer: number; value: SavedAddress } | null>(null);
  const flushSave = useCallback(() => {
    const pending = pendingSave.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingSave.current = null;
    void ctx.sdk.appletState
      ?.set({ resourceId, scopeKey: SAVED_KEY, valueJson: encodeSaved(pending.value) })
      .catch(() => {});
  }, [ctx, resourceId]);
  const remember = useCallback(
    (url: string) => {
      if (start === null || !isWebAddress(url)) return;
      if (pendingSave.current) window.clearTimeout(pendingSave.current.timer);
      pendingSave.current = { value: { start, url }, timer: window.setTimeout(flushSave, SAVE_DELAY_MS) };
    },
    [start, flushSave],
  );
  useEffect(() => flushSave, [flushSave]);

  // The host's footer names the site.
  const host = hostOf(address);
  useEffect(() => {
    void ctx.sdk.workspaces?.setFooter?.(host ? { label: host } : null)?.catch(() => {});
  }, [ctx, host]);

  const go = useCallback(
    (target: string) => {
      setFailure(null);
      setTyped(null);
      setAddress(target);
      // The first address opens the view; later ones go through it.
      if (viewUrl === null) setViewUrl(target);
      else viewRef.current?.navigate(target);
    },
    [viewUrl],
  );

  const focusAddress = useCallback(() => {
    // The keyboard may be in the site: bring it back to this page first.
    viewRef.current?.blur();
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  }, []);

  const reload = useCallback(() => {
    setFailure(null);
    viewRef.current?.reload();
  }, []);

  const onEvent = useCallback(
    (event: BrowserViewEventLike) => {
      switch (event.type) {
        case "address":
          setAddress(event.url);
          remember(event.url);
          break;
        case "loading":
          setLoading(event.loading);
          setCanGoBack(event.canGoBack);
          setCanGoForward(event.canGoForward);
          if (event.loading) setFailure(null);
          break;
        case "failed":
          setFailure({ url: event.url, description: event.description });
          setLoading(false);
          break;
        case "new-window":
          // One browser, one page: a link that asks for a new window opens here.
          go(event.url);
          break;
        case "shortcut":
          if (event.key === "l") focusAddress();
          else if (event.key === "r") reload();
          else if (event.key === "[") viewRef.current?.back();
          else if (event.key === "]") viewRef.current?.forward();
          break;
        case "focus":
          // The user went into the site: this page's field lets go.
          inputRef.current?.blur();
          setTyped(null);
          break;
        case "closed":
          setStopped(true);
          setLoading(false);
          break;
        default:
          break;
      }
    },
    [remember, go, focusAddress, reload],
  );

  // The same keys while the keyboard is in this page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "l") focusAddress();
      else if (key === "r") reload();
      else if (key === "[") viewRef.current?.back();
      else if (key === "]") viewRef.current?.forward();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusAddress, reload]);

  if (!sdk) {
    return (
      <Notice
        title="This version of RightPlace cannot show websites inside an Applet"
        detail="Update RightPlace, then open this browser again."
      />
    );
  }
  if (opening.state === "loading") return <div className="comp-browser-applet h-full w-full bg-background" />;
  if (opening.state === "no-address") {
    return <Notice title="This browser has no address" detail="Give it an address in its settings." />;
  }
  if (opening.state === "error") {
    return <Notice title="This browser's settings could not be read" detail={opening.message} />;
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const target = toAddress(typed ?? address);
    if (!target) return;
    inputRef.current?.blur();
    go(target);
    remember(target);
    // The user is going to the site: so does the keyboard.
    viewRef.current?.focus();
  };

  const covered = failure !== null || refusal !== null || stopped;

  return (
    <div className="comp-browser-applet flex h-full w-full flex-col bg-background text-foreground">
      <div
        className="comp-browser-applet__toolbar flex shrink-0 items-center gap-1 border-b border-border/30 px-2"
        style={{ height: "var(--toolbar-height)" }}
      >
        <Button
          className="comp-browser-applet__back"
          variant="ghost"
          size="icon"
          aria-label="Back"
          title="Back"
          disabled={!canGoBack}
          onClick={() => viewRef.current?.back()}
        >
          <ArrowLeft />
        </Button>
        <Button
          className="comp-browser-applet__forward"
          variant="ghost"
          size="icon"
          aria-label="Forward"
          title="Forward"
          disabled={!canGoForward}
          onClick={() => viewRef.current?.forward()}
        >
          <ArrowRight />
        </Button>
        {loading ? (
          <Button
            className="comp-browser-applet__stop"
            variant="ghost"
            size="icon"
            aria-label="Stop"
            title="Stop"
            onClick={() => viewRef.current?.stop()}
          >
            <X />
          </Button>
        ) : (
          <Button
            className="comp-browser-applet__reload"
            variant="ghost"
            size="icon"
            aria-label="Reload"
            title="Reload"
            onClick={reload}
          >
            <RotateCw />
          </Button>
        )}
        <form className="comp-browser-applet__address-form min-w-0 flex-1" onSubmit={submit}>
          <Input
            ref={inputRef}
            className="comp-browser-applet__address w-full"
            aria-label="Address"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder="Search or type an address"
            autoFocus={viewUrl === null}
            value={typed ?? address}
            onChange={(event) => setTyped(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={() => setTyped(null)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setTyped(null);
                event.currentTarget.blur();
              }
            }}
          />
        </form>
      </div>
      <div className="comp-browser-applet__page relative min-h-0 flex-1">
        {viewUrl !== null && (
          <BrowserView
            key={viewKey}
            ref={viewRef}
            sdk={sdk}
            url={viewUrl}
            // The site lies over this page: it steps aside for a notice.
            visible={tabVisible && !covered}
            onEvent={onEvent}
            onError={setRefusal}
            className="absolute inset-0"
          />
        )}
        {covered && (
          <div className="comp-browser-applet__notice absolute inset-0 flex items-center justify-center bg-background p-6">
            {refusal !== null ? (
              <NoticeBody title="RightPlace did not show this website" detail={refusal} />
            ) : stopped ? (
              <NoticeBody
                title="This page stopped"
                detail="The website's process ended."
                action="Open again"
                onAction={() => {
                  setStopped(false);
                  setFailure(null);
                  // Open again where it stopped, not where the tab first opened.
                  if (isWebAddress(address)) setViewUrl(address);
                  setViewKey((key) => key + 1);
                }}
              />
            ) : (
              <NoticeBody
                title="This site can't be reached"
                detail={[hostOf(failure?.url ?? "") || failure?.url, failure?.description].filter(Boolean).join(": ")}
                action="Try again"
                onAction={() => {
                  const target = failure?.url && isWebAddress(failure.url) ? failure.url : address;
                  go(target);
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface NoticeBodyProps {
  title: string;
  detail?: string;
  action?: string;
  onAction?: () => void;
}

function NoticeBody({ title, detail, action, onAction }: NoticeBodyProps) {
  return (
    <div className="comp-browser-applet__notice-body flex max-w-md flex-col items-center gap-2 text-center">
      <Globe size={28} className="opacity-70" />
      <div className="font-medium">{title}</div>
      {detail ? <div className="break-words opacity-70">{detail}</div> : null}
      {action ? (
        <Button className="comp-browser-applet__notice-action mt-2" variant="outline" onClick={onAction}>
          {action}
        </Button>
      ) : null}
    </div>
  );
}

function Notice(props: NoticeBodyProps) {
  return (
    <div className="comp-browser-applet comp-browser-applet--notice flex h-full w-full items-center justify-center bg-background p-6 text-foreground">
      <NoticeBody {...props} />
    </div>
  );
}
