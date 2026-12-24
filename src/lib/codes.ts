import { WORDS } from './words.ts';

export type Code = { kind: 'note' | 'class'; code: string };

const byStart = new Map(WORDS.map((word) => [word.slice(0, 4), word]));

/** A fair random number below `max` (a plain remainder would favour small numbers). */
function below(max: number): number {
  const limit = Math.floor(2 ** 32 / max) * max;
  const box = new Uint32Array(1);
  do crypto.getRandomValues(box);
  while (box[0] >= limit);
  return box[0] % max;
}

const word = () => WORDS[below(WORDS.length)];

/** Four words. They are the only lock on a note, so they have to be hard to guess. */
export const newNoteCode = () => [word(), word(), word(), word()].join('-');

/** Two words and a number: short enough to write on a board. */
export const newClassCode = () => [word(), word(), 100 + below(900)].join('-');

/** Accepts capitals, spaces, dashes, a pasted class link, and words cut to four letters. */
export function readCode(input: string): Code | null {
  const link = input.match(/[?&]c=([^&#\s]+)/);
  const parts = (link ? decodeURIComponent(link[1]) : input)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  const number = /^\d{3}$/.test(parts.at(-1) ?? '') ? parts.pop() : undefined;
  const words = parts.map((part) => {
    const match = byStart.get(part.slice(0, 4));
    return match && match.startsWith(part) ? match : undefined;
  });
  if (words.includes(undefined)) return null;

  if (number && words.length === 2) return { kind: 'class', code: [...words, number].join('-') };
  if (!number && words.length === 4) return { kind: 'note', code: words.join('-') };
  return null;
}

export const spoken = (code: string) => code.replaceAll('-', ' ');

export const classLink = (code: string) => `${location.origin}${location.pathname}?c=${code}`;
