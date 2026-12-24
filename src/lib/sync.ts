import { newCode, readCode } from './codes.ts';
import { isComposing, whenWordIsDone } from './composing.ts';
import { KEEP_DELETED, isEmpty, sameContent } from './note.ts';
import type { Note } from './note.ts';
import { forgetOrgs, hasUnsent } from './org.ts';
import { baseOf, fromSaved, pack, readSaved, settle } from './saved.ts';
import type { Saved } from './saved.ts';
import { lockFor, seal, unseal } from './secret.ts';
import type { Lock } from './secret.ts';
import { store } from './store.ts';

// One code for one person. With it, all their notes are the same on every device: changes
// go out after a short pause, and come in by themselves. Without a code nothing ever leaves
// the device. The notes on the device always come first, so all of this can fail quietly.

/** Every save costs a write, so do not save too often. */
const PAUSE = 1_500;
const GAP = 5_000;
/** For as long as the same note is changed on another device too, go faster. */
const GAP_TOGETHER = 2_000;
const TOGETHER_LASTS = 3 * 60_000;
const TRY_AGAIN = 30_000;
/** Only what changed since last time is fetched, and a little more, to be sure. */
const OVERLAP = 10_000;
const CODE = 'nava.me';
const SEEN = 'nava.seen';
const OFFLINE = 'You’re offline. Your notes are safe on this device.';

const cloud = () => import('./cloud.ts');
const explain = (error: unknown) =>
  cloud().then(
    (online) => online.explain(error),
    () => OFFLINE,
  );

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

let code = remembered();
let lock: Promise<Lock> | null = null;
let connection: Promise<void> | null = null;
let again: ReturnType<typeof setTimeout> | undefined;
let stopWatching = () => {};
/** What is wrong with the connection, and with single notes. */
let trouble = '';
const problems = new Map<string, string>();
const sending = new Map<string, Promise<void>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const lastSent = new Map<string, number>();
const company = new Map<string, number>();

function remembered(): string | null {
  try {
    return readCode(localStorage.getItem(CODE) ?? '');
  } catch {
    return null;
  }
}
function keep(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Then the code has to be typed again next time.
  }
}
const seen = () => {
  try {
    return Number(localStorage.getItem(SEEN)) || 0;
  } catch {
    return 0;
  }
};

const waiting = () => store.all().filter((note) => note.dirty);

/** Uses another code from now on, or none. The notes on the device stay as they are. */
function switchTo(next: string | null) {
  stopWatching();
  stopWatching = () => {};
  connection = lock = null;
  clearTimeout(again);
  timers.forEach(clearTimeout);
  timers.clear();
  problems.clear();
  lastSent.clear();
  trouble = '';
  code = next;
  tell();
}

// ---- What comes in ----

async function take(id: string, online: Saved, from: string) {
  if (online.deletedAt && online.deletedAt < Date.now() - KEEP_DELETED) {
    const [{ removeMyNote }, { id: me }] = await Promise.all([cloud(), lock!]);
    removeMyNote(me, id).catch(() => undefined);
    return;
  }
  if (isComposing()) await whenWordIsDone();
  if (code !== from) return;
  const now = store.get(id);
  if (!now) {
    store.put(fromSaved(id, online));
    return;
  }
  // Older news about a note that was saved from here in the meantime.
  if (!now.dirty && online.edited < now.edited) return;
  const next = settle(now, online);
  if (!sameContent(next, now)) company.set(id, Date.now());
  store.put(next);
}

/** Starts listening. Resolves when everything that is online is here. */
function connect(): Promise<void> {
  if (!code) return Promise.resolve();
  const from = code;
  connection ??= (async () => {
    lock ??= lockFor(from);
    const [{ readPerson, watchMyNotes }, key] = await Promise.all([cloud(), lock]);
    const person = await readPerson(key.id);
    if (code !== from) return;
    if (!person) {
      // Turned off on another device. The notes stay here.
      keep(CODE, null);
      keep(SEEN, null);
      switchTo(null);
      trouble = 'Your code was turned off. Your notes are only on this device now.';
      tell();
      return;
    }
    await new Promise<void>((done, failed) => {
      let turn = Promise.resolve();
      stopWatching = watchMyNotes(
        key.id,
        Math.max(0, seen() - OVERLAP),
        (changes) => {
          turn = turn
            .then(async () => {
              let last = seen();
              for (const { id, sealed, saved } of changes) {
                if (code !== from) return;
                const online = await unseal(key, sealed)
                  .then(readSaved)
                  .catch(() => null);
                if (online) await take(id, online, from);
                last = Math.max(last, saved);
              }
              if (!store.isBlocked()) keep(SEEN, String(last));
              done();
            })
            .catch(console.error);
        },
        failed,
      );
    });
    trouble = '';
    tell();
  })().catch(async (error) => {
    const words = await explain(error);
    if (code === from) {
      lost(words);
    }
    throw error;
  });
  return connection;
}

function lost(words: string) {
  stopWatching();
  connection = null;
  trouble = words;
  clearTimeout(again);
  again = setTimeout(start, TRY_AGAIN);
  tell();
}

function start() {
  connect().then(
    () => waiting().forEach((note) => schedule(note.id)),
    () => undefined,
  );
}

// ---- What goes out ----

