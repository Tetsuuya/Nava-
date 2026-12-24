import { fromText, sameDoc } from './doc.ts';

export const MINUTE = 60_000;
export const KEEP_DELETED = 30 * 24 * 60 * MINUTE;

/** What a note says. */
export interface Content {
  title: string;
  /** The words in it, without how they look. */
  text: string;
  /** The whole of it: words, headings, tables. Missing in notes from before there was formatting. */
  doc?: string;
  /** Stays at the top of the list. */
  pinned?: boolean;
}

/** What every list and every page needs to know about a note. */
export interface AnyNote extends Content {
  id: string;
  created: number;
  edited: number;
  /** In an organization: the ids of the people who wrote in it. */
  by?: string[];
}

/** A note as it was, including whether it was deleted. */
export type Base = Content & Pick<Note, 'deletedAt'>;

/** One of your own notes. It lives on this device, and online too once you have a code. */
export interface Note extends AnyNote {
  deletedAt?: number;
  /** Something about it is not online yet. */
  dirty?: true;
  /** What is online, for as long as this device has changes that are not. Missing for a new note. */
  base?: Base;
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function blank(): AnyNote {
  const now = Date.now();
  return { id: newId(), title: '', text: '', created: now, edited: now };
}

export const docOf = (note: Content) => note.doc ?? fromText(note.text);
export const contentOf = (note: Content): Content => ({
  title: note.title,
  text: note.text,
  doc: docOf(note),
  pinned: !!note.pinned,
});
export const sameContent = (a: Content, b: Content) =>
  a.title === b.title && !a.pinned === !b.pinned && sameDoc(docOf(a), docOf(b));
export const isEmpty = (note: Content) => !note.text.trim() && !note.title.trim();

/** The lines that say something, without the signs for lists and tables. */
const filled = (note: Content) =>
  note.text
    .split('\n')
    .map((line) => line.replace(/^\s*(- |\[[ x]\] )|\|/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

export const titleOf = (note: Content) => note.title.trim() || filled(note)[0] || 'Empty note';

export const previewOf = (note: Content) =>
  filled(note)
    .slice(note.title.trim() ? 0 : 1)
    .join(' ')
    .slice(0, 140);

/** The whole note as plain text, for copying and downloading. */
export const plainText = (note: Content) => [note.title.trim(), note.text].filter(Boolean).join('\n\n');
