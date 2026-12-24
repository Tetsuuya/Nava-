import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newCode, readCode, spoken } from '../src/lib/codes.ts';
import * as Y from 'yjs';
import { FIELD, describe, fromText, mergeDocs, openDoc, sameDoc, saveDoc } from '../src/lib/doc.ts';
import { mergeContent, moveCaret } from '../src/lib/merge.ts';
import { blank, contentOf, plainText, previewOf, sameContent, titleOf } from '../src/lib/note.ts';
import type { Content, Note } from '../src/lib/note.ts';
import { ago, distance, inWords, isOver, readWhere } from '../src/lib/place.ts';
import { fromSaved, pack, readSaved, settle } from '../src/lib/saved.ts';
import { shareLinks } from '../src/lib/share.ts';
import { lockFor, markOf, seal, unseal } from '../src/lib/secret.ts';

test('codes survive spaces, dashes and links', () => {
  for (const right of ['48271936', ' 4827 1936 ', '48-27-19-36', 'https://x.app/note/#c=48271936', '４８２７1936']) {
    assert.equal(readCode(right), '48271936', right);
  }
  for (const wrong of ['', 'mango', '4827193', '482719365', 'a48271936']) assert.equal(readCode(wrong), null, wrong);
  for (let i = 0; i < 500; i++) {
    const code = newCode();
    assert.equal(readCode(spoken(code)), code);
  }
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
    ['48271936', '48271936', '48271937'].map(lockFor),
  );
  assert.equal(mine.id, again.id);
  assert.match(mine.id, /^[0-9a-f]{64}$/);
  assert.notEqual(mine.id, other.id);
  const sealed = await seal(mine, { text: 'héllo' });
  assert.deepEqual(await unseal(again, sealed), { text: 'héllo' });
  assert.ok(!new TextDecoder().decode(sealed.data).includes('llo'));
  await assert.rejects(unseal(other, sealed));
  assert.equal(await markOf(mine, 'ana'), await markOf(again, 'ana'));
  assert.notEqual(await markOf(mine, 'ana'), await markOf(other, 'ana'));
});

// ---- Several people in one note ----

const content = (text: string, title = ''): Content => ({ title, text, doc: fromText(text), pinned: false });
const textOf = (doc: string) => describe(openDoc(doc)).text;

/** Changes a document the way the editor does. */
function change(doc: string, action: (page: Y.XmlFragment) => void): string {
  const open = openDoc(doc);
  open.transact(() => action(open.getXmlFragment(FIELD)));
  return saveDoc(open);
}
function element(name: string, ...inside: (Y.XmlElement | string)[]) {
  const made = new Y.XmlElement(name);
  made.insert(
    0,
    inside.map((one) => (typeof one === 'string' ? new Y.XmlText(one) : one)),
  );
  return made;
}
const line = (text: string) => element('paragraph', text);
const words = (page: Y.XmlFragment, at: number) => (page.get(at) as Y.XmlElement).get(0) as Y.XmlText;

test('two people in one note: everything both wrote is there, for both of them', () => {
  const base = fromText('one two three\nmiddle\nend');
  const mine = change(base, (page) => {
    words(page, 0).insert(3, ' MINE');
    page.insert(3, [line('my line')]);
  });
  const theirs = change(base, (page) => {
    words(page, 0).insert(13, ' THEIRS');
    words(page, 0).format(4, 3, { bold: {} });
    page.delete(1, 1);
  });
  const both = mergeDocs(mine, theirs);
  assert.equal(textOf(both), 'one MINE two three THEIRS\nend\nmy line');
  assert.equal(textOf(mergeDocs(theirs, mine)), textOf(both));
  assert.ok(sameDoc(both, mergeDocs(theirs, mine)));
  assert.ok(sameDoc(mergeDocs(both, mine), both), 'nothing is there twice');
  assert.ok(!sameDoc(mine, theirs));
  assert.ok(!sameDoc(base, change(base, (page) => words(page, 0).format(0, 3, { bold: {} }))), 'bold is a change');
});

