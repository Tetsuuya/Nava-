import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newClassCode, newNoteCode, readCode } from '../src/lib/codes.ts';
import { changedMinutes, sharedLines, track } from '../src/lib/lines.ts';
import type { Lost } from '../src/lib/lines.ts';
import { align, mergeContent, moveCaret, sameContent } from '../src/lib/merge.ts';
import { MINUTE, MISSED, blank, plainText, previewOf, titleOf } from '../src/lib/note.ts';
import type { ClassInfo, Content, LineMeta, Note } from '../src/lib/note.ts';
import { busyFrom, moments, rank } from '../src/lib/review.ts';
import { contentOf, fromSaved, pack, readSaved, settle } from '../src/lib/saved.ts';
import { lockFor, seal, unseal } from '../src/lib/secret.ts';

const cls = (over: Partial<ClassInfo> = {}): ClassInfo => ({
  code: 'a-b-100', title: 'Biology', startedAt: 0, share: true, counts: {}, ...over,
});
const note = (text: string, lines: LineMeta[], info = cls()): Note => ({
  ...blank(info), text, lines,
});

/** Plays a series of texts one second apart. */
function type(steps: string[], lost: Lost = new Map()) {
  let text = '';
  let lines: LineMeta[] = [{ at: 0 }];
  steps.forEach((next, i) => {
    lines = track(text, lines, next, (i + 1) * 1000, lost);
    text = next;
    assert.equal(lines.length, text.split('\n').length, `one entry per line after "${next}"`);
  });
  return lines;
}
const times = (lines: LineMeta[]) => lines.map((line) => line.at / 1000);

test('a line gets the time of its first letter, not of the Enter before it', () => {
  assert.deepEqual(times(type(['a', 'a\n', 'a\nb', 'a\nbc'])), [1, 3]);
});
test('editing an old line keeps its time', () => {
  assert.deepEqual(times(type(['a', 'a\n', 'a\nb', 'ax\nb'])), [1, 3]);
});
test('splitting a line keeps the time of both halves', () => {
  assert.deepEqual(times(type(['one two', 'one \ntwo'])), [1, 1]);
});
test('undoing a removal brings the times back', () => {
  assert.deepEqual(times(type(['a', 'a\n', 'a\nb', 'a', 'a\nb'])), [1, 3]);
});
test('inserting above moves times down with their lines', () => {
  assert.deepEqual(times(type(['a', '\na', 'new\na'])), [3, 1]);
});
test('a missed mark is kept, and writing over it makes the line your own', () => {
  const lost: Lost = new Map([[MISSED, { at: 9000, kind: 'missed' }]]);
  const steps = ['a', 'a\n', `a\n${MISSED}\n`];
  assert.deepEqual(type(steps, lost)[1], { at: 9000, kind: 'missed' });
  assert.deepEqual(type([...steps, 'a\nmine\n'], lost)[1], { at: 9000 });
});
test('keeping a line from the class marks it as theirs', () => {
  const lost: Lost = new Map([
    [MISSED, { at: 9000, kind: 'missed' }],
    ['theirs', { at: 9000, kind: 'room' }],
  ]);
  assert.deepEqual(type(['a', 'a\n', `a\n${MISSED}\n`, 'a\ntheirs\n'], lost)[1], {
    at: 9000, kind: 'room',
  });
});

test('only your own, non-private lines are shared', () => {
  const n = note(`mine\nsecret\n${MISSED}\ntheirs\n  \nlater`, [
    { at: 0 }, { at: 1, private: true }, { at: 2, kind: 'missed' }, { at: 3, kind: 'room' },
    { at: 4 }, { at: MINUTE },
  ]);
  assert.deepEqual(sharedLines(n), { 0: ['mine'], 1: ['later'] });
  assert.deepEqual(sharedLines({ ...n, cls: cls({ share: false }) }), {});
});
test('a device shares only the lines that were written on it', () => {
  const n = note('here\nthere\nnew', [{ at: 0, by: 'me' }, { at: 0, by: 'phone' }, { at: 0 }]);
  assert.deepEqual(sharedLines({ ...n, me: 'me' }), { 0: ['here', 'new'] });
});
test('only minutes that changed are sent, including ones taken back', () => {
  assert.deepEqual(changedMinutes({ 0: ['a'], 1: ['b'] }, { 0: ['a'], 2: ['c'] }).sort(), [1, 2]);
});

