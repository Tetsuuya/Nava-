import { newNoteCode } from './codes.ts';
import { sameContent } from './merge.ts';
import { newId } from './note.ts';
import type { Content, Note } from './note.ts';
import { contentOf, fromSaved, pack, readSaved, settle } from './saved.ts';
import type { Saved } from './saved.ts';
import { lockFor, seal, unseal } from './secret.ts';
import type { Lock } from './secret.ts';
import { store } from './store.ts';

// Keeps each note that has a code the same here and online. A note without a code
// never leaves the device.

/** A change is sent after a short pause, and then not too often: every save costs a write. */
const PAUSE = 3_000;
const SAVE_GAP = 20_000;
/** The note on screen can change on another device, so look at it now and then. */
const LOOK_GAP = 60_000;
/** For as long as somebody else is writing in the same note, go faster. */
const COMPANY_GAP = 6_000;
const COMPANY_LASTS = 3 * 60_000;
const TRY_AGAIN = 60_000;

const cloud = () => import('./cloud.ts');
const locks = new Map<string, Promise<Lock>>();
const running = new Map<string, Promise<void>>();
const alarms = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
const lastTime = new Map<string, number>();
const company = new Map<string, number>();
const problems = new Map<string, string>();
const listeners = new Set<() => void>();
let watched: string | null = null;

// While a word is being put together (Japanese, or any Android keyboard) the text
// box must be left alone, or the word is written twice.
let composing = false;
document.addEventListener('compositionstart', () => (composing = true));
document.addEventListener('compositionend', () => (composing = false));

class Busy extends Error {}

const tell = () => listeners.forEach((listener) => listener());
const isWaiting = (note: Note | undefined) => !!note?.code && !!note.base;
const waiting = () => store.all().filter(isWaiting);

function lockOf(code: string): Promise<Lock> {
  const known = locks.get(code);
  if (known) return known;
  const lock = lockFor(code);
  locks.set(code, lock);
  lock.catch(() => locks.delete(code));
  return lock;
}

/** Puts what is online into the note on this device. */
function take(id: string, code: string, online: Saved, sent?: Content) {
  const now = store.get(id);
  if (now?.code !== code) return;
  const next = settle(now, online, sent);
  if (next.text !== now.text && composing) throw new Busy();
  store.put(next);
}

async function trade(id: string) {
  const note = store.get(id);
  if (!note?.code) return;
  const { code } = note;
  const { changeNote, readNote } = await cloud();
  const lock = await lockOf(code);
  const open = async (sealed: Parameters<typeof unseal>[1]) => readSaved(await unseal(lock, sealed));

  let found = true;
  if (!isWaiting(store.get(id))) {
    const sealed = await readNote(lock.id);
    found = !!sealed;
    if (sealed) {
      const online = await open(sealed);
      const now = store.get(id);
      if (now && !now.base && !sameContent(contentOf(now), online)) company.set(id, Date.now());
      take(id, code, online);
    }
  } else {
    let result: { online: Saved; sent: Content } | undefined;
    found = await changeNote(lock.id, async (sealed) => {
      const theirs = await open(sealed);
      const now = store.get(id);
      if (now?.code !== code) return null;
      const sent = contentOf(now);
      if (now.base && !sameContent(now.base, theirs)) company.set(id, Date.now());
      const merged = settle(now, theirs);
      if (merged.text !== now.text && composing) throw new Busy();
      const online = pack(merged);
      result = { online, sent };
      return sameContent(online, theirs) ? null : seal(lock, online);
    });
    if (result) take(id, code, result.online, result.sent);
  }

  const now = store.get(id);
  if (!found && now?.code === code) {
    store.put({ ...now, code: undefined, base: undefined, codeOff: true });
  }
}

/** Sends and fetches one note. Rejects when that is not possible right now. */
function run(id: string): Promise<void> {
  const going = running.get(id);
  if (going) return going;
  clearTimeout(alarms.get(id)?.timer);
  alarms.delete(id);
  const job = trade(id)
    .then(
      () => {
        problems.delete(id);
      },
      async (error) => {
        if (!(error instanceof Busy)) {
          problems.set(id, await cloud().then(({ explain }) => explain(error), () => OFFLINE));
        }
        throw error;
      },
    )
    .finally(() => {
      running.delete(id);
      lastTime.set(id, Date.now());
      schedule(id);
      tell();
    });
  running.set(id, job);
  tell();
  return job;
}