test('two people editing at random end up with the same note', () => {
  let seed = 7;
  const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
  let word = 0;
  for (let round = 0; round < 300; round++) {
    const base = fromText(Array.from({ length: random(5) + 1 }, () => `w${++word}.`).join('\n'));
    const added: string[] = [];
    const edit = (doc: string) =>
      change(doc, (page) => {
        if (page.length > 1 && random(2)) page.delete(random(page.length), 1);
        for (let i = random(4); i >= 0; i--) {
          added.push(`w${++word}.`);
          page.insert(random(page.length + 1), [line(added.at(-1)!)]);
        }
      });
    const [mine, theirs] = [edit(base), edit(base)];
    const lines = textOf(mergeDocs(mine, theirs)).split('\n');
    assert.deepEqual(lines, textOf(mergeDocs(theirs, mine)).split('\n'));
    for (const one of added) assert.equal(lines.filter((other) => other === one).length, 1);
  }
});

test('lists and tables have words too, and say who wrote them', () => {
  const doc = change('', (page) => {
    const done = element('taskItem', line('milk'));
    done.setAttribute('checked', true as unknown as string);
    page.insert(0, [
      element('heading', 'Food'),
      element('bulletList', element('listItem', line('rice'), element('bulletList', element('listItem', line('brown'))))),
      element('orderedList', element('listItem', line('a')), element('listItem', line('b'))),
      element('taskList', done, element('taskItem', line('eggs'))),
      element('table', element('tableRow', element('tableHeader', line('Who')), element('tableCell', line('What')))),
    ]);
    words(page, 0).format(0, 2, { by: { id: 'ana' } });
    words(page, 0).format(2, 2, { by: { id: 'ben' } });
  });
  assert.deepEqual(describe(openDoc(doc)), {
    text: 'Food\n- rice\n  - brown\n1. a\n2. b\n[x] milk\n[ ] eggs\n| Who | What |',
    by: ['ana', 'ben'],
  });
  const note = { ...blank(), text: '| | |\n[x] milk\n| Who | What |' };
  assert.equal(titleOf(note), 'milk');
  assert.equal(previewOf(note), 'Who What');
});

test('a note from before there was formatting is the same on every device', () => {
  assert.equal(fromText('héllo\n\n👋 end'), fromText('héllo\n\n👋 end'));
  assert.equal(textOf(fromText('héllo\n\n👋 end')), 'héllo\n\n👋 end');
  assert.deepEqual(describe(openDoc(fromText('a\nb', [['ana'], ['ben', 'cy']]))).by, ['ana', 'cy']);
  assert.ok(sameDoc(fromText(''), saveDoc(openDoc(''))));
  const old = readSaved({ text: 'a\nb', by: [['ana'], []], edited: 1 });
  assert.equal(textOf(old.doc!), 'a\nb');
  assert.deepEqual(old.by, ['ana']);
});

test('a long note is put together quickly', () => {
  const base = fromText(Array.from({ length: 2000 }, (_, i) => `this is line ${i}`).join('\n'));
  const [mine, theirs] = [1, 1500].map((at) => change(base, (page) => page.insert(at, [line('new')])));
  const started = performance.now();
  assert.equal(textOf(mergeDocs(mine, theirs)).split('\n').length, 2002);
  assert.ok(performance.now() - started < 1000, `${performance.now() - started} ms`);
});

test('titles and pins merge too', () => {
  const base = content('a', 'Old');
  const both = mergeContent(base, { ...base, title: 'New' }, { ...base, pinned: true });
  assert.deepEqual([both.title, both.text, both.pinned], ['New', 'a', true]);
  assert.equal(mergeContent({ ...base, pinned: true }, base, { ...base, pinned: true }).pinned, false);
  const title = (from: string, mine: string, theirs: string) =>
    mergeContent(content('', from), content('', mine), content('', theirs)).title;
  assert.equal(title('one two', 'ONE two', 'one TWO'), 'ONE TWO');
  assert.equal(title('a cat', 'a dog', 'a fox'), 'a dog');
  assert.equal(title('cel', 'cells divide', 'cells'), 'cells divide');
});

test('the cursor in the title stays with its letters', () => {
  assert.equal(moveCaret('Trip', 'Our Trip', 4), 8);
  assert.equal(moveCaret('Trip', 'Trip home', 2), 2);
  assert.equal(moveCaret('Trip', 'T', 3), 1);
});