function send(id: string): Promise<void> {
  const going = sending.get(id);
  if (going) return going;
  clearTimeout(timers.get(id));
  timers.delete(id);
  const from = code;
  const job = (async () => {
    const sent = store.get(id);
    if (!from || !sent?.dirty) return;
    lock ??= lockFor(from);
    const [{ changeMyNote }, key] = await Promise.all([cloud(), lock]);
    let online: Saved | undefined;
    await changeMyNote(key.id, id, async (sealed) => {
      const theirs = sealed && readSaved(await unseal(key, sealed));
      if (theirs && sent.base && !sameContent(sent.base, theirs)) company.set(id, Date.now());
      online = pack(theirs ? settle(sent, theirs) : sent);
      return seal(key, online);
    });
    if (isComposing()) await whenWordIsDone();
    const now = store.get(id);
    if (now && code === from) store.put(settle(now, online!, baseOf(sent)));
  })()
    .then(
      () => {
        problems.delete(id);
      },
      async (error) => {
        const words = await explain(error);
        problems.set(id, words);
        throw error;
      },
    )
    .finally(() => {
      lastSent.set(id, Date.now());
      sending.delete(id);
      schedule(id);
      tell();
    });
  sending.set(id, job);
  tell();
  return job;
}
const quietly = (id: string) => void send(id).catch(() => undefined);

function schedule(id: string) {
  if (!code || sending.has(id) || !store.get(id)?.dirty) return;
  const isTogether = Date.now() - (company.get(id) ?? 0) < TOGETHER_LASTS;
  const gap = problems.has(id) ? TRY_AGAIN : isTogether ? GAP_TOGETHER : GAP;
  const wait = Math.max(PAUSE, (lastSent.get(id) ?? 0) + gap - Date.now());
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(quietly, wait, id));
}

/** Sends everything that is still only here, or fails. */
async function sendAll() {
  for (let tries = 0; tries < 3 && waiting().length; tries++) {
    await Promise.all(waiting().map((note) => send(note.id)));
  }
  if (waiting().length) throw new Error('Some notes are not saved yet.');
}

/** Notes that were only on this device belong to the code from now on. */
const bringAlong = () =>
  store.put(
    ...store
      .all()
      .filter((note) => !isEmpty(note))
      .map((note): Note => ({ ...note, dirty: true, base: undefined })),
  );

store.subscribe(() => {
  for (const { id } of waiting()) if (!timers.has(id)) schedule(id);
});
document.addEventListener('visibilitychange', () => {
  // Leaving the page is the last good moment to send what is still here.
  if (code) waiting().forEach((note) => quietly(note.id));
});
window.addEventListener('online', () => {
  if (!code) return;
  start();
  waiting().forEach((note) => quietly(note.id));
});
// Another tab got a code, or cleared the device.
window.addEventListener('storage', (event) => {
  if (event.key !== CODE && event.key !== null) return;
  if (remembered() === code) return;
  switchTo(remembered());
  start();
});
start();

export const sync = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    const stop = store.subscribe(listener);
    return () => {
      listeners.delete(listener);
      stop();
    };
  },

  /** Your code, once you have one. */
  code: () => code,
  /** Something about the code that the person should know. */
  trouble: () => trouble,

  /** How saving this note is going, in words. */
  words(id: string): string {
    if (!code) return '';
    return problems.get(id) || trouble || (store.get(id)?.dirty ? 'Saving…' : 'Saved online');
  },

  /** Makes your code, and puts everything on this device behind it. */
  async create(): Promise<void> {
    if (code) return;
    const { addPerson } = await cloud();
    let made: string;
    let key: Lock;
    do {
      made = newCode();
      key = await lockFor(made);
    } while (!(await addPerson(key.id, await seal(key, {}))));
    keep(SEEN, null);
    keep(CODE, made);
    switchTo(made);
    bringAlong();
    start();
    await sendAll();
  },

  /**
   * Opens all notes behind a code. What is on this device comes along. Resolves with false
   * when nobody has that code. If this device has another code, leave that one first.
   */
  async open(wanted: string): Promise<boolean> {
    if (wanted !== code) {
      const [{ readPerson }, key] = await Promise.all([cloud(), lockFor(wanted)]);
      if (!(await readPerson(key.id))) return false;
      keep(SEEN, null);
      keep(CODE, wanted);
      switchTo(wanted);
      bringAlong();
    }
    await connect();
    waiting().forEach((note) => schedule(note.id));
    return true;
  },

  /** Deletes everything online. The notes stay on this device. */
  async turnOff(): Promise<void> {
    if (!code) return;
    const [{ removePerson }, key] = await Promise.all([cloud(), lock ?? lockFor(code)]);
    // What other devices wrote last should be here before it is gone there.
    await connect();
    await Promise.all([...sending.values()].map((job) => job.catch(() => undefined)));
    await removePerson(key.id);
    keep(SEEN, null);
    keep(CODE, null);
    switchTo(null);
  },

  /** Takes your notes off this device. They stay behind your code. */
  async leave(): Promise<void> {
    if (code) await sendAll();
    keep(SEEN, null);
    keep(CODE, null);
    switchTo(null);
    store.remove(...store.all().map((note) => note.id));
  },

  /** Saves what still has to be saved, then leaves nothing behind on this device. */
  async clear(): Promise<void> {
    if (hasUnsent()) throw new Error('Some notes are not saved yet.');
    await sync.leave();
    forgetOrgs();
    await cloud()
      .then(({ forgetDevice }) => forgetDevice())
      .catch(() => undefined);
  },
};
