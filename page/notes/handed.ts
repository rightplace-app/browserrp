// A note as another Applet gets it (`applet.json::dataTypes`): where it is, and what it says now.
import type { DataSourceItems, DataWants } from "@rightplace/applet-sdk/v2";
import { aboutOf, type PageNote } from "./api.js";
import { preview } from "./noteText.js";

export const NOTE_TYPE = "@rightplace/browser:page-note";
/** What an element that hands over a note offers. */
export const NOTE_OFFERS = JSON.stringify([NOTE_TYPE, "@rightplace/core:url"]);

const quoted = (text: string) => text.replace(/[\\[\]]/g, "\\$&");

/** For "Send to…", where RightPlace asks for no form: every form a receiver can take. */
export const EVERY_FORM: DataWants = { types: [NOTE_TYPE], markdown: true };

export function handedNote(note: PageNote, resourceId: string, wants: DataWants): DataSourceItems {
  const words = preview(note.body);
  const title = note.title || note.page;
  const label = words.slice(0, 80);
  const markdown = [
    aboutOf(note.anchor) ? `> ${aboutOf(note.anchor).replace(/\s+/g, " ")}` : null,
    words,
    `[Note ${note.number} on ${quoted(title)}](${note.link}) · [${quoted(note.page)}](${note.page})`,
  ].filter((line) => line !== null).join("\n\n");
  const items: DataSourceItems["items"] = wants.types.includes(NOTE_TYPE) || wants.markdown
    ? [{ type: NOTE_TYPE, value: { resourceId, noteId: note.id, link: note.link, page: note.page, title, text: words }, markdown, label }]
    : wants.types.includes("@rightplace/core:url") ? [{ type: "@rightplace/core:url", value: note.page, label: title }] : [];
  return { items, resourceId, title, url: note.page };
}
