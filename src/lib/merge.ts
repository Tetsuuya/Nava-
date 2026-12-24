import { describe, mergeDocs, openDoc } from './doc.ts';
import { docOf } from './note.ts';
import type { Content } from './note.ts';

// Several people can change the same note at the same time. What is written in it is a
// document that takes care of that by itself, see doc.ts. This is about the rest.

/** The one stretch that is different: from `start`, counted from the front and from the back. */
function span(before: string, after: string) {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start++;
  let end = 0;
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  return { start, stop: before.length - end, put: after.slice(start, after.length - end) };
}

/** Puts two changes of one title together. When they are in the same spot, yours stays. */
function mergeTitle(base: string, mine: string, theirs: string): string {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  const [a, b] = [span(base, mine), span(base, theirs)];
  const [first, second] = a.start < b.start || (a.start === b.start && a.stop < b.stop) ? [a, b] : [b, a];
  if (first.stop > second.start) return mine;
  if (first.start === second.start && first.put && second.put) {
    // Both wrote at the same spot. If one only got further than the other, take that one.
    if (first.put.startsWith(second.put)) second.put = '';
    else if (second.put.startsWith(first.put)) first.put = '';
    else return mine;
  }
  return (
    base.slice(0, first.start) + first.put + base.slice(first.stop, second.start) + second.put + base.slice(second.stop)
  );
}

export function mergeContent(base: Content, mine: Content, theirs: Content): Content & { by: string[] } {
  const doc = mergeDocs(docOf(mine), docOf(theirs));
  return {
    title: mergeTitle(base.title, mine.title, theirs.title),
    pinned: !mine.pinned === !base.pinned ? !!theirs.pinned : !!mine.pinned,
    doc,
    ...describe(openDoc(doc)),
  };
}

/** Where the cursor belongs after the title changed around it. */
export function moveCaret(before: string, after: string, position: number): number {
  const { start, stop, put } = span(before, after);
  if (position <= start) return position;
  if (position >= stop) return position + put.length - (stop - start);
  return Math.min(position, start + put.length);
}