const saved = (text: string, over: Partial<Note> = {}): Note => ({ ...blank(), text, ...over });
test('a note comes back from online as it was', () => {
  const note = saved('mine', { title: 'Astronomy', pinned: true });
  const back = fromSaved(note.id, readSaved(JSON.parse(JSON.stringify(pack(note)))));
  assert.ok(sameContent(back, note));
  assert.equal(back.id, note.id);
});
test('what somebody else saved cannot break the note', () => {
  assert.throws(() => readSaved(null));
  assert.throws(() => readSaved({ text: 5 }));
  assert.throws(() => readSaved({ text: 'a', doc: 'not a document' }));
  const odd = readSaved({ text: 'a', title: 9, pinned: 'x', created: null });
  assert.equal(odd.title, '');
  assert.equal(odd.pinned, false);
  assert.equal(typeof odd.created, 'number');
});
test('writing goes on while a note is being saved', () => {
  const add = (doc: string, at: number, text: string) => change(doc, (page) => page.insert(at, [line(text)]));
  const note = (doc: string, over: Partial<Note> = {}) => saved(textOf(doc), { doc, ...over });
  const online = note(fromText('a\nb'));
  const base = contentOf(online);
  // Sent "a, b, c" and typed "d" before the answer came. Meanwhile someone else had added "x".
  const sent = note(add(online.doc!, 2, 'c'));
  const now = note(add(sent.doc!, 3, 'd'), { base, dirty: true });
  const answer = pack(note(add(sent.doc!, 0, 'x')));
  const next = settle(now, answer, contentOf(sent));
  assert.equal(next.text, 'x\na\nb\nc\nd');
  assert.equal(next.base?.text, 'x\na\nb\nc', 'still has to send the last line');
  const done = settle(next, pack(next), contentOf(next));
  assert.equal(done.base, undefined);
  assert.equal(done.dirty, undefined);
  assert.equal(done.text, next.text);
});

test('places on the map', () => {
  const [paris, london] = [{ lat: 48.8566, lng: 2.3522 }, { lat: 51.5074, lng: -0.1278 }];
  assert.ok(Math.abs(distance(paris, london) - 343_500) < 1500);
  assert.equal(distance(paris, paris), 0);
  assert.deepEqual([4, 347, 1500, 12_400].map(inWords), ['10 m', '350 m', '1.5 km', '12 km']);
  const minute = 60_000;
  const now = 1e12;
  assert.equal(ago(now - minute, now), 'now');
  assert.equal(ago(now - 12.5 * minute, now), '12 minutes ago');
  const where = { ...paris, accuracy: 5, at: now, until: now + 480 * minute };
  assert.equal(isOver(where, now + 59 * minute), false);
  assert.equal(isOver(where, now + 61 * minute), true, 'not heard from for an hour');
  assert.equal(isOver({ ...where, until: now + minute }, now + 2 * minute), true, 'the time is up');
  assert.deepEqual(readWhere({ ...where, extra: 1 }), where);
  for (const wrong of [null, {}, { ...where, lat: 91 }, { ...where, lng: NaN }, { ...where, at: '1' }]) {
    assert.equal(readWhere(wrong), null);
  }
});

test('a shared link arrives whole, with its code', () => {
  const link = 'https://x.app/org/#c=48271936';
  const links = Object.fromEntries(shareLinks('Tom & Co in Nava', 'Join “Tom & Co”.', link));
  assert.equal(new URL(links.WhatsApp).searchParams.get('text'), `Join “Tom & Co”.\n${link}`);
  assert.equal(new URL(links.Telegram).searchParams.get('url'), link);
  assert.equal(new URL(links.Email).searchParams.get('subject'), 'Tom & Co in Nava');
  assert.equal(new URL(links.Email).searchParams.get('body'), `Join “Tom & Co”.\n${link}`);
});

test('deleting a note on one device and changing it on another', () => {
  const online = saved('a', { doc: fromText('a') });
  const base = { ...contentOf(online), deletedAt: undefined };
  const gone = pack({ ...online, deletedAt: 5 });
  assert.equal(settle(online, gone).deletedAt, 5, 'nothing changed here, so it is deleted here too');
  const pinned = settle({ ...online, pinned: true, base, dirty: true }, gone);
  assert.equal(pinned.deletedAt, 5);
  assert.equal(pinned.dirty, true, 'the change is still sent');
  const back = settle({ ...online, base: { ...base, deletedAt: 5 }, dirty: true }, gone);
  assert.equal(back.deletedAt, undefined, 'brought back here');
  assert.equal(back.dirty, true);
  assert.equal(readSaved(JSON.parse(JSON.stringify(gone))).deletedAt, 5);
  const fresh = settle(saved('new', { doc: fromText('new'), dirty: true }), pack(saved('')));
  assert.equal(fresh.text, 'new', 'a note that was never online');
});
