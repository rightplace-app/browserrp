import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { Button, Textarea } from "@rightplace/ui";
import type { NotePerson } from "./link.js";
import { asked, choices, stored, tokenFor, type Mention } from "./noteText.js";

const MOST = 10_000;

interface Props {
  people: readonly NotePerson[];
  placeholder: string;
  action: string;
  autoFocus?: boolean;
  /** What was already written, in another place. */
  first?: { text: string; mentions: Mention[] } | null;
  /** Beside the buttons. */
  beside?: ReactNode;
  onCancel?(): void;
  /** There is text in the field that was not sent, or not any more. */
  onTyping?(typing: boolean): void;
  /** Rejects when it was not stored: the text then stays. */
  onSend(body: string): Promise<unknown>;
}

/** A text field that knows people: "@" offers them. */
export function NoteField({ people, placeholder, action, autoFocus, first, beside, onCancel, onTyping, onSend }: Props): ReactElement {
  const [text, setText] = useState(first?.text ?? "");
  const [mentions, setMentions] = useState<Mention[]>(first?.mentions ?? []);
  const [asking, setAsking] = useState<{ query: string; from: number } | null>(null);
  const [marked, setMarked] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const typing = text.trim() !== "";
  const tell = useRef(onTyping);
  tell.current = onTyping;
  useEffect(() => { tell.current?.(typing); return () => tell.current?.(false); }, [typing]);
  const listId = useId();
  const offered = asking ? choices(people, asking.query) : [];
  const at = Math.min(marked, offered.length - 1);

  const look = () => {
    const input = field.current;
    const next = input && input.selectionStart === input.selectionEnd ? asked(input.value.slice(0, input.selectionStart)) : null;
    if (next?.query !== asking?.query) setMarked(0);
    setAsking(next);
  };
  const take = (person: NotePerson) => {
    const input = field.current;
    if (!input || !asking) return;
    const token = tokenFor(person, mentions);
    const after = text.slice(input.selectionStart);
    const before = `${text.slice(0, asking.from)}${token} `;
    setText(before + after);
    setMentions((all) => (all.some((one) => one.token === token) ? all : [...all, { token, accountId: person.accountId }]));
    setAsking(null);
    requestAnimationFrame(() => { input.focus(); input.setSelectionRange(before.length, before.length); });
  };
  const send = async () => {
    const body = stored(text.trim(), mentions);
    if (!body || busy) return;
    if (body.length > MOST) { setError("This note is too long."); return; }
    setBusy(true);
    setError(null);
    try {
      await onSend(body);
      setText("");
      setMentions([]);
    } catch {
      setError("This was not saved. Your text is still here.");
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Enter and the arrows belong to the input method while it composes a character.
    if (event.nativeEvent.isComposing) return;
    if (offered.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setMarked((at + (event.key === "ArrowDown" ? 1 : offered.length - 1)) % offered.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); take(offered[at]); return; }
      if (event.key === "Escape") { event.preventDefault(); setAsking(null); return; }
    }
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
    else if (event.key === "Escape" && onCancel) { event.preventDefault(); onCancel(); }
  };

  return (
    <div className="comp-note-field">
      {offered.length > 0 && (
        <div id={listId} role="listbox" aria-label="People" className="comp-note-field__people">
          {offered.map((person, index) => (
            <div key={person.accountId} id={`${listId}-${index}`} role="option" aria-selected={index === at}
              className={`comp-note-field__person${index === at ? " comp-note-field__person--marked" : ""}`}
              data-rp-id={person.accountId} data-rp-type="person" data-rp-label={person.name}
              onPointerMove={() => setMarked(index)} onMouseDown={(event) => { event.preventDefault(); take(person); }}>
              {person.name}
            </div>
          ))}
        </div>
      )}
      <Textarea ref={field} className="comp-note-field__text" rows={action === "Reply" ? 2 : 3} value={text} placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder}
        role="combobox" aria-expanded={offered.length > 0} aria-controls={offered.length > 0 ? listId : undefined}
        aria-activedescendant={offered.length > 0 ? `${listId}-${at}` : undefined}
        onChange={(event) => { setText(event.target.value); look(); }} onKeyUp={look} onClick={look} onBlur={() => setAsking(null)} onKeyDown={onKeyDown} />
      {error && <div role="alert" className="comp-note-field__error">{error}</div>}
      <div className="comp-note-field__actions">
        {beside && <span className="comp-note-field__beside">{beside}</span>}
        {onCancel && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button size="sm" disabled={busy || text.trim() === ""} onClick={() => void send()}>{action}</Button>
      </div>
    </div>
  );
}
