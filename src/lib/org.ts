import { newCode } from './codes.ts';
import { isComposing, whenWordIsDone } from './composing.ts';
import { mergeContent } from './merge.ts';
import { contentOf, sameContent } from './note.ts';
import type { AnyNote, Content } from './note.ts';
import { createSharing, forgetShares, isOver, readWhere } from './place.ts';
import type { Person, Sharing } from './place.ts';
import { readSaved } from './saved.ts';
import { lockFor, markOf, seal, unseal } from './secret.ts';
import type { Sealed } from './secret.ts';

// An organization: a set of notes that everyone with its code sees and writes in. Changes
// by others arrive by themselves. What you write is sent after a very short pause, and is
// kept on the device until it has arrived.

const PAUSE = 700;
/** Every save costs a write, so go slower while nobody else is changing anything. */
const GAP_TOGETHER = 1_500;
const GAP_ALONE = 5_000;
const TOGETHER_LASTS = 3 * 60_000;
const TRY_AGAIN = 10_000;
/** All notes are fetched when somebody opens an organization, so there has to be an end. */
export const MOST_NOTES = 300;
const MOST_MEMBERS = 500;
const PENDING = 'nava.org.';
const LIST = 'nava.orgs';

const cloud = () => import('./cloud.ts');

export interface Member {
  id: string;
  name: string;
}

/** `rev` goes up with every save, so that older news can be told from newer. */
interface Online extends Omit<AnyNote, 'id'> {
  by: string[];
  rev: number;
}
/** What you wrote and is not online yet. `base` is what it started from. */
interface Pending extends AnyNote {
  base: Content;
}

export interface OrgState {
  notes: AnyNote[];
  /** You, once you have said who you are. */
  me: Member | null;
  members: Member[];
  /** False until the notes have arrived for the first time. */
  ready: boolean;
  problem: string;
}

// ---- The organizations this device knows ----

export interface KnownOrg {
  code: string;
  name: string;
  /** Who you are there. */
  me?: Member;
}

export function knownOrgs(): KnownOrg[] {
  try {
    const list = JSON.parse(localStorage.getItem(LIST) ?? '[]');
    return Array.isArray(list) ? list.filter((org) => typeof org?.code === 'string') : [];
  } catch {
    return [];
  }
}

function keep(list: KnownOrg[]) {
  try {
    localStorage.setItem(LIST, JSON.stringify(list));
  } catch {
    // Then it has to be opened with its code again.
  }
}
const without = (code: string) => knownOrgs().filter((org) => org.code !== code);
const remember = (org: KnownOrg) => keep([org, ...without(org.code)]);
const myselfIn = (code: string) => knownOrgs().find((org) => org.code === code)?.me;
export const leaveOrg = (code: string) => keep(without(code));

// ---- Making and opening one ----

export async function createOrg(name: string): Promise<string> {
  const { addOrg } = await cloud();
  for (;;) {
    const code = newCode();
    const lock = await lockFor(code);
    if (!(await addOrg(lock.id, await seal(lock, { name })))) continue;
    remember({ code, name });
    return code;
  }
}

