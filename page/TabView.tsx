import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Globe } from "lucide-react";
import {
  BrowserView,
  Button,
  type BrowserViewEventLike,
  type BrowserViewHandle,
  type BrowserViewSdkLike,
} from "@rightplace/ui";
import { hostOf, isWebAddress } from "./address.js";
import type { Laid } from "./size.js";
import type { BrowserTab } from "./tabs.js";

export interface TabHandle {
  navigate(url: string): void;
  back(): void;
  forward(): void;
  /** `fresh`: nothing of it from the cache. */
  reload(fresh?: boolean): void;
  stop(): void;
  focus(): void;
  blur(): void;
}

export interface TabViewProps {
  tab: BrowserTab;
  visible: boolean;
  sdk: BrowserViewSdkLike;
  /** How wide and how large the website is shown; null: as wide as there is room. */
  laid: Laid | null;
  onTabEvent: (tabId: string, event: BrowserViewEventLike) => void;
  register: (tabId: string, handle: TabHandle | null) => void;
  /** The host's id of this tab's view as it opens, and null as it closes (for the
   *  sidebar's hover card picture, which the host draws). */
  onViewId?: (tabId: string, viewId: string | null) => void;
}

/** An older RightPlace shows websites at their own size only. */
export const zoomOf = (sdk: BrowserViewSdkLike | undefined) =>
  (sdk as { zoom?(args: { viewId: string; zoom: number }): Promise<void> } | undefined)?.zoom;

interface Failure {
  url: string;
  description: string;
}

/**
 * One website tab: its BrowserView and its notices. All mounted tabs stay alive; only the
 * visible one is shown to the native view layer. State and notices are moved from the
 * single-view BrowserPage unchanged.
 */
export default function TabView({ tab, visible, sdk, laid, onTabEvent, register, onViewId }: TabViewProps) {
  const onViewIdRef = useRef(onViewId);
  onViewIdRef.current = onViewId;
  // A new view shows its website at its own size.
  const [viewId, setViewId] = useState<string | null>(null);
  const zoomed = useRef<{ viewId: string | null; zoom: number }>({ viewId: null, zoom: 1 });
  const zoom = laid?.zoom ?? 1;
  useEffect(() => {
    const before = zoomed.current.viewId === viewId ? zoomed.current.zoom : 1;
    zoomed.current = { viewId, zoom: before };
    if (viewId === null || before === zoom) return;
    zoomed.current.zoom = zoom;
    void zoomOf(sdk)?.({ viewId, zoom }).catch(() => {});
  }, [sdk, viewId, zoom]);
  // The same SDK, telling the page which view id belongs to this tab.
  const tabSdk = useMemo<BrowserViewSdkLike>(() => {
    const wrapped = Object.create(sdk) as BrowserViewSdkLike;
    wrapped.open = async (args) => {
      // The tab's own id names the view, so this Applet's backend finds it for an agent.
      const opened = await sdk.open({ ...args, key: tab.id } as typeof args);
      setViewId(opened.viewId);
      onViewIdRef.current?.(tab.id, opened.viewId);
      return opened;
    };
    wrapped.close = async (args) => {
      onViewIdRef.current?.(tab.id, null);
      return sdk.close(args);
    };
    return wrapped;
  }, [sdk, tab.id]);
  const browserRef = useRef<BrowserViewHandle>(null);
  const pendingFocusRef = useRef(false);
  const [address, setAddress] = useState(tab.url ?? "");
  // The address the view was opened at; changed only when a stopped view is opened again.
  const [viewUrl, setViewUrl] = useState(tab.url ?? "");
  const [loading, setLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [viewKey, setViewKey] = useState(0);

  const go = useCallback((target: string) => {
    setFailure(null);
    setAddress(target);
    browserRef.current?.navigate(target);
  }, []);

  // After a failed load the view has no page of its own to load again: the address that failed is opened.
  const failureRef = useRef(failure);
  failureRef.current = failure;
  const openViewRef = useRef(viewId);
  openViewRef.current = viewId;

  const handle = useMemo<TabHandle>(
    () => ({
      navigate: (target) => {
        setFailure(null);
        setAddress(target);
        browserRef.current?.navigate(target);
      },
      back: () => browserRef.current?.back(),
      forward: () => browserRef.current?.forward(),
      reload: (fresh) => {
        const failed = failureRef.current?.url;
        setFailure(null);
        if (failed && isWebAddress(failed)) browserRef.current?.navigate(failed);
        else if (fresh && openViewRef.current) void sdk.reload({ viewId: openViewRef.current, fresh: true } as { viewId: string }).catch(() => {});
        else browserRef.current?.reload();
      },
      stop: () => browserRef.current?.stop(),
      focus: () => {
        pendingFocusRef.current = true;
        browserRef.current?.focus();
      },
      blur: () => {
        pendingFocusRef.current = false;
        browserRef.current?.blur();
      },
    }),
    [sdk],
  );

  useEffect(() => {
    register(tab.id, handle);
    return () => register(tab.id, null);
  }, [handle, register, tab.id]);

  const onEvent = useCallback(
    (event: BrowserViewEventLike) => {
      if (pendingFocusRef.current && (event.type === "address" || event.type === "loading")) {
        pendingFocusRef.current = false;
        browserRef.current?.focus();
      }
      switch (event.type) {
        case "address":
          setAddress(event.url);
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
        case "closed":
          setStopped(true);
          setLoading(false);
          break;
        default:
          break;
      }
      onTabEvent(tab.id, event);
    },
    [onTabEvent, tab.id],
  );

  const covered = failure !== null || refusal !== null || stopped;

  return (
    <div
      className="comp-browser-applet__tab-view absolute inset-0"
      data-tab-id={tab.id}
      aria-busy={loading || undefined}
      data-can-go-back={canGoBack ? "true" : "false"}
      data-can-go-forward={canGoForward ? "true" : "false"}
    >
      <BrowserView
        key={viewKey}
        ref={browserRef}
        sdk={tabSdk}
        url={viewUrl}
        // The site lies over this page: it steps aside for a notice.
        visible={visible && !covered}
        onEvent={onEvent}
        onError={setRefusal}
        className={laid ? "absolute" : "absolute inset-0"}
        style={laid ? { left: laid.x, top: laid.y, width: laid.width, height: laid.height } : undefined}
      />
      {visible && covered && (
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
  );
}

interface NoticeBodyProps {
  title: string;
  detail?: string;
  action?: string;
  onAction?: () => void;
}

export function NoticeBody({ title, detail, action, onAction }: NoticeBodyProps) {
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
