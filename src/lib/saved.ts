import { mergeContent, sameContent } from './merge.ts';
import { newId } from './note.ts';
import type { ClassInfo, Content, LineMeta, Note } from './note.ts';

/** What is kept online for one note. Everything else about it stays on the device. */
export interface Saved extends Content {
  created: number;
  edited: number;
  cls?: Pick<ClassInfo, 'code' | 'title' | 'startedAt' | 'counts' | 'people'>;
}

/** The shared part of a note, with this device's name on the lines that were written here. */
export const contentOf = ({ title, text, lines, me }: Note): Content => ({
  title,
  text,
  lines: me ? lines.map((meta) => (meta.by ? meta : { ...meta, by: me })) : lines,
});

export function pack(note: Note): Saved {
  const { created, edited, cls } = note;
  return {
    ...contentOf(note),
    created,
    edited,
    cls: cls && {
      code: cls.code,
      title: cls.title,
      startedAt: cls.startedAt,
      counts: cls.counts,
      people: cls.people,
    },
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function readLine(value: unknown, at: number): LineMeta {
  if (!isObject(value)) return { at };
  const { kind, by } = value;
  return {
    at: typeof value.at === 'number' ? value.at : at,
    ...(kind === 'missed' || kind === 'room' ? { kind } : {}),
    ...(value.private === true ? { private: true as const } : {}),
    ...(typeof by === 'string' ? { by } : {}),
  };
}

function readClass(value: unknown): Saved['cls'] {
  if (!isObject(value)) return undefined;
  const { code, title, startedAt, counts, people } = value;
  if (typeof code !== 'string' || typeof title !== 'string' || typeof startedAt !== 'number') {
    return undefined;
  }
  return {
    code,
    title,
    startedAt,
    counts: Object.fromEntries(
      Object.entries(isObject(counts) ? counts : {}).filter(([, n]) => typeof n === 'number'),
    ) as Record<number, number>,
    people: typeof people === 'number' ? people : undefined,
  };
}

/** Anyone with the code can write here, so nothing about the shape is taken for granted. */
export function readSaved(value: unknown): Saved {
  if (!isObject(value) || typeof value.text !== 'string') throw new Error('This note is damaged.');
  const { text, title, created, edited, lines } = value;
  const when = typeof edited === 'number' ? edited : Date.now();
  return {
    title: typeof title === 'string' ? title : '',
    text,
    lines: text.split('\n').map((_, i) => readLine(Array.isArray(lines) ? lines[i] : null, when)),
    created: typeof created === 'number' ? created : when,
    edited: when,
    cls: readClass(value.cls),
  };
}

/** A note that was opened with its code for the first time on this device. */
export function fromSaved(code: string, { cls, ...saved }: Saved): Note {
  return {
    ...saved,
    id: newId(),
    code,
    me: newId().slice(0, 8),
    // Opening a note is not joining its class: nothing is shared from here unless you ask for it.
    cls: cls && { ...cls, share: false, left: true },
  };
}

function mostOf(a: Record<number, number>, b: Record<number, number> = {}) {
  const out = { ...a };
  for (const [minute, count] of Object.entries(b)) {
    out[Number(minute)] = Math.max(out[Number(minute)] ?? 0, count);
  }
  return out;
}

/**
 * Brings the online copy together with the note as it is here now.
 * `sent` is what this device put into that copy, if it just did.
 */
export function settle(now: Note, online: Saved, sent?: Content): Note {
  const { title, text, lines } = online;
  const base = sent ?? now.base;
  const content = base ? mergeContent(base, contentOf(now), online) : { title, text, lines };
  const same = sameContent(content, online);
  return {
    ...now,
    ...content,
    edited: Math.max(now.edited, online.edited),
    cls: now.cls && {
      ...now.cls,
      counts: mostOf(now.cls.counts, online.cls?.counts),
      people: Math.max(now.cls.people ?? 0, online.cls?.people ?? 0) || undefined,
    },
    base: same ? undefined : { title, text, lines },
  };
}
