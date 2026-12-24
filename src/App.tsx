import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  BoardDialog,
  CodeDialog,
  JoinDialog,
  NotesDialog,
  StartDialog,
} from './components/Dialogs.tsx';
import Logo from './components/Logo/logo.tsx';
import { Page } from './components/Page.tsx';
import type { PageHandle } from './components/Page.tsx';
import { SaidPanel } from './components/Said.tsx';
import { ClassSide, Welcome } from './components/Side.tsx';
import type { FoundClass } from './lib/cloud.ts';
import { readCode, spoken } from './lib/codes.ts';
import { copy } from './lib/copy.ts';
import { track } from './lib/lines.ts';
import type { Lost } from './lib/lines.ts';
import {
  MINUTE,
  PRACTICE,
  blank,
  isEmpty,
  isPractice,
  minuteOf,
  minuteStart,
  plainText,
  titleOf,
} from './lib/note.ts';
import type { ClassInfo, Note } from './lib/note.ts';
import { practiceClass } from './lib/practice.ts';
import type { Shown } from './lib/room.ts';
import { store } from './lib/store.ts';
import { sync } from './lib/sync.ts';
import { changeClass, isLive, isRunning, useRoom, useSaid } from './useRoom.ts';

const CONTINUE_WITHIN = 30 * MINUTE;
const TOAST_LASTS = 8_000;
/** Your seat stays lit for a moment after the last letter. */
const LIT_AFTER = 4_000;

type View =
  | null
  | { name: 'notes' | 'code' | 'start' | 'board' }
  | { name: 'join'; found: FoundClass };

interface Toast {
  text: string;
  undo?: () => void;
}

const cloud = () => import('./lib/cloud.ts');

/** Runs something that needs the internet. Resolves with a message when it did not work. */
async function attempt(action: () => Promise<unknown>): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (error) {
    return cloud().then(
      ({ explain }) => explain(error),
      () => 'You’re offline. Your notes are safe on this device.',
    );
  }
}

/** After an accidental reload you are back where you were. Otherwise the page is empty. */
function firstNote(): Note {
  const last = store.all().find((note) => !note.deletedAt);
  const goOn = last && (isLive(last.cls) || last.edited > Date.now() - CONTINUE_WITHIN);
  return goOn ? last : blank();
}

