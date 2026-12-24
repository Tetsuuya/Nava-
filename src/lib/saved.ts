import { describe, fromText, openDoc } from './doc.ts';
import { mergeContent } from './merge.ts';
import { contentOf, sameContent } from './note.ts';
import type { AnyNote, Base, Note } from './note.ts';

/** What is kept online for one note. */
export type Saved = Omit<AnyNote, 'id'> & Pick<Note, 'deletedAt'>;

export const baseOf = (note: Base): Base => ({ ...contentOf(note), deletedAt: note.deletedAt });

export const pack = (note: Note): Saved => ({
  ...baseOf(note),
  created: note.created,
  edited: note.edited,
});

/** Anyone with the code can write here, so nothing about the shape is taken for granted. */
export function readSaved(value: unknown): Saved {
  const { title, text, doc, by, pinned, created, edited, deletedAt } = (value ?? {}) as Record<string, unknown>;
  if (typeof text !== 'string') throw new Error('This note is damaged.');
  // Notes from before there was formatting have only text, and a list of names for every line.
  const lines = Array.isArray(by) ? by.map((ids) => (Array.isArray(ids) ? ids.map(String) : [])) : [];
  const whole = typeof doc === 'string' ? doc : fromText(text, lines);
  const when = typeof edited === 'number' ? edited : Date.now();
  return {
    title: typeof title === 'string' ? title : '',
    doc: whole,
    ...describe(openDoc(whole)),
    pinned: pinned === true,
    created: typeof created === 'number' ? created : when,
    edited: when,
    deletedAt: typeof deletedAt === 'number' ? deletedAt : undefined,
  };
}

/** A note that was made on another device. */
export const fromSaved = (id: string, saved: Saved): Note => ({ ...saved, id });

/**
 * Brings the online copy together with the note as it is here now.
 * `sent` is what this device put into that copy, if it just did.
 */
export function settle(now: Note, online: Saved, sent?: Base): Note {
  const base = sent ?? now.base ?? { title: '', text: '' };
  const hasChanges = !!sent || !!now.dirty;
  const content = hasChanges ? mergeContent(base, now, online) : contentOf(online);
  // The last one to delete it or bring it back decides.
  const isDecidedHere = hasChanges && now.deletedAt !== base.deletedAt;
  const deletedAt = isDecidedHere ? now.deletedAt : online.deletedAt;
  const isDone = deletedAt === online.deletedAt && sameContent(content, online);
  return {
    ...now,
    ...content,
    deletedAt,
    edited: Math.max(now.edited, online.edited),
    dirty: isDone ? undefined : true,
    base: isDone ? undefined : baseOf(online),
  };
}
