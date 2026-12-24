import type { Content, LineMeta } from './note.ts';

// Two devices can change the same note at the same time. Both start from what was
// saved last, so every line can be judged by itself: kept, changed, added or removed.
// When both changed the same line, both versions stay. Text is never thrown away.

interface Line {
  text: string;
  meta: LineMeta;
}

/** Past this many comparisons a note counts as rewritten, instead of freezing the page. */
const MOST_CELLS = 6_000_000;

/** For every line of `a`: where the same line is in `b`, or -1. */
export function align(a: string[], b: string[]): number[] {
  const out = new Array<number>(a.length).fill(-1);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) out[start] = start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) out[--endA] = --endB;

  const rows = endA - start;
  const width = endB - start + 1;
  if (!rows || width === 1 || rows * width > MOST_CELLS) return out;

  // common[i][j]: the most lines that the rest of `a` from i and of `b` from j share, in order.
  const common = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = width - 2; j >= 0; j--) {
      common[i * width + j] =
        a[start + i] === b[start + j]
          ? common[(i + 1) * width + j + 1] + 1
          : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  for (let i = 0, j = 0; i < rows && j < width - 1; ) {
    if (a[start + i] === b[start + j]) out[start + i++] = start + j++;
    else if (common[(i + 1) * width + j] >= common[i * width + j + 1]) i++;
    else j++;
  }
  return out;
}

const linesOf = ({ text, lines }: Content): Line[] =>
  text.split('\n').map((line, i) => ({ text: line, meta: lines[i] ?? { at: 0 } }));

/** What one side did to the base: where each base line went, and what was added before each one. */
function changes(base: Line[], side: Line[]) {
  const place = align(
    base.map((line) => line.text),
    side.map((line) => line.text),
  );
  const added: Line[][] = Array.from({ length: base.length + 1 }, () => []);
  let i = 0;
  let j = 0;
  while (i < base.length || j < side.length) {
    if (i < base.length && place[i] === j) {
      i++;
      j++;
      continue;
    }
    let next = i;
    while (next < base.length && place[next] < 0) next++;
    const until = next < base.length ? place[next] : side.length;
    // The first new line takes the place of the first one that is gone, and so on.
    for (let k = j; k < until; k++) added[Math.min(i + k - j, next)].push(side[k]);
    i = next;
    j = until;
  }
  return { place, added };
}

/** Puts both sides' new lines together. One that is only a longer version of another replaces it. */
function together(theirs: Line[], mine: Line[]): Line[] {
  const out = [...theirs];
  const open = new Set(theirs);
  for (const line of mine) {
    const twin = [...open].find(
      ({ text }) =>
        text === line.text ||
        (!!text.trim() && !!line.text.trim() && (text.includes(line.text) || line.text.includes(text))),
    );
    if (!twin) {
      out.push(line);
      continue;
    }
    open.delete(twin);
    if (line.text.length > twin.text.length) out[out.indexOf(twin)] = line;
  }
  return out;
}

const sameMeta = (a: LineMeta, b: LineMeta) =>
  a.at === b.at && a.kind === b.kind && a.private === b.private && a.by === b.by;

export function sameContent(a: Content, b: Content): boolean {
  return (
    a.title === b.title &&
    a.text === b.text &&
    a.lines.length === b.lines.length &&
    a.lines.every((meta, i) => sameMeta(meta, b.lines[i]))
  );
}

export function mergeContent(base: Content, mine: Content, theirs: Content): Content {
  const from = linesOf(base);
  const [mineLines, theirLines] = [linesOf(mine), linesOf(theirs)];
  const [a, b] = [changes(from, mineLines), changes(from, theirLines)];
  const out: Line[] = [];
  for (let i = 0; i <= from.length; i++) {
    out.push(...together(b.added[i], a.added[i]));
    if (i === from.length || a.place[i] < 0 || b.place[i] < 0) continue;
    const [ours, other] = [mineLines[a.place[i]], theirLines[b.place[i]]];
    out.push(sameMeta(ours.meta, from[i].meta) ? other : ours);
  }
  if (!out.length) out.push({ text: '', meta: mineLines[0].meta });
  return {
    title: mine.title === base.title ? theirs.title : mine.title,
    text: out.map((line) => line.text).join('\n'),
    lines: out.map((line) => line.meta),
  };
}

/** Where the cursor belongs after the text changed around it. */
export function moveCaret(before: string, after: string, position: number): number {
  if (before === after) return position;
  const old = before.split('\n');
  const fresh = after.split('\n');
  const above = before.slice(0, position).split('\n');
  const line = above.length - 1;
  const place = align(old, fresh);
  const startOf = (index: number) => fresh.slice(0, index).reduce((sum, text) => sum + text.length + 1, 0);
  if (place[line] >= 0) return startOf(place[line]) + above[line].length;
  for (let i = line - 1; i >= 0; i--) {
    if (place[i] >= 0) return startOf(place[i]) + fresh[place[i]].length;
  }
  return 0;
}