function download(note: Note) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([plainText(note)], { type: 'text/plain' }));
  link.download = `${titleOf(note).replace(/[^\p{L}\p{N} -]+/gu, '').trim().slice(0, 60) || 'note'}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function App() {
  const notes = useSyncExternalStore(store.subscribe, store.all);

  // `draft` is a new note that nothing has been written in yet.
  const [draft, setDraft] = useState(firstNote);
  const [openId, setOpenId] = useState(draft.id);
  const note = notes.find((n) => n.id === openId && !n.deletedAt) ?? draft;
  const { cls } = note;
  const saving = useSyncExternalStore(sync.subscribe, () => sync.words(note.id));

  const [view, setView] = useState<View>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [typing, setTyping] = useState(false);
  const [lost, setLost] = useState<Lost>(() => new Map());
  const page = useRef<PageHandle>(null);
  const state = useRoom(note, view?.name === 'board');
  const { room, live, share } = state;
  const said = useSaid(note, room, shown, live);

  const close = useCallback(() => {
    setView(null);
    requestAnimationFrame(() => page.current?.focus());
  }, []);

  const open = useCallback(
    (next: Note) => {
      const leaving = store.get(openId);
      if (leaving && leaving.id !== next.id) {
        const nothing = isEmpty(leaving) && !leaving.cls && !leaving.code;
        if (nothing || isPractice(leaving)) store.remove(leaving.id);
      }
      setDraft(next);
      setOpenId(next.id);
      setShown(null);
      setTyping(false);
      setLost(new Map());
      close();
      window.scrollTo(0, 0);
    },
    [openId, close],
  );

  useEffect(() => {
    document.title = isEmpty(note) && !cls ? 'Nava' : `${titleOf(note)} · Nava`;
  }, [note, cls]);

  useEffect(() => {
    sync.watch(note.id);
    return () => sync.watch(null);
  }, [note.id, note.code]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_LASTS);
    return () => clearTimeout(timer);
  }, [toast]);

  // On iPhones the keyboard covers the bottom of the page, and the button with it.
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const lift = () => {
      const covered = Math.max(0, window.innerHeight - view.height - view.offsetTop);
      document.documentElement.style.setProperty('--below', view.scale > 1 ? '0px' : `${covered}px`);
    };
    view.addEventListener('resize', lift);
    view.addEventListener('scroll', lift);
    return () => {
      view.removeEventListener('resize', lift);
      view.removeEventListener('scroll', lift);
    };
  }, []);

  // ---- Writing ----

  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(() => setTyping(false), LIT_AFTER);
    return () => clearTimeout(timer);
  }, [typing, note.text]);

  function write(text: string) {
    const now = room ? room.now() : Date.now();
    store.edit({ ...note, text, lines: track(note.text, note.lines, text, now, lost) });
    setTyping(true);
  }

  function togglePrivate(line: number) {
    const lines = note.lines.map((meta, i) =>
      i === line ? { ...meta, private: meta.private ? undefined : (true as const) } : meta,
    );
    store.edit({ ...note, lines });
    requestAnimationFrame(share);
  }

  function remove() {
    const gone = store.get(note.id);
    if (!gone) return;
    store.put({ ...gone, deletedAt: Date.now() });
    open(blank());
    setToast({
      text: gone.code ? 'Deleted here. Its code still opens it.' : 'Note deleted',
      undo: () => {
        const back = { ...(store.get(gone.id) ?? gone), deletedAt: undefined };
        store.put(back);
        open(back);
      },
    });
  }

  // ---- Classes ----

  function enter(info: ClassInfo) {
    const known = store.all().find((n) => n.cls?.code === info.code && !n.deletedAt);
    if (known?.cls && info.code !== PRACTICE) {
      const back = { ...known, cls: { ...known.cls, share: info.share, left: undefined } };
      store.put(back);
      open(back);
      return;
    }
    const next = blank(info);
    store.put(next);
    open(next);
  }

  const start = (title: string, shareLines: boolean) =>
    attempt(async () => {
      const { startClass } = await cloud();
      enter({ ...(await startClass(title)), share: shareLines, counts: {} });
      setView({ name: 'board' });
    });

  const tryCode = useCallback(
    async (input: string): Promise<string | null> => {
      const read = readCode(input);
      if (!read) {
        return 'That doesn’t look like a code. A class has two words and a number, a note has four words.';
      }
      let problem: string | null = null;
      const failed = await attempt(async () => {
        if (read.kind === 'class') {
          const found = await (await cloud()).findClass(read.code);
          if (!found) problem = 'There’s no class with that code. Check the words and the number.';
          else if (!isRunning({ ...found, share: false, counts: {} })) problem = 'That class is already over.';
          else setView({ name: 'join', found });
          return;
        }
        const id = await sync.open(read.code);
        const opened = id && store.get(id);
        if (opened) open(opened);
        else problem = 'There’s no note with that code. Check the four words.';
      });
      return failed ?? problem;
    },
    [open],
  );

  // A class link: nava.example/?c=mango-river-417
  const visited = useRef(false);
  useEffect(() => {
    if (visited.current) return;
    visited.current = true;
    const link = new URLSearchParams(location.search).get('c');
    if (!link) return;
    history.replaceState(null, '', location.pathname);
    tryCode(link).then((problem) => problem && setToast({ text: problem }));
  }, [tryCode]);

  const missed = useCallback(() => {
    if (!cls || !room) return;
    const at = room.now();
    const minute = minuteOf(cls, at);
    page.current?.mark(at);
    setShown({ minutes: minute ? [minute, minute - 1] : [minute], at, marked: true });
  }, [cls, room]);

  useEffect(() => {
    if (!live) return;
    const press = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || view) return;
      event.preventDefault();
      missed();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [live, missed, view]);

  function show(minute: number) {
    if (!cls) return;
    const mark = note.lines.find((meta) => meta.kind === 'missed' && minuteOf(cls, meta.at) === minute);
    setShown({
      minutes: mark && minute ? [minute, minute - 1] : [minute],
      at: mark?.at ?? minuteStart(cls, minute),
      marked: !!mark,
    });
  }

  function step(by: -1 | 1) {
    if (!cls) return;
    // Going past the last minute brings you back to now, or to the end of the class.
    const last = live
      ? minuteOf(cls, room?.now() ?? Date.now())
      : Math.max(-1, ...Object.keys(cls.counts).map(Number)) + 1;
    const next = (shown?.minutes[0] ?? last) + by;
    if (next >= last) setShown(null);
    else if (next >= 0) show(next);
  }

  function hide(who: string) {
    const before = cls?.hidden ?? [];
    changeClass(note.id, { hidden: [...before, who] });
    setToast({
      text: 'You won’t see this person’s lines',
      undo: () => changeClass(note.id, { hidden: before }),
    });
  }

  // ---- What is on screen ----

  const practice = isPractice(note);
  const realNotes = notes.filter((n) => !isPractice(n));
  let status = saving;
  if (!note.code) {
    if (practice) status = 'Practice notes aren’t kept';
    else if (store.isBlocked()) status = 'This browser won’t keep your notes. Get a code to save this one.';
    else if (note.codeOff) status = 'The code was turned off. This note is only on this device now.';
    else if (!isEmpty(note)) status = 'Saved on this device';
  }

  // At the top of the screen, or next to the note when the screen is narrow.
  const code = !practice && (
    <button
      type="button"
      className="code"
      aria-label={note.code ? `This note’s code: ${spoken(note.code)}` : undefined}
      onClick={() => setView({ name: 'code' })}
    >
      {note.code ? spoken(note.code) : 'Get a code'}
    </button>
  );

  return (
    <div className="app" data-class={!!cls} data-live={live}>
      <header className="top">
        <button type="button" className="home" onClick={() => open(blank())} aria-label="Nava, new note">
          <Logo variant="mark" />
        </button>
        <nav aria-label="Notes">
          <button type="button" onClick={() => setView({ name: 'notes' })}>
            All notes
          </button>
          <button type="button" onClick={() => open(blank())}>
            New note
          </button>
          <button type="button" className="more" popoverTarget="more" aria-label="More">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
          <div
            id="more"
            popover="auto"
            className="menu"
            onBeforeToggle={(event) => {
              const button = document.querySelector('.more')!.getBoundingClientRect();
              event.currentTarget.style.top = `${button.bottom + 6}px`;
              event.currentTarget.style.left = `${Math.min(button.left, window.innerWidth - 216)}px`;
            }}
            onClick={(event) => event.currentTarget.hidePopover()}
          >
            <button
              type="button"
              disabled={isEmpty(note)}
              onClick={() =>
                copy(plainText(note)).then(
                  () => setToast({ text: 'Copied' }),
                  () => setToast({ text: 'Couldn’t copy. Select the text and copy it instead.' }),
                )
              }
            >
              Copy the text
            </button>
            <button type="button" disabled={isEmpty(note)} onClick={() => download(note)}>
              Download
            </button>
            <button type="button" disabled={!store.get(note.id)} onClick={remove}>
              Delete this note
            </button>
          </div>
        </nav>
        {code}
      </header>

      <main className="desk">
        <h1 className="sr-only">{titleOf(note)}</h1>
        <Page
          key={note.id}
          ref={page}
          note={note}
          lost={lost}
          sharing={live && !!cls?.share}
          shown={shown}
          said={said.lines}
          onTitle={(title) => store.edit({ ...note, title })}
          onText={write}
          onPrivate={togglePrivate}
          onMark={show}
          onIdle={share}
        >
          <div className="facts">
            <p role="status">{status}</p>
            {(note.code || !isEmpty(note)) && code}
            {cls && live && !practice && (
              <label className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={cls.share}
                  onChange={(event) => {
                    changeClass(note.id, { share: event.target.checked });
                    requestAnimationFrame(share);
                  }}
                />
                <i aria-hidden="true" />
                Class sees my lines
              </label>
            )}
          </div>
        </Page>
        {cls && shown && (
          <SaidPanel
            key={`${shown.minutes} ${shown.at}`}
            shown={shown}
            said={said}
            cls={cls}
            live={live}
            onKeep={(line) => page.current?.keep(line.text, shown)}
            onHide={(line) => hide(line.who)}
            onClose={() => {
              setShown(null);
              page.current?.focus();
            }}
          />
        )}
      </main>

      {cls ? (
        <ClassSide
          note={note}
          cls={cls}
          state={state}
          shown={shown}
          writers={new Set(said.lines?.map((line) => line.who)).size}
          typing={typing}
          onStep={step}
          onShow={show}
          onBoard={() => setView({ name: 'board' })}
          onLeave={() => {
            changeClass(note.id, { left: true });
            setShown(null);
          }}
          onStart={() => setView({ name: 'start' })}
          onJoin={() => setView({ name: 'join', found: cls })}
          onMissed={missed}
        />
      ) : (
        <Welcome
          first={!realNotes.some((n) => n.id !== note.id)}
          typing={typing}
          onStart={() => setView({ name: 'start' })}
          onPractice={() => enter(practiceClass())}
          onCode={tryCode}
        />
      )}

      {view?.name === 'notes' && (
        <NotesDialog
          notes={realNotes}
          openId={openId}
          onOpen={(id) => open(store.get(id)!)}
          onRestore={(gone) => store.put({ ...gone, deletedAt: undefined })}
          onCode={tryCode}
          onClear={async () => {
            const problem = await attempt(sync.clear);
            if (!problem) {
              open(blank());
              setToast({ text: 'This device is clear' });
            }
            return problem;
          }}
          onClose={close}
        />
      )}
      {view?.name === 'start' && <StartDialog onStart={start} onClose={close} />}
      {view?.name === 'join' && (
        <JoinDialog
          title={view.found.title}
          onJoin={(shareLines) => enter({ ...view.found, share: shareLines, counts: {} })}
          onClose={close}
        />
      )}
      {view?.name === 'board' && cls && (
        <BoardDialog
          title={cls.title}
          code={cls.code}
          people={cls.people ?? 1}
          live={isRunning(cls)}
          onClose={close}
        />
      )}
      {view?.name === 'code' && (
        <CodeDialog
          code={note.code}
          onCreate={() =>
            attempt(async () => {
              if (!store.get(note.id)) store.put(note);
              await sync.create(note.id);
            })
          }
          onTurnOff={() => attempt(() => sync.turnOff(note.id))}
          onClose={close}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              Undo
            </button>
          )}
          <button type="button" onClick={() => setToast(null)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