const OFFLINE = 'You’re offline. Your notes are safe on this device.';
const quietly = (id: string) => void run(id).catch(() => undefined);

function schedule(id: string) {
  if (running.has(id)) return;
  const note = store.get(id);
  const last = lastTime.get(id) ?? 0;
  const inCompany = Date.now() - (company.get(id) ?? 0) < COMPANY_LASTS;
  let at = Infinity;
  if (problems.has(id)) at = last + TRY_AGAIN;
  else if (isWaiting(note)) {
    at = Math.max(Date.now() + PAUSE, last + (inCompany ? COMPANY_GAP : SAVE_GAP));
  } else if (note?.code && id === watched && document.visibilityState === 'visible') {
    at = last + (inCompany ? COMPANY_GAP : LOOK_GAP);
  }
  const alarm = alarms.get(id);
  if (at === Infinity || (alarm && alarm.at <= at)) return;
  clearTimeout(alarm?.timer);
  alarms.set(id, { at, timer: setTimeout(quietly, Math.max(0, at - Date.now()), id) });
}

const isStale = (id: string) => Date.now() - (lastTime.get(id) ?? 0) > PAUSE;

store.subscribe(() => waiting().forEach((note) => schedule(note.id)));
document.addEventListener('visibilitychange', () => {
  // Leaving the page is the last good moment to send what is still here.
  waiting().forEach((note) => quietly(note.id));
  if (document.visibilityState === 'visible' && watched && isStale(watched)) quietly(watched);
});
window.addEventListener('online', () => {
  new Set([...waiting().map((note) => note.id), ...problems.keys()]).forEach(quietly);
});
waiting().forEach((note) => schedule(note.id));

export const sync = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    const stop = store.subscribe(listener);
    return () => {
      listeners.delete(listener);
      stop();
    };
  },

  /** How saving this note is going, in words. */
  words(id: string): string {
    const note = store.get(id);
    if (!note?.code) return '';
    return problems.get(id) ?? (isWaiting(note) ? 'Saving…' : 'Saved');
  },

  /** The note on screen. It is kept up to date with the other devices. */
  watch(id: string | null) {
    watched = id;
    if (id && store.get(id)?.code && isStale(id)) quietly(id);
  },

  /** Makes a code for one note and saves it there. */
  async create(id: string): Promise<void> {
    const note = store.get(id);
    if (!note || note.code) return;
    const code = newNoteCode();
    const me = note.me ?? newId().slice(0, 8);
    const [{ saveNote }, lock] = await Promise.all([cloud(), lockOf(code)]);
    const online = pack({ ...note, me });
    await saveNote(lock.id, await seal(lock, online));
    lastTime.set(id, Date.now());
    const now = store.get(id) ?? note;
    store.put(settle({ ...now, code, me, codeOff: undefined }, online, contentOf({ ...note, me })));
  },

  /** Finds the note behind a code. Resolves with its id here, or null when there is none. */
  async open(code: string): Promise<string | null> {
    const known = store.all().find((note) => note.code === code);
    if (known) {
      if (known.deletedAt) store.put({ ...known, deletedAt: undefined });
      quietly(known.id);
      return known.id;
    }
    const [{ readNote }, lock] = await Promise.all([cloud(), lockOf(code)]);
    const sealed = await readNote(lock.id);
    if (!sealed) return null;
    const note = fromSaved(code, readSaved(await unseal(lock, sealed)));
    lastTime.set(note.id, Date.now());
    store.put(note);
    return note.id;
  },

  /** Removes the online copy. The note stays on this device. */
  async turnOff(id: string): Promise<void> {
    const code = store.get(id)?.code;
    if (!code) return;
    const [{ removeNote }, lock] = await Promise.all([cloud(), lockOf(code)]);
    await running.get(id)?.catch(() => undefined);
    await removeNote(lock.id);
    const now = store.get(id);
    if (now) store.put({ ...now, code: undefined, base: undefined });
    problems.delete(id);
    tell();
  },

  /** Saves what still has to be saved, then leaves nothing behind on this device. */
  async clear(): Promise<void> {
    for (let tries = 0; tries < 3 && waiting().length; tries++) {
      await Promise.all(waiting().map((note) => run(note.id)));
    }
    if (waiting().length) throw new Error('Some notes are not saved yet.');
    store.remove(...store.all().map((note) => note.id));
    locks.clear();
    await cloud()
      .then(({ forgetDevice }) => forgetDevice())
      .catch(() => undefined);
  },
};