export async function openOrg(code: string): Promise<Org | null> {
  const [{ readOrg, watchOrg, addMember, changeOrgNote, removeOrgNote, putPlace, explain }, lock] = await Promise.all([
    cloud(),
    lockFor(code),
  ]);
  const found = await readOrg(lock.id);
  if (!found) return null;
  const { name: said } = (await unseal(lock, found)) as { name?: unknown };
  const orgName = typeof said === 'string' && said ? said : 'Organization';
  remember({ code, name: orgName, me: myselfIn(code) });

  const online = new Map<string, Online>();
  const pending = new Map<string, Pending>();
  const sending = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const lastSent = new Map<string, number>();
  const listeners = new Set<() => void>();
  let lastCompany = 0;
  let state: OrgState = { notes: [], me: myselfIn(code) ?? null, members: [], ready: false, problem: '' };
  let closed = false;

  const keyOf = (id: string) => `${PENDING}${code}.${id}`;
  function setPending(id: string, note: Pending | null) {
    if (note) pending.set(id, note);
    else pending.delete(id);
    try {
      if (note) localStorage.setItem(keyOf(id), JSON.stringify(note));
      else localStorage.removeItem(keyOf(id));
    } catch {
      // It is still sent, it just would not survive closing the page first.
    }
  }

  function tell(change: Partial<OrgState> = {}) {
    const notes = new Map<string, AnyNote>();
    for (const [id, note] of online) notes.set(id, { ...note, id });
    for (const [id, note] of pending) notes.set(id, note);
    state = { ...state, ...change, notes: [...notes.values()].sort((a, b) => b.edited - a.edited) };
    listeners.forEach((listener) => listener());
  }

  const read = async (sealed: Sealed): Promise<Online> => {
    const value = await unseal(lock, sealed);
    const { rev } = value as { rev?: unknown };
    const saved = readSaved(value);
    return { ...saved, by: saved.by ?? [], rev: typeof rev === 'number' ? rev : 0 };
  };

  /** Puts what others wrote under what you wrote and have not sent yet. */
  function rebase(id: string) {
    const [mine, theirs] = [pending.get(id), online.get(id)];
    if (!mine || !theirs || sameContent(mine.base, theirs)) return;
    const content = mergeContent(mine.base, mine, theirs);
    setPending(id, sameContent(content, theirs) ? null : { ...mine, ...content, base: contentOf(theirs) });
  }

  function schedule(id: string, wait?: number) {
    if (closed || sending.has(id) || !pending.has(id)) return;
    clearTimeout(timers.get(id));
    const gap = Date.now() - lastCompany < TOGETHER_LASTS ? GAP_TOGETHER : GAP_ALONE;
    const next = (lastSent.get(id) ?? 0) + gap - Date.now();
    timers.set(id, setTimeout(send, wait ?? Math.max(PAUSE, next), id));
  }

  async function send(id: string) {
    const mine = pending.get(id);
    if (!mine || sending.has(id)) return;
    clearTimeout(timers.get(id));
    sending.add(id);
    let failed = false;
    try {
      let result: Online | undefined;
      await changeOrgNote(lock.id, id, async (sealed) => {
        const theirs = sealed && (await read(sealed));
        const content = theirs
          ? mergeContent(mine.base, mine, theirs)
          : { ...contentOf(mine), by: mine.by ?? [] };
        result = {
          ...content,
          created: theirs?.created ?? mine.created,
          edited: Math.max(mine.edited, theirs?.edited ?? 0),
          rev: (theirs?.rev ?? Date.now()) + 1,
        };
        return seal(lock, result);
      });
      if (!sameContent(result!, mine)) await whenWordIsDone();
      if ((online.get(id)?.rev ?? 0) < result!.rev) online.set(id, result!);
      const now = pending.get(id);
      if (now) {
        const content = mergeContent(mine, now, result!);
        setPending(id, sameContent(content, result!) ? null : { ...now, ...content, base: contentOf(result!) });
      }
      tell({ problem: '' });
    } catch (error) {
      failed = true;
      tell({ problem: explain(error) });
    }
    lastSent.set(id, Date.now());
    sending.delete(id);
    await applyNews();
    schedule(id, failed ? TRY_AGAIN : undefined);
  }

  // News waits while the same note is being sent, or a word is being put together.
  const news = new Map<string, Online | null>();
  async function applyNews() {
    if (!news.size) return;
    if (isComposing()) await whenWordIsDone();
    let changed = false;
    for (const [id, theirs] of news) {
      if (sending.has(id)) continue;
      news.delete(id);
      const known = online.get(id);
      if (theirs && known && theirs.rev <= known.rev) continue;
      changed = true;
      if (theirs) online.set(id, theirs);
      else online.delete(id);
      rebase(id);
      if (state.ready) lastCompany = Date.now();
    }
    if (changed) tell();
  }

  let queue = Promise.resolve();
  let stop = () => {};
  function watch() {
    if (closed) return;
    stop = watchOrg(
      lock.id,
      'notes',
      MOST_NOTES,
      (changes) => {
        queue = queue
          .then(async () => {
            for (const { id, sealed } of changes) {
              const theirs = sealed && (await read(sealed).catch(() => undefined));
              if (theirs !== undefined) news.set(id, theirs);
            }
            await applyNews();
            if (!state.ready) {
              tell({ ready: true, problem: '' });
              for (const id of pending.keys()) schedule(id);
            }
          })
          .catch(console.error);
      },
      (error) => {
        tell({ problem: explain(error) });
        setTimeout(watch, TRY_AGAIN);
      },
    );
  }

  // Only needed for names, so a hiccup here is no reason to bother anyone.
  let stopMembers = () => {};
  function watchMembers() {
    if (closed) return;
    stopMembers = watchOrg(
      lock.id,
      'members',
      MOST_MEMBERS,
      async (changes) => {
        const found = await Promise.all(
          changes.map(async ({ id, sealed }) => {
            const value = sealed && ((await unseal(lock, sealed).catch(() => null)) as { name?: unknown } | null);
            return typeof value?.name === 'string' ? [{ id, name: value.name }] : [];
          }),
        );
        const members = new Map([...state.members, ...found.flat()].map((member) => [member.id, member]));
        tell({ members: [...members.values()].sort((a, b) => a.name.localeCompare(b.name)) });
      },
      () => setTimeout(watchMembers, TRY_AGAIN),
    );
  }

  // One after the other, so that the last thing you said is what stays.
  let placing = Promise.resolve();
  const sharing = createSharing(code, (where) => {
    const id = state.me?.id;
    if (!id) return Promise.resolve();
    return new Promise((done, failed) => {
      placing = placing
        .then(async () => {
          const sealed = where && (await seal(lock, where));
          // Offline this only answers once there is a connection. Nothing has to wait for that.
          putPlace(lock.id, id, sealed).then(done, failed);
        })
        .catch(failed);
    });
  });

  // What was written here before and never arrived.
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(keyOf(''))) continue;
      const note = JSON.parse(localStorage.getItem(key)!) as Pending;
      pending.set(note.id, note);
    }
  } catch {
    // Nothing that can be read.
  }

  const sendAll = () => {
    if (document.visibilityState === 'hidden') for (const id of pending.keys()) send(id);
  };
  const back = () => {
    for (const id of pending.keys()) schedule(id, 0);
  };
  document.addEventListener('visibilitychange', sendAll);
  window.addEventListener('online', back);
  watch();
  watchMembers();

  return {
    code,
    name: orgName,
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async join(typed, pin) {
      const name = typed.trim().replace(/\s+/g, ' ');
      // The same name gives the same id, so there is never a second person with it.
      const id = (await markOf(lock, `name ${name.normalize('NFKC').toLowerCase()}`)).slice(0, 16);
      const mark = await markOf(lock, `pin ${id} ${pin}`);
      const found = await addMember(lock.id, id, await seal(lock, { name, pin: mark }));
      let mine: Member = { id, name };
      if (found) {
        const known = (await unseal(lock, found)) as { name?: unknown; pin?: unknown };
        if (known.pin !== mark) return false;
        mine = { id, name: typeof known.name === 'string' ? known.name : name };
      }
      remember({ code, name: orgName, me: mine });
      tell({ me: mine });
      return true;
    },
    sharing,
    watchPlaces(listener, onError) {
      const people = new Map<string, Person>();
      let turn = Promise.resolve();
      let stopped = false;
      let end = () => {};
      const start = () => {
        if (stopped) return;
        end = watchOrg(
          lock.id,
          'places',
          MOST_MEMBERS,
          (changes) => {
            turn = turn.then(async () => {
              for (const { id, sealed } of changes) {
                const where = sealed && readWhere(await unseal(lock, sealed).catch(() => null));
                if (where) people.set(id, { ...where, id });
                else people.delete(id);
                // Their page was closed before the time was up. Then somebody else cleans up.
                if (where && isOver(where, Date.now() - 5 * 60_000)) putPlace(lock.id, id, null).catch(() => undefined);
              }
              if (!stopped) listener([...people.values()]);
            });
          },
          (error) => {
            onError(explain(error));
            setTimeout(start, TRY_AGAIN);
          },
        );
      };
      start();
      return () => {
        stopped = true;
        end();
      };
    },
    isSaved: (id) => !pending.has(id),
    edit(note) {
      const before = online.get(note.id);
      const base = pending.get(note.id)?.base ?? (before ? contentOf(before) : { title: '', text: '' });
      setPending(note.id, { ...note, base, edited: Date.now() });
      tell();
      schedule(note.id);
    },
    async remove(id) {
      // A save that is on its way would bring the note back.
      while (sending.has(id)) await new Promise((go) => setTimeout(go, 50));
      clearTimeout(timers.get(id));
      sending.add(id);
      try {
        await removeOrgNote(lock.id, id);
      } catch (error) {
        sending.delete(id);
        schedule(id);
        throw error;
      }
      sending.delete(id);
      news.delete(id);
      setPending(id, null);
      online.delete(id);
      tell();
    },
    close() {
      for (const id of pending.keys()) send(id);
      closed = true;
      sharing.close();
      stop();
      stopMembers();
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', sendAll);
      window.removeEventListener('online', back);
    },
  };
}

export interface Org extends KnownOrg {
  state(): OrgState;
  subscribe(listener: () => void): () => void;
  /**
   * Says who you are. The same name and PIN bring you back on any device. Resolves with
   * false when somebody else has the name, or the PIN is wrong.
   */
  join(name: string, pin: string): Promise<boolean>;
  /** Showing the others where you are. */
  sharing: Sharing;
  /** Everyone who is on the map. It costs reads, so only for as long as somebody looks at it. */
  watchPlaces(listener: (people: Person[]) => void, onError: (problem: string) => void): () => void;
  /** Whether everyone has your last change. */
  isSaved(id: string): boolean;
  /** Changes a note, or adds it when it is new. */
  edit(note: AnyNote): void;
  /** Deletes a note for everyone. */
  remove(id: string): Promise<void>;
  close(): void;
}

/** Something written in an organization has not reached the others yet. */
export const hasUnsent = () => Object.keys(localStorage).some((key) => key.startsWith(PENDING));
export function forgetOrgs() {
  localStorage.removeItem(LIST);
  forgetShares();
}