test('codes survive capitals, spaces, links and cut words', () => {
  assert.deepEqual(readCode(' Mango RIVER 417 '), { kind: 'class', code: 'mango-river-417' });
  assert.deepEqual(readCode('https://x.app/?c=mango-river-417#a'), {
    kind: 'class', code: 'mango-river-417',
  });
  assert.equal(readCode('mang rive 417')?.code, 'mango-river-417');
  assert.equal(readCode('mango river zebra zoo')?.kind, 'note');
  for (const wrong of ['', 'mango', 'mango river', 'mango river 41', 'mangoes river 417', 'qqqq river zebra zoo']) {
    assert.equal(readCode(wrong), null, wrong);
  }
  for (let i = 0; i < 500; i++) {
    const [a, b] = [newNoteCode(), newClassCode()];
    assert.deepEqual(readCode(a), { kind: 'note', code: a });
    assert.deepEqual(readCode(b), { kind: 'class', code: b });
  }
});

test('busy minutes need at least three people', () => {
  assert.equal(busyFrom({ 0: 2, 1: 1 }), Infinity);
  assert.equal(busyFrom({ 0: 20, 1: 5 }), 14);
});
test('looking back finds busy minutes and says what you have', () => {
  const n = note(`had it\n${MISSED}`, [{ at: 2 * MINUTE }, { at: 9 * MINUTE, kind: 'missed' }], cls({
    counts: { 0: 1, 2: 18, 3: 17, 6: 20, 9: 4 },
  }));
  assert.deepEqual(moments(n), [
    { minute: 2, count: 18, yours: 'have' },
    { minute: 6, count: 20, yours: 'nothing' },
    { minute: 9, count: 4, yours: 'missed' },
  ]);
});
test('lines that agree with others come first, and repeats are dropped', () => {
  const said = ['lunch soon', 'half the moon is lit', 'Half the moon is lit!', 'half is always lit'].map(
    (text, i) => ({ id: `${i}`, who: `${i}`, text }),
  );
  const ranked = rank(said).map((line) => line.text);
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0], 'half the moon is lit');
  assert.equal(ranked.at(-1), 'lunch soon');
});

test('a note is called by its title, or else by its first line', () => {
  const n = { ...blank(), text: '\nGroceries\nrice\neggs' };
  assert.equal(titleOf(n), 'Groceries');
  assert.equal(previewOf(n), 'rice eggs');
  const named = { ...n, title: ' Saturday ' };
  assert.equal(titleOf(named), 'Saturday');
  assert.equal(previewOf(named), 'Groceries rice eggs');
  assert.equal(plainText(named), 'Saturday\n\n\nGroceries\nrice\neggs');
  assert.equal(titleOf(blank()), 'Empty note');
});

test('a saved note opens only with its own code', async () => {
  const [mine, again, other] = await Promise.all(
    ['mango-river-zebra-zoo', 'mango-river-zebra-zoo', 'mango-river-zebra-zone'].map(lockFor),
  );
  assert.equal(mine.id, again.id);
  assert.match(mine.id, /^[0-9a-f]{64}$/);
  assert.notEqual(mine.id, other.id);
  const sealed = await seal(mine, { text: 'héllo' });
  assert.deepEqual(await unseal(again, sealed), { text: 'héllo' });
  assert.ok(!new TextDecoder().decode(sealed.data).includes('llo'));
  await assert.rejects(unseal(other, sealed));
});

// ---- Two devices in one note ----

const content = (text: string, title = ''): Content => ({
  title,
  text,
  lines: text.split('\n').map((_, i) => ({ at: i })),
});
const merged = (base: string, mine: string, theirs: string) =>
  mergeContent(content(base), content(mine), content(theirs)).text;

