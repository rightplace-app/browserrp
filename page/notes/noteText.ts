// A note's text. A mention is stored as an ordinary link, `[@Name](mention:user/<account>)`, the form Task uses; a field shows
// only the words. A note is somebody's text: it is drawn as text, never as HTML.
import type { NotePerson } from "./link.js";

export interface Mention { token: string; accountId: string }
export type Piece = { text: string } | { mention: string; accountId: string } | { link: string };

const quoted = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escaped = (label: string) => label.replace(/[\\[\]]/g, "\\$&");
const MENTION = /\[((?:\\[\\[\]]|[^\]\\\n]){1,200})\]\(mention:user\/([\w-]{1,100})\)/g;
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
  for (const found of body.matchAll(MENTION)) {
    plain(body.slice(from, found.index));
    out.push({ mention: found[1].replace(/\\([\\[\]])/g, "$1"), accountId: found[2] });
    from = found.index + found[0].length;
  }
  plain(body.slice(from));
  return out;
}

/** One line for a list. */
export const preview = (body: string) =>
  pieces(body).map((piece) => ("text" in piece ? piece.text : "link" in piece ? piece.link : piece.mention)).join("").replace(/\s+/g, " ").trim();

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
