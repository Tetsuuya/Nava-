import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { CodeForm } from '../components/CodeForm.tsx';
import { ClearDevice, CodeDialog, OpenMine } from '../components/Dialogs.tsx';
import { Editor } from '../components/Editor.tsx';
import { NoteList } from '../components/NoteList.tsx';
import { Toast, Top } from '../components/Shell.tsx';
import { useToast, useView } from '../hooks.ts';
import { attempt } from '../lib/attempt.ts';
import { readCode, spoken } from '../lib/codes.ts';
import { KEEP_DELETED, blank, isEmpty, titleOf } from '../lib/note.ts';
import type { Note } from '../lib/note.ts';
import { store } from '../lib/store.ts';
import { sync } from '../lib/sync.ts';

/** The page opens with an empty note, unless the address says which one it was (a reload). */
function firstNote(): Note {
  const id = location.hash.match(/^#n=(\w+)$/)?.[1];
  const known = id && store.get(id);
  return known && !known.deletedAt ? known : blank();
}

function statusOf(note: Note, saving: string) {
  if (isEmpty(note)) return '';
  if (saving) return saving;
  if (store.isBlocked()) return 'This browser won’t keep your notes. Get your code to save them.';
  return 'Saved on this device';
}

export function MyNotes() {
  const all = useSyncExternalStore(store.subscribe, store.all, store.all);
  const notes = all.filter((note) => !note.deletedAt);
  const deleted = all.filter((note) => note.deletedAt && !isEmpty(note));

  // `draft` is a new note that nothing has been written in yet.
  const [draft, setDraft] = useState<Note>(firstNote);
  const [openId, setOpenId] = useState(draft.id);
  const note = notes.find((one) => one.id === openId) ?? draft;
  const isKept = note.id !== draft.id || notes.includes(note);
  const words = () => sync.words(note.id);
  const saving = useSyncExternalStore(sync.subscribe, words, words);
  const code = useSyncExternalStore(sync.subscribe, sync.code, sync.code);
  const trouble = useSyncExternalStore(sync.subscribe, sync.trouble, sync.trouble);

  const [view, show] = useView('note');
  const [codeOpen, setCodeOpen] = useState(false);
  /** A code that somebody wants to open here, while there are other notes on this device. */
  const [wanted, setWanted] = useState<string | null>(null);
  const [toast, setToast] = useToast();

  const open = useCallback(
    (next: Note) => {
      const leaving = store.get(openId);
      if (leaving && leaving.id !== next.id && isEmpty(leaving)) {
        // Other devices have it too if it ever got there, so there it has to be deleted.
        if (sync.code()) store.edit({ ...leaving, deletedAt: Date.now() });
        else store.remove(leaving.id);
      }
      setDraft(next);
      setOpenId(next.id);
      show('note');
    },
    [openId, show],
  );

  useEffect(() => {
    document.title = isEmpty(note) ? 'My notes · Nava' : `${titleOf(note)} · Nava`;
  }, [note]);

  // Reloading the page brings back the same note.
  useEffect(() => {
    if (location.hash.startsWith('#c=')) return;
    history.replaceState(history.state, '', isKept ? `#n=${note.id}` : location.pathname);
  }, [note.id, isKept, view]);

  const enter = useCallback(
    async (next: string) => {
      setToast({ text: 'Opening your notes…' });
      let found = false;
      const problem = await attempt(async () => {
        if (sync.code() && sync.code() !== next) await sync.leave();
        found = await sync.open(next);
      });
      if (found && !problem) {
        const newest = store.all().find((one) => !one.deletedAt);
        if (newest) open(newest);
        show('list');
        setToast({ text: 'All your notes are here' });
      } else setToast({ text: problem ?? 'Nobody has that code. Check the 8 numbers.' });
    },
    [open, show, setToast],
  );

  // A link or a scanned square: /note/#c=48271936
  useEffect(() => {
    const visit = () => {
      const next = location.hash.startsWith('#c=') && readCode(location.hash);
      if (!next) return;
      history.replaceState(history.state, '', location.pathname);
      const isBusy = store.all().some((one) => !one.deletedAt && !isEmpty(one));
      if (isBusy && sync.code() !== next) setWanted(next);
      else void enter(next);
    };
    visit();
    window.addEventListener('hashchange', visit);
    return () => window.removeEventListener('hashchange', visit);
  }, [enter]);

  function remove() {
    const gone = store.get(note.id);
    if (!gone) return;
    store.edit({ ...gone, deletedAt: Date.now() });
    open(blank());
    setToast({
      text: 'Note deleted',
      undo: () => {
        const back = { ...(store.get(gone.id) ?? gone), deletedAt: undefined };
        store.edit(back);
        open(back);
      },
    });
  }

  return (
    <div className="app" data-view={view}>
      <Top place="note" />
      <main className="both">
        <section className="side" aria-label="All my notes">
          <div className="side-head">
            <h1>My notes</h1>
            <button type="button" className="btn" onClick={() => open(blank())}>
              New note
            </button>
          </div>
          <button type="button" className="invite" onClick={() => setCodeOpen(true)}>
            <span>{code ? 'Your code' : 'Your notes everywhere'}</span>
            <b>{code ? spoken(code) : 'Get your code'}</b>
            {code && <span className="chip">Show it</span>}
          </button>
          {!code && trouble && <p>{trouble}</p>}
          <NoteList
            notes={notes}
            openId={openId}
            empty="Only you see what you write here."
            onOpen={open}
          />
          {deleted.length > 0 && (
            <details className="deleted">
              <summary>Recently deleted ({deleted.length})</summary>
              <p>Kept for {KEEP_DELETED / 86_400_000} days.</p>
              <ul>
                {deleted.map((gone) => (
                  <li key={gone.id}>
                    <b>{titleOf(gone)}</b>
                    <button
                      type="button"
                      className="chip"
                      aria-label={`Bring back ${titleOf(gone)}`}
                      onClick={() => store.edit({ ...gone, deletedAt: undefined })}
                    >
                      Bring back
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <footer>
            {!code && <CodeForm label="Already have a code?" />}
            {all.length > 0 && (
              <ClearDevice
                code={code}
                notes={all}
                onClear={async () => {
                  const problem = await attempt(sync.clear);
                  if (!problem) {
                    open(blank());
                    setToast({ text: 'This device is clear' });
                  }
                  return problem;
                }}
              />
            )}
          </footer>
        </section>

        <div className="desk">
          <h1 className="phone-title">{titleOf(note)}</h1>
          <button type="button" className="back" onClick={() => show('list')}>
            <span aria-hidden="true">‹</span> All my notes
          </button>
          <Editor
            key={note.id}
            note={note}
            placeholder="Just start writing."
            status={statusOf(note, saving)}
            isKept={isKept}
            deleteLabel="Delete this note"
            onEdit={(change) => store.edit({ ...note, ...change })}
            onDelete={remove}
            onToast={setToast}
          />
        </div>
      </main>

      {codeOpen && (
        <CodeDialog
          code={code}
          onCreate={() => attempt(sync.create)}
          onTurnOff={() => attempt(sync.turnOff)}
          onClose={() => setCodeOpen(false)}
        />
      )}
      {wanted && (
        <OpenMine
          code={wanted}
          now={code}
          count={notes.filter((one) => !isEmpty(one)).length}
          onOpen={() => {
            setWanted(null);
            void enter(wanted);
          }}
          onClose={() => setWanted(null)}
        />
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
