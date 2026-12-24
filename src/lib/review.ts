import { minuteOf } from './note.ts';
import type { Note } from './note.ts';
import type { Said } from './room.ts';

export interface Moment {
  minute: number;
  count: number;
  /** You marked it as missed, you wrote nothing around it, or you have it. */
  yours: 'missed' | 'nothing' | 'have';
}

const MOST_MOMENTS = 6;

/** How many people have to write in the same minute before it counts as a busy one. */
export function busyFrom(counts: Record<number, number>): number {
  const most = Math.max(0, ...Object.values(counts));
  return most < 3 ? Infinity : Math.max(3, Math.ceil(most * 0.7));
}

/** Where to start reviewing: the busiest minutes, and the ones you marked. */
export function moments(note: Note): Moment[] {
  const { cls } = note;
  if (!cls) return [];

  const text = note.text.split('\n');
  const wrote = new Set<number>();
  const missed = new Set<number>();
  note.lines.forEach((meta, i) => {
    if (!text[i]?.trim()) return;
    (meta.kind === 'missed' ? missed : wrote).add(minuteOf(cls, meta.at));
  });
  // You press the button just after it was said, so the mark can land a minute late.
  const marked = (minute: number) => missed.has(minute) || missed.has(minute + 1);

  const busy = busyFrom(cls.counts);
  const chosen: number[] = [];
  Object.entries(cls.counts)
    .map(([minute, count]) => ({ minute: Number(minute), count }))
    .filter(({ count }) => count >= busy)
    .sort((a, b) => b.count - a.count || a.minute - b.minute)
    .forEach(({ minute }) => {
      const nextToOne = chosen.some((other) => Math.abs(other - minute) <= 1);
      if (!nextToOne && chosen.length < MOST_MOMENTS) chosen.push(minute);
    });
  missed.forEach((minute) => {
    if (!chosen.some((other) => minute - other === 0 || minute - other === 1)) chosen.push(minute);
  });

  return chosen
    .sort((a, b) => a - b)
    .map((minute) => ({
      minute,
      count: cls.counts[minute] ?? 0,
      yours: marked(minute) ? 'missed' : wrote.has(minute) ? 'have' : 'nothing',
    }));
}

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** Puts the lines that agree most with other people's lines first, and drops repeats. */
export function rank(said: Said[]): Said[] {
  const seen = new Set<string>();
  const unique = said.filter(({ text }) => {
    const key = [...wordsOf(text)].join(' ') || text;
    return !seen.has(key) && seen.add(key);
  });
  const words = new Map(said.map((line) => [line, wordsOf(line.text)]));
  const agreement = (line: Said) => {
    const mine = words.get(line)!;
    const best = new Map<string, number>();
    for (const other of said) {
      if (other.who === line.who || !mine.size) continue;
      const shared = [...words.get(other)!].filter((w) => mine.has(w)).length / mine.size;
      best.set(other.who, Math.max(best.get(other.who) ?? 0, shared));
    }
    return [...best.values()].reduce((sum, n) => sum + n, 0);
  };
  const score = new Map(unique.map((line) => [line, agreement(line)]));
  return unique.sort((a, b) => score.get(b)! - score.get(a)!);
}
