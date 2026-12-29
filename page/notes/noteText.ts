// A note's text. A mention is stored as an ordinary link, `[@Name](mention:user/<account>)`, the form Task uses; a field shows
// only the words. A note is somebody's text: it is drawn as text, never as HTML.
import type { NotePerson } from "./link.js";

export interface Mention { token: string; accountId: string }
/** `place`: a named link into RightPlace, which opens it and shows its card (`<a href>` is enough). */
export type Piece = { text: string } | { mention: string; accountId: string } | { link: string } | { place: string; link: string };

const quoted = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escaped = (label: string) => label.replace(/[\\[\]]/g, "\\$&");
const NAMED = /\[((?:\\[\\[\]]|[^\]\\\n]){1,200})\]\((?:mention:user\/([\w-]{1,100})|(https:\/\/rightplace\.app\/open#\/[^\s()<>"']{1,2000}))\)/g;
const ADDRESS = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}]/g;

/** `text` of a field with the words of `mentions` as links. */
export function stored(text: string, mentions: readonly Mention[]): string {
  const tokens = [...new Set(mentions.map((one) => one.token))].sort((a, b) => b.length - a.length);
  if (tokens.length === 0) return text;
  const account = new Map(mentions.map((one) => [one.token, one.accountId]));
  return text.replace(new RegExp(tokens.map(quoted).join("|"), "g"), (token) => `[${escaped(token)}](mention:user/${account.get(token)})`);
}

/** The parts of a stored text, to draw. */
export function pieces(body: string): Piece[] {
  const out: Piece[] = [];
  const plain = (text: string) => {
    let from = 0;
    for (const found of text.matchAll(ADDRESS)) {
      if (found.index > from) out.push({ text: text.slice(from, found.index) });
      out.push({ link: found[0] });
      from = found.index + found[0].length;
    }
    if (from < text.length) out.push({ text: text.slice(from) });
  };
  let from = 0;
  for (const found of body.matchAll(NAMED)) {
    plain(body.slice(from, found.index));
    const name = found[1].replace(/\\([\\[\]])/g, "$1");
    out.push(found[2] ? { mention: name, accountId: found[2] } : { place: name, link: found[3] });
    from = found.index + found[0].length;
  }
  plain(body.slice(from));
  return out;
}

/** One line for a list. */
export const preview = (body: string) =>
  pieces(body).map((piece) => ("text" in piece ? piece.text : "mention" in piece ? piece.mention : "place" in piece ? piece.place : piece.link))
    .join("").replace(/\s+/g, " ").trim();

/** The answer a note gets once it was sent somewhere: what was made there, as a link. Null when the receiver names no place. */
export function sentReply(label: string | undefined, open: string | undefined): string | null {
  const at = /^rightplace:\/\/app\/([^\s()<>"']+)$/.exec(open ?? "");
  if (!at) return null;
  const name = (label ?? "").replace(/\s+/g, " ").trim().slice(0, 150) || "Sent";
  return `[${escaped(name)}](https://rightplace.app/open#/${at[1]})`;
}

/** The "@word" being typed at the end of `before`, at the start of a word only. */
export function asked(before: string): { query: string; from: number } | null {
  const found = /(?:^|[\s([{"'])@([^\n@]{0,40})$/u.exec(before);
  return found ? { query: found[1], from: before.length - found[1].length - 1 } : null;
}

/** Whom `query` can mean: names, or words of a name, that begin with it. Not the person who writes. */
export function choices(people: readonly NotePerson[], query: string): NotePerson[] {
  const wanted = query.toLocaleLowerCase();
  return people.filter((one) => {
    const name = one.name.toLocaleLowerCase();
    return !one.me && (name.startsWith(wanted) || name.split(/\s+/).some((word) => word.startsWith(wanted)));
  }).slice(0, 8);
}

/** The words for `person` beside `known`: two people with one name do not become one. */
export function tokenFor(person: NotePerson, known: readonly Mention[]): string {
  for (let n = 1; ; n += 1) {
    const token = n === 1 ? `@${person.name}` : `@${person.name} (${n})`;
    if (!known.some((one) => one.token === token && one.accountId !== person.accountId)) return token;
  }
}
