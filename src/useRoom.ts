import { useCallback, useEffect, useRef, useState } from 'react';
import { changedMinutes, sharedLines } from './lib/lines.ts';
import { CLASS_LENGTH, MINUTE, PRACTICE, minuteOf } from './lib/note.ts';
import type { ClassInfo, Note } from './lib/note.ts';
import { practiceRoom } from './lib/practice.ts';
import type { Room, Said, Shown } from './lib/room.ts';
import { store } from './lib/store.ts';

const RETRY = 15_000;
/** How many older minutes to fetch at a time, for people who join late. */
const CATCH_UP = 10;
/** Most people arrive in the first minutes. After that, counting them less often is enough. */
const ARRIVING = 10;
const BOARD_EVERY = 5_000;

export const isLive = (cls: ClassInfo | undefined): cls is ClassInfo =>
  !!cls && !cls.left && (cls.code === PRACTICE || isRunning(cls));

export const isRunning = (cls: ClassInfo) => Date.now() < cls.startedAt + CLASS_LENGTH;

const openRoom = async (cls: ClassInfo, live: boolean): Promise<Room> =>
  cls.code === PRACTICE
    ? practiceRoom(cls, live)
    : (await import('./lib/cloud.ts')).enterClass(cls.code, live);

/** Changes what a note knows about its class. That does not count as editing the note. */
export function changeClass(id: string, change: Partial<ClassInfo>) {
  const note = store.get(id);
  if (note?.cls) store.put({ ...note, cls: { ...note.cls, ...change } });
}

export interface RoomState {
  room: Room | null;
  live: boolean;
  /** False while the class cannot be reached. Notes keep working. */
  connected: boolean;
  /** The minute of the class that it is now. */
  minute: number;
  caption: string;
  /** Sends what is new or changed to the class. */
  share(): void;
}

