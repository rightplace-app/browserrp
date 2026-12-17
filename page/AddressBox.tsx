import { useEffect, useMemo, useRef, useState } from "react";
import { Input, Modal } from "@rightplace/ui";
import { hostOf, toAddress } from "./address.js";
import { injectBrowserStyles } from "./browserStyles.js";
import { suggest, type BrowserTab, type FoundVisit } from "./tabs.js";

injectBrowserStyles();

export type AddressBoxMode = "current" | "new";

export type AddressBoxChoice =
  | { type: "tab"; tabId: string }
  | { type: "url"; url: string };

export interface AddressBoxProps {
  mode: AddressBoxMode;
  initialText: string;
  tabs: BrowserTab[];
  /** Visited addresses for a text, from RightPlace. */
  findVisits: (text: string) => Promise<FoundVisit[]>;
  onClose: () => void;
  onChoose: (choice: AddressBoxChoice) => void;
}

/**
 * The centred address box: type an address or search, with suggestions from the open
 * tabs and the history RightPlace keeps. Drawn by the page inside its own area with the host's
 * Modal (portaled to body, so the native website is cut out under it).
 */
export default function AddressBox({ mode, initialText, tabs, findVisits, onClose, onChoose }: AddressBoxProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initialText);
  const [highlight, setHighlight] = useState<number | null>(null);
  // The visits found for a text belong to that text only.
  const [found, setFound] = useState<{ text: string; visits: FoundVisit[] }>({ text: "", visits: [] });
  useEffect(() => {
    let live = true;
    void findVisits(text).then((visits) => {
      if (live) setFound({ text, visits });
    });
    return () => {
      live = false;
    };
  }, [findVisits, text]);
  const suggestions = useMemo(
    () => suggest(text, tabs, found.text === text ? found.visits : []),
    [text, tabs, found],
  );

  useEffect(() => {
    setText(initialText);
    setHighlight(null);
  }, [initialText, mode]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialText, mode]);

  const chooseSuggestion = (index: number) => {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    if (suggestion.kind === "tab" && suggestion.tabId) {
      onChoose({ type: "tab", tabId: suggestion.tabId });
      return;
    }
    onChoose({ type: "url", url: suggestion.url });
  };

  const submit = () => {
    if (highlight !== null && suggestions[highlight]) {
      chooseSuggestion(highlight);
      return;
    }
    const target = toAddress(text);
    if (!target) return;
    onChoose({ type: "url", url: target });
  };

  const moveHighlight = (direction: 1 | -1) => {
    if (suggestions.length === 0) return;
    setHighlight((current) => {
      if (current === null) return direction === 1 ? 0 : suggestions.length - 1;
      return (current + direction + suggestions.length) % suggestions.length;
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      aria-label="Address"
      className="comp-browser-applet__address-box"
    >
      <div className="comp-browser-applet__address-box-body">
        <Input
          ref={inputRef}
          className="comp-browser-applet__address-input"
          aria-label="Address"
          placeholder="Search or type an address"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setHighlight(null);
          }}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              moveHighlight(1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              moveHighlight(-1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              submit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onClose();
            }
          }}
        />
        {suggestions.length > 0 ? (
          <div className="comp-browser-applet__suggestions" role="listbox" aria-label="Suggestions">
            {suggestions.map((suggestion, index) => {
              const host = hostOf(suggestion.url);
              const title = suggestion.title || host || suggestion.url;
              const label = title;
              return (
                <button
                  key={`${suggestion.kind}:${suggestion.id}:${suggestion.url}`}
                  type="button"
                  role="option"
                  aria-selected={highlight === index}
                  className={`comp-browser-applet__suggestion ${
                    highlight === index ? "comp-browser-applet__suggestion--highlighted" : ""
                  }`}
                  data-rp-id={suggestion.id}
                  data-rp-type="browser.suggestion"
                  data-rp-label={label}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => chooseSuggestion(index)}
                >
                  <span className="comp-browser-applet__suggestion-head">
                    {suggestion.kind === "tab" ? (
                      <span className="comp-browser-applet__suggestion-kind">Switch to tab</span>
                    ) : null}
                    <span className="comp-browser-applet__suggestion-title">{title}</span>
                  </span>
                  {host ? <span className="comp-browser-applet__suggestion-host">{host}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
