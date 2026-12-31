// Find in the website (Cmd/Ctrl+F): RightPlace's own find bar in a row above it, so that it covers nothing that is found.
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import * as RightPlaceUI from "@rightplace/ui";

// Taken from the whole module: a page that imports a name an older Core UI does not have would not load at all there.
const { FindBar } = RightPlaceUI as Partial<Pick<typeof RightPlaceUI, "FindBar">>;

export interface FindSdk { find?(args: { viewId: string; text: string; step?: 1 | -1 }): Promise<{ now: number; total: number }> }
export const canFind = (sdk: unknown): boolean => FindBar !== undefined && typeof (sdk as FindSdk | undefined)?.find === "function";

/** A key typed soon after another searches once. */
const TYPING_MS = 120;
/** The most RightPlace counts. */
const MOST = 1000;
const NONE = { now: 0, total: 0 };

interface Props {
  sdk: FindSdk;
  viewId: string;
  /** What was searched last, for when the bar opens again. */
  text: string;
  onText(text: string): void;
  /** Changes when the field is to have the keyboard. */
  focusKey: number;
  /** A step asked by Cmd/Ctrl+G; `turn` changes with each. */
  step: { by: 1 | -1; turn: number };
  /** Changes when the website shows another page or has loaded: the words are looked for again. */
  page: string;
  onClose(): void;
}

/** Render it only when `canFind`. */
export function PageFind({ sdk, viewId, text, onText, focusKey, step, page, onClose }: Props): ReactElement {
  const [found, setFound] = useState(NONE);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const ask = useCallback((by?: 1 | -1) => {
    const own = ++turn.current;
    setBusy(true);
    sdk.find!({ viewId, text, ...(by ? { step: by } : {}) }).then(
      (answer) => { if (own === turn.current) { setFound(answer); setBusy(false); setFailed(false); } },
      () => { if (own === turn.current) { setFound(NONE); setBusy(false); setFailed(true); } },
    );
  }, [sdk, viewId, text]);

  useEffect(() => { const wait = window.setTimeout(() => ask(), TYPING_MS); return () => window.clearTimeout(wait); }, [ask, page]);
  const asked = useRef(step.turn);
  useEffect(() => {
    if (asked.current === step.turn) return;
    asked.current = step.turn;
    ask(step.by);
  }, [ask, step]);
  // The highlights go with the bar, and with the tab it was over.
  useEffect(() => () => { turn.current += 1; void sdk.find!({ viewId, text: "" }).catch(() => {}); }, [sdk, viewId]);

  const Bar = FindBar!;
  return (
    <div className="comp-browser-applet__find" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <Bar query={text} onQueryChange={onText} now={found.now} total={found.total} busy={busy} placeholder="Find on this page" focusKey={focusKey} placement="docked"
        {...(failed && text.trim() ? { countText: "Not possible here" } : found.total >= MOST ? { countText: `${found.now + 1} of ${MOST}+` } : {})}
        onStep={(by) => ask(by)} onClose={onClose} />
    </div>
  );
}
