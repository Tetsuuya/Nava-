import { MISSED, minuteOf } from './note.ts';
import type { LineMeta, Note } from './note.ts';

/** Lines that were removed, by their text, so that undo and cut-and-paste keep their time. */
export type Lost = Map<string, LineMeta>;

const MAX_LINES_A_MINUTE = 12;
const MAX_LINE = 240;

/**
 * The page is one plain text box, so the time of each line has to be worked out
 * by comparing the text before and after every change.
 */
export function track(
  before: string,
  lines: LineMeta[],
  after: string,
  now: number,
  lost: Lost,
): LineMeta[] {
  const a = before.split('\n');
  const b = after.split('\n');

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++;
  }

  const old = a.slice(start, a.length - end);
  const fresh = b.slice(start, b.length - end);
  const oldMeta = lines.slice(start, a.length - end);
  const split = old.length === 1 && fresh.length > 1 && fresh.join('') === old[0];

  const middle = fresh.map((text, i): LineMeta => {
    const known = lost.get(text);
    const was = oldMeta[i];
    if (split) return i === 0 || !text ? (was ?? { at: now }) : { ...oldMeta[0] };
    if (was && old[i].trim()) {
      if (known) return known;
      // Writing over the "missed" mark makes the line your own.
      return was.kind === 'missed' ? { at: was.at } : was;
    }
    if (text.trim()) return known ?? { at: now };
    return was ?? { at: now };
  });

  old.forEach((text, i) => {
    if (text.trim() && oldMeta[i] && fresh[i] !== text) lost.set(text, oldMeta[i]);
  });

  return [...lines.slice(0, start), ...middle, ...lines.slice(a.length - end)];
}

/**
 * What the class may see of this note, by minute. A note with a code can be open on
 * several devices, and each one shares only what was written on it.
 */
export function sharedLines(note: Note): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  const { cls } = note;
  if (!cls?.share) return out;
  note.text.split('\n').forEach((line, i) => {
    const text = line.trim().slice(0, MAX_LINE);
    const meta = note.lines[i];
    if (!text || text === MISSED || !meta || meta.kind || meta.private) return;
    if (meta.by && meta.by !== note.me) return;
    const minute = (out[minuteOf(cls, meta.at)] ??= []);
    if (minute.length < MAX_LINES_A_MINUTE) minute.push(text);
  });
  return out;
}

/** The minutes whose shared lines differ from what was sent last. */
export function changedMinutes(
  want: Record<number, string[]>,
  posted: Record<number, string[]>,
): number[] {
  const minutes = new Set([...Object.keys(want), ...Object.keys(posted)].map(Number));
  return [...minutes].filter(
    (m) => (want[m] ?? []).join('\n') !== (posted[m] ?? []).join('\n'),
  );
}