test('changes in different places come together', () => {
  assert.equal(merged('a\nb\nc', 'a!\nb\nc', 'a\nb\nc!'), 'a!\nb\nc!');
  assert.equal(merged('a\nb', 'a\nb\nmine', 'theirs\na\nb'), 'theirs\na\nb\nmine');
  assert.equal(merged('a\nb\nc', 'a\nc', 'a\nb\nc\nd'), 'a\nc\nd', 'one removes, one adds');
  assert.equal(merged('a\nfoo', 'a\nfoo more', 'a\nfoo\nbar'), 'a\nfoo more\nbar');
  assert.equal(merged('one\ntwo', 'one!\ntwo', 'one\ntwo!'), 'one!\ntwo!', 'neighbouring lines');
});
test('both writing at the end keeps both', () => {
  assert.equal(merged('a\n', 'a\nmine', 'a\ntheirs'), 'a\ntheirs\nmine');
  assert.equal(merged('a\n', 'a\nmine\n', 'a\ntheirs\n'), 'a\ntheirs\nmine\n');
  assert.equal(merged('', 'mine', 'theirs'), 'theirs\nmine');
});
test('two versions of one line both stay, unless one contains the other', () => {
  assert.equal(merged('cells', 'cells divide', 'cells grow'), 'cells grow\ncells divide');
  assert.equal(merged('cel', 'cells divide', 'cells'), 'cells divide');
  assert.equal(merged('cel', 'cells', 'cells divide'), 'cells divide');
  assert.equal(merged('a\nb', 'a', 'a\nb changed'), 'a\nb changed', 'a change beats a removal');
  assert.equal(merged('a', 'a\nsame', 'a\nsame'), 'a\nsame', 'the same addition is there once');
});
test('nothing changes when only one side changed', () => {
  for (const [base, other] of [['a\nb\nc', 'x\na\n\nc\ny'], ['', 'a\nb'], ['a\nb', ''], ['a\n\n\nb', 'a\nb\n\n']]) {
    assert.equal(merged(base, base, other), other);
    assert.equal(merged(base, other, base), other);
    assert.equal(merged(base, other, other), other);
  }
});
test('titles and line details merge too', () => {
  const base = content('a\nb', 'Old');
  const mine = { ...base, title: 'New', lines: [{ at: 0, private: true as const }, { at: 1 }] };
  const theirs = { ...base, lines: [{ at: 0 }, { at: 1, kind: 'room' as const }] };
  assert.deepEqual(mergeContent(base, mine, theirs), {
    title: 'New', text: 'a\nb', lines: [{ at: 0, private: true }, { at: 1, kind: 'room' }],
  });
});
test('two people editing at random: every new line survives, and both end up the same', () => {
  let seed = 7;
  const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
  let word = 0;
  const change = (text: string) => {
    const lines = text.split('\n');
    const added: string[] = [];
    for (let i = random(4); i >= 0; i--) {
      const at = random(lines.length + 1);
      if (random(4) === 0 && lines.length > 1) lines.splice(Math.min(at, lines.length - 1), 1);
      else {
        added.push(`w${++word}.`);
        lines.splice(at, random(3) === 0 ? 1 : 0, added.at(-1)!);
      }
    }
    return { text: lines.join('\n'), added: added.filter((line) => lines.includes(line)) };
  };
  for (let round = 0; round < 3000; round++) {
    const base = Array.from({ length: random(6) + 1 }, () => ['', 'a', 'b', `w${++word}.`][random(4)]).join('\n');
    const [mine, theirs] = [change(base), change(base)];
    const result = mergeContent(content(base), content(mine.text), content(theirs.text));
    const lines = result.text.split('\n');
    assert.equal(lines.length, result.lines.length);
    for (const line of [...mine.added, ...theirs.added]) {
      assert.equal(lines.filter((other) => other === line).length, 1, JSON.stringify({ base, mine, theirs, lines }));
    }
    // The first device then fetches the result, without having changed anything since.
    assert.ok(sameContent(mergeContent(content(theirs.text), content(theirs.text), result), result));
  }
});
test('a long note is compared quickly', () => {
  const lines = Array.from({ length: 2000 }, (_, i) => `line ${i % 700}`);
  const started = performance.now();
  const mine = ['x', ...lines.filter((_, i) => i % 9), 'y'].join('\n');
  const theirs = ['z', ...lines.filter((_, i) => i % 7)].join('\n');
  assert.ok(merged(lines.join('\n'), mine, theirs).startsWith('z\nx\n'));
  assert.ok(performance.now() - started < 1500, `${performance.now() - started} ms`);
  assert.deepEqual(align(['a', 'b', 'c'], ['b', 'x', 'c']), [-1, 0, 2]);
});
test('the cursor stays with its line', () => {
  const at = (before: string, after: string) => {
    const moved = after.replace('|', '');
    assert.equal(moveCaret(before.replace('|', ''), moved, before.indexOf('|')), after.indexOf('|'), after);
  };
  at('a\nhel|lo', 'new\na\nhel|lo\nend');
  at('a\nhel|lo\nb', 'a!\nhel|lo\nb!');
  at('one\ngo|ne\ntwo', 'one|\ntwo');
  at('|', '|');
  at('a\n|', 'a\ntheirs\n|');
});