/** Keeps one note in touch with its class: sends its lines, and asks how busy each minute was. */
export function useRoom(note: Note, onBoard: boolean): RoomState {
  const { id, cls } = note;
  const live = isLive(cls);
  const code = cls?.code;
  const [room, setRoom] = useState<Room | null>(null);
  const [connected, setConnected] = useState(true);
  const [minute, setMinute] = useState(0);
  const [caption, setCaption] = useState('');
  const sending = useRef(false);

  useEffect(() => {
    if (!code) return;
    let gone = false;
    let retry: ReturnType<typeof setTimeout>;
    const enter = async () => {
      const current = store.get(id)?.cls;
      if (!current) return;
      try {
        const opened = await openRoom(current, live);
        if (gone) return;
        setMinute(minuteOf(current, opened.now()));
        setRoom(opened);
        setConnected(true);
      } catch {
        if (gone) return;
        setConnected(false);
        retry = setTimeout(enter, RETRY);
      }
    };
    enter();
    return () => {
      gone = true;
      clearTimeout(retry);
      setRoom(null);
      setCaption('');
    };
  }, [id, code, live]);

  const share = useCallback(async () => {
    if (!room || !live || sending.current) return;
    sending.current = true;
    try {
      const current = store.get(id);
      if (!current?.cls) return;
      const want = sharedLines(current);
      const posted = { ...current.cls.posted };
      for (const m of changedMinutes(want, posted)) {
        await room.post(m, want[m] ?? []);
        if (want[m]) posted[m] = want[m];
        else delete posted[m];
        changeClass(id, { posted: { ...posted } });
      }
      setConnected(true);
    } catch {
      setConnected(false);
    } finally {
      sending.current = false;
    }
  }, [room, live, id]);

  useEffect(() => {
    if (!room || !live) return;
    let gone = false;
    /** For each minute: when it was asked about last, also in minutes of the class. */
    const asked = new Map<number, number>();
    let round = 0;

    const look = async () => {
      const current = store.get(id)?.cls;
      if (!current || document.visibilityState === 'hidden') return;
      const now = minuteOf(current, room.now());
      setMinute(now);
      setCaption(room.caption?.() ?? '');

      const older: number[] = [];
      for (let m = now - 1; m >= 0 && older.length < CATCH_UP; m--) {
        // People finish their lines late, so ask once more in each of the two minutes after it.
        // Every question counts towards what the database gives away for free.
        const last = asked.get(m);
        const isDue =
          last === undefined
            ? m >= now - 2 || current.counts[m] === undefined
            : last < Math.min(now, m + 2);
        if (isDue) older.push(m);
      }
      const minutes = [now, ...older];
      try {
        const [counts, people] = await Promise.all([
          room.counts(minutes),
          round++ % 10 === 0 || now < ARRIVING ? room.people() : current.people,
        ]);
        if (gone) return;
        const latest = store.get(id)?.cls;
        if (!latest) return;
        const next = { ...latest.counts };
        minutes.forEach((m, i) => {
          next[m] = Math.max(0, counts[i] - (latest.posted?.[m]?.length ? 1 : 0));
          asked.set(m, now);
        });
        changeClass(id, { counts: next, people });
        setConnected(true);
      } catch {
        if (!gone) setConnected(false);
      }
      if (!gone) share();
    };

    look();
    // Spread people out, so a whole class does not ask at the same instant.
    const timer = setInterval(look, room.every * (0.9 + Math.random() * 0.2));
    document.addEventListener('visibilitychange', look);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [room, live, id, share]);

  // While the class code is on the projector, everyone is watching the number go up.
  useEffect(() => {
    if (!room || !live || !onBoard) return;
    const count = () =>
      room.people().then(
        (people) => changeClass(id, { people }),
        () => undefined,
      );
    count();
    const timer = setInterval(count, BOARD_EVERY);
    return () => clearInterval(timer);
  }, [room, live, id, onBoard]);

  return { room, live, connected, minute, caption, share };
}

// ---- What the others wrote ----

/** Others may still be writing it down when you ask, so look a few more times. */
const LOOK_AGAIN = [5_000, 15_000, 35_000];
const STILL_FRESH = MINUTE;
/** While you step through the minutes, only fetch the one you stop at. */
const STOPPED = 250;

export interface SaidState {
  /** Null until the first answer. */
  lines: Said[] | null;
  failed: boolean;
  /** More lines may still come. */
  waiting: boolean;
}

const NOTHING: SaidState = { lines: null, failed: false, waiting: true };

export function useSaid(note: Note, room: Room | null, shown: Shown | null, live: boolean): SaidState {
  const [got, setGot] = useState<{ shown: Shown | null; state: SaidState }>({ shown: null, state: NOTHING });
  const seen = useRef(new Map<string, { time: number; lines: Said[] }>());
  const startedAt = note.cls?.startedAt ?? 0;

  useEffect(() => {
    seen.current.clear();
  }, [room]);

  useEffect(() => {
    if (!room || !shown) return;
    let gone = false;
    const set = (change: Partial<SaidState>) =>
      setGot((before) => ({
        shown,
        state: { ...(before.shown === shown ? before.state : NOTHING), ...change },
      }));

    const age = room.now() - (startedAt + shown.minutes[0] * MINUTE);
    const again = live && age < 2 * MINUTE ? LOOK_AGAIN : [];
    const key = shown.minutes.join();
    const known = seen.current.get(key);
    if (!again.length && known && Date.now() - known.time < STILL_FRESH) {
      set({ lines: known.lines, waiting: false });
      return;
    }

    const look = async (last: boolean) => {
      try {
        const lines = await room.said(shown.minutes);
        if (gone) return;
        seen.current.set(key, { time: Date.now(), lines });
        set({ lines, failed: false });
      } catch {
        if (!gone) set({ failed: true });
      }
      if (last && !gone) set({ waiting: false });
    };
    const timers = [
      setTimeout(look, shown.marked ? 0 : STOPPED, !again.length),
      ...again.map((ms, i) => setTimeout(look, ms, i === again.length - 1)),
    ];
    return () => {
      gone = true;
      timers.forEach(clearTimeout);
    };
  }, [room, shown, live, startedAt]);

  return got.shown === shown ? got.state : NOTHING;
}
