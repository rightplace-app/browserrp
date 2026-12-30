// The menu of a note: what installed Applets registered for such an item (`ctx.sdk.dataTypes.actions`), and the note's own
// entries. No Applet is named here: an entry is there while its Applet is.
import { Check, Plus, RotateCcw, Send, Trash2 } from "lucide-react";
import type { ContextMenuItem } from "@rightplace/ui";
import type { AppletCtx, DataSendAnswer, DataSourceItems, DataWants } from "@rightplace/applet-sdk/v2";
import { EVERY_FORM } from "./handed.js";

export interface DataAction { id: string; label: string }
/** A RightPlace from before them has neither. */
interface Registered {
  actions?(wants: DataWants): Promise<DataAction[]>;
  run?(actionId: string, items: DataSourceItems): Promise<DataSendAnswer>;
}
export const registeredOf = (sdk: AppletCtx["sdk"]): Registered => ((sdk as { dataTypes?: Registered }).dataTypes ?? {});

/** The menu does not wait longer for the entries of others. */
const WAIT_MS = 300;

/** Asked each time a menu opens, so that an Applet that was removed is not in it. */
export async function registeredActions(sdk: AppletCtx["sdk"]): Promise<DataAction[]> {
  const { actions, run } = registeredOf(sdk);
  if (!actions || !run) return [];
  const late = new Promise<DataAction[]>((done) => setTimeout(() => done([]), WAIT_MS));
  const told = await Promise.race([Promise.resolve().then(() => actions(EVERY_FORM)), late]).catch(() => []);
  return Array.isArray(told) ? told.filter((one) => typeof one?.id === "string" && typeof one.label === "string" && one.label.trim() !== "") : [];
}

export interface NoteMenuInput {
  actions: readonly DataAction[];
  resolved: boolean;
  canWrite: boolean;
  onRun(action: DataAction): void;
  /** Absent in a RightPlace that cannot send. */
  onSend?: () => void;
  onResolve(): void;
  onDelete(): void;
}

export function noteMenu({ actions, resolved, canWrite, onRun, onSend, onResolve, onDelete }: NoteMenuInput): ContextMenuItem[] {
  const others: ContextMenuItem[] = [
    ...actions.map((action) => ({ label: action.label, icon: Plus, onAction: () => onRun(action) })),
    ...(onSend ? [{ label: "Send to…", icon: Send, onAction: onSend }] : []),
  ];
  const own: ContextMenuItem[] = canWrite ? [
    { label: resolved ? "Open again" : "Resolve", icon: resolved ? RotateCcw : Check, onAction: onResolve },
    { label: "Delete note", icon: Trash2, danger: true, onAction: onDelete },
  ] : [];
  return [...others, ...(others.length > 0 && own.length > 0 ? [{ label: "", separator: true, onAction: () => {} }] : []), ...own];
}

/** A right-click on a field, a link or selected text is for that, not for the note. */
export function isForNote(target: EventTarget | null, selected: string): boolean {
  return selected.trim() === "" && !(target as Element | null)?.closest?.("input, textarea, a, [contenteditable='true']");
}