const saved = (text: string, over: Partial<Note> = {}): Note => ({
  ...blank(), text, lines: text.split('\n').map(() => ({ at: 1 })), code: 'a-b-c-d', me: 'here', ...over,
});
test('a note comes back from online as it was, and takes part in nothing by itself', () => {
  const n = saved('mine\ntheirs', { title: 'Astronomy', cls: cls({ counts: { 3: 9 }, people: 24, posted: { 0: ['mine'] }, hidden: ['x'] }) });
  const back = fromSaved('a-b-c-d', readSaved(JSON.parse(JSON.stringify(pack(n)))));
  assert.equal(back.title, 'Astronomy');
  assert.equal(back.text, n.text);
  assert.deepEqual(back.lines, [{ at: 1, by: 'here' }, { at: 1, by: 'here' }]);
  assert.notEqual(back.me, 'here');
  assert.deepEqual(back.cls, { code: 'a-b-100', title: 'Biology', startedAt: 0, counts: { 3: 9 }, people: 24, share: false, left: true });
  assert.deepEqual(sharedLines({ ...back, cls: { ...back.cls!, share: true } }), {}, 'not shared twice');
});
test('what somebody else saved cannot break the note', () => {
  assert.throws(() => readSaved(null));
  assert.throws(() => readSaved({ text: 5 }));
  const odd = readSaved({ text: 'a\nb\nc', title: 9, lines: [{ at: 'x', kind: 'zzz' }, null], cls: { code: 1 } });
  assert.equal(odd.title, '');
  assert.equal(odd.cls, undefined);
  assert.deepEqual(odd.lines.map((line) => Object.keys(line)), [['at'], ['at'], ['at']]);
});
test('writing goes on while a note is being saved', () => {
  const online = saved('a\nb');
  const base = contentOf(online);
  // Sent "a, b, c" and typed "d" before the answer came. Meanwhile someone else had added "x".
  const sent = contentOf(saved('a\nb\nc'));
  const now = saved('a\nb\nc\nd', { base });
  const answer = pack(saved('x\na\nb\nc'));
  const next = settle(now, answer, sent);
  assert.equal(next.text, 'x\na\nb\nc\nd');
  assert.equal(next.base?.text, 'x\na\nb\nc', 'still has to send the last line');
  const done = settle(next, pack(next), contentOf(next));
  assert.equal(done.base, undefined);
  assert.equal(done.text, next.text);
});
test('a class keeps the highest count that any device has seen', () => {
  const now = saved('a', { cls: cls({ counts: { 1: 5, 2: 9 }, people: 20 }) });
  const other = pack(saved('a', { cls: cls({ counts: { 1: 7, 4: 3 }, people: 24 }) }));
  const { cls: result } = settle(now, other);
  assert.deepEqual(result?.counts, { 1: 7, 2: 9, 4: 3 });
  assert.equal(result?.people, 24);
});
