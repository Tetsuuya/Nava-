import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { encode } from 'uqr';
import { classLink, spoken } from '../lib/codes.ts';
import { copy } from '../lib/copy.ts';
import { KEEP_DELETED, previewOf, titleOf } from '../lib/note.ts';
import type { Note } from '../lib/note.ts';
import { CodeForm } from './CodeForm.tsx';

/** Resolves with a message when it did not work. */
type Attempt = () => Promise<string | null>;

interface DialogProps {
  title: string;
  look?: 'card' | 'side' | 'board';
  onClose(): void;
  children: ReactNode;
}

function Dialog({ title, look = 'card', onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${look}`}
      aria-labelledby="dialog-title"
      onClose={onClose}
      onClick={(event) => event.target === ref.current && ref.current.close()}
    >
      <div className="dialog-in">
        <header>
          <h2 id="dialog-title">{title}</h2>
          <button type="button" className="link" onClick={() => ref.current?.close()}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  return (
    <button
      type="button"
      className={className}
      onClick={() =>
        copy(text).then(
          () => setState('done'),
          () => setState('failed'),
        )
      }
    >
      <span role="status">
        {state === 'done' ? 'Copied' : state === 'failed' ? 'Couldn’t copy' : label}
      </span>
    </button>
  );
}

/** Phones have their own way to send something to other people. */
const CAN_SEND = matchMedia('(pointer: coarse)').matches && 'share' in navigator;

function SendLink({ title, link }: { title: string; link: string }) {
  if (!CAN_SEND) return <CopyButton className="chip" text={link} label="Copy the link" />;
  return (
    <button
      type="button"
      className="chip"
      onClick={() => navigator.share({ title, url: link }).catch(() => undefined)}
    >
      Send the link
    </button>
  );
}

/** Asks once more before something that cannot be undone. */
function Ask({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // The link that opened this is gone now, and on a small screen this part is out of sight.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} className="ask" role="group" aria-label={label} tabIndex={-1}>
      {children}
    </div>
  );
}

/** Runs one thing at a time, and remembers what went wrong. */
function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = async (action: Attempt) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setProblem(await action());
    setBusy(false);
  };
  return { busy, problem, attempt };
}

// ---- Classes ----

function ShareChoice({ share, onChange }: { share: boolean; onChange(share: boolean): void }) {
  return (
    <label className="choice">
      <input type="checkbox" checked={share} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <b>Let the class see my lines</b>
        Your name is never shown. You can keep any line private, or stop sharing at any time.
      </span>
    </label>
  );
}

interface StartProps {
  onStart(title: string, share: boolean): Promise<string | null>;
  onClose(): void;
}

export function StartDialog({ onStart, onClose }: StartProps) {
  const [title, setTitle] = useState('');
  const [share, setShare] = useState(true);
  const { busy, problem, attempt } = useAttempt();

  function submit(event: FormEvent) {
    event.preventDefault();
    attempt(() => onStart(title.trim() || 'Class', share));
  }

  return (
    <Dialog title="Start a class" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="class-title">What is it called?</label>
          <input
            id="class-title"
            value={title}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Astronomy"
            autoComplete="off"
          />
        </div>
        <ShareChoice share={share} onChange={setShare} />
        <button type="submit" className="btn">
          {busy ? 'Starting…' : 'Start and get the code'}
        </button>
        <p role="alert">{problem}</p>
      </form>
    </Dialog>
  );
}

interface JoinProps {
  title: string;
  onJoin(share: boolean): void;
  onClose(): void;
}

export function JoinDialog({ title, onJoin, onClose }: JoinProps) {
  const [share, setShare] = useState(true);
  return (
    <Dialog title={`Join ${title}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          onJoin(share);
        }}
      >
        <p>You write your own notes. When you miss something, you can see what the others wrote that minute.</p>
        <ShareChoice share={share} onChange={setShare} />
        <button type="submit" className="btn" autoFocus>
          Join the class
        </button>
      </form>
    </Dialog>
  );
}

interface BoardProps {
  title: string;
  code: string;
  people: number;
  live: boolean;
  onClose(): void;
}

/** Made to be put on a projector, or held up on a phone. */
export function BoardDialog({ title, code, people, live, onClose }: BoardProps) {
  const link = classLink(code);
  const { data, size } = encode(link, { border: 2 });
  const path = data
    .flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <Dialog title={title} look="board" onClose={onClose}>
      <div className="board">
        <p className="board-code">
          {spoken(code)
            .split(' ')
            .map((part) => (
              <span key={part}>{part} </span>
            ))}
        </p>
        <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`QR code that opens ${link}`}>
          <path d={path} shapeRendering="crispEdges" />
        </svg>
      </div>
      <div className="board-how">
        <p>
          {live ? (
            <>
              Go to <b>{location.host}</b> and type the code, or scan the square.
            </>
          ) : (
            'This class is over, so nobody can join it any more.'
          )}
        </p>
        <p role="status">{people} joined</p>
        <SendLink title={title} link={link} />
      </div>
    </Dialog>
  );
}

// ---- The code of one note ----

interface CodeProps {
  code: string | undefined;
  onCreate: Attempt;
  onTurnOff: Attempt;
  onClose(): void;
}

export function CodeDialog({ code, onCreate, onTurnOff, onClose }: CodeProps) {
  const [asking, setAsking] = useState(false);
  const { busy, problem, attempt } = useAttempt();

  if (!code) {
    return (
      <Dialog title="Open this note anywhere" onClose={onClose}>
        <div className="stack">
          <p>
            You get four words that open this note, and only this note, on any phone or computer. No
            account and no email.
          </p>
          <button type="button" className="btn" autoFocus onClick={() => attempt(onCreate)}>
            {busy ? 'Making the code…' : 'Get a code'}
          </button>
          <p role="alert">{problem}</p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="This note’s code" onClose={onClose}>
      <div className="stack">
        <p className="tag">{spoken(code)}</p>
        <CopyButton className="btn btn-quiet" text={spoken(code)} label="Copy the code" />
        <p>
          Type it into Nava on any phone or computer, and this note opens there. <b>Write it down.</b>{' '}
          Nobody can look it up for you.
        </p>
        <p>Anyone who has the code can read this note and write in it.</p>
        {asking ? (
          <Ask label="Turn off the code">
            <p>
              The saved copy is deleted, and the code stops working for everyone. The note itself stays
              on this device.
            </p>
            <div className="row">
              <button type="button" className="btn" onClick={() => attempt(onTurnOff)}>
                {busy ? 'Turning it off…' : 'Turn it off'}
              </button>
              <button type="button" className="chip" onClick={() => setAsking(false)}>
                Keep it
              </button>
            </div>
          </Ask>
        ) : (
          <button type="button" className="link" onClick={() => setAsking(true)}>
            Turn off this code
          </button>
        )}
        <p role="alert">{problem}</p>
      </div>
    </Dialog>
  );
}

// ---- All notes ----

const dayFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
/** With only a few notes there is nothing to search. */
const ENOUGH_TO_SEARCH = 5;

function ClearDevice({ notes, onClear }: { notes: Note[]; onClear: Attempt }) {
  const [asking, setAsking] = useState(false);
  const { busy, problem, attempt } = useAttempt();
  const lost = notes.filter((note) => !note.code && !note.deletedAt);
  const names = lost.slice(0, 3).map((note) => `“${titleOf(note)}”`);
  if (lost.length > names.length) names.push(`${lost.length - names.length} more`);

  if (!asking) {
    return (
      <p>
        On a shared computer?{' '}
        <button type="button" className="link" onClick={() => setAsking(true)}>
          Clear this device
        </button>
      </p>
    );
  }
  return (
    <Ask label="Clear this device">
      <p>All notes are removed from this device. The ones with a code open again with their code.</p>
      {lost.length > 0 && (
        <p>
          <b>
            {lost.length === 1 ? 'One note has no code and will be gone for good' : `${lost.length} notes have no code and will be gone for good`}
            :
          </b>{' '}
          {names.join(', ')}.
        </p>
      )}
      <div className="row">
        <button type="button" className="btn" onClick={() => attempt(onClear)}>
          {busy ? 'Clearing…' : lost.length ? 'Clear it anyway' : 'Clear this device'}
        </button>
        <button type="button" className="chip" onClick={() => setAsking(false)}>
          Not now
        </button>
      </div>
      <p role="alert">{problem}</p>
    </Ask>
  );
}

interface NotesProps {
  notes: Note[];
  openId: string;
  onOpen(id: string): void;
  onRestore(note: Note): void;
  onCode(input: string): Promise<string | null>;
  onClear: Attempt;
  onClose(): void;
}

export function NotesDialog({ notes, openId, onOpen, onRestore, onCode, onClear, onClose }: NotesProps) {
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const matches = (note: Note) => `${titleOf(note)}\n${note.text}`.toLowerCase().includes(wanted);
  const kept = notes.filter((note) => !note.deletedAt);
  const found = kept.filter(matches);
  const deleted = notes.filter((note) => note.deletedAt && matches(note));

  return (
    <Dialog title="All notes" look="side" onClose={onClose}>
      {kept.length >= ENOUGH_TO_SEARCH && (
        <div className="field">
          <label htmlFor="search">Search</label>
          <input
            id="search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            autoComplete="off"
          />
        </div>
      )}
      {!found.length && <p>{kept.length ? 'No notes with those words.' : 'Your notes will be listed here.'}</p>}
      <ul className="notes">
        {found.map((note) => (
          <li key={note.id}>
            <button type="button" aria-current={note.id === openId} onClick={() => onOpen(note.id)}>
              <b>{titleOf(note)}</b>
              <time>{dayFormat.format(note.cls?.startedAt ?? note.edited)}</time>
              <span>{previewOf(note)}</span>
              <em>{note.code ? spoken(note.code) : 'Only on this device'}</em>
            </button>
          </li>
        ))}
      </ul>
      {deleted.length > 0 && (
        <details className="deleted">
          <summary>Recently deleted ({deleted.length})</summary>
          <p>Kept for {KEEP_DELETED / 86_400_000} days.</p>
          <ul>
            {deleted.map((note) => (
              <li key={note.id}>
                <b>{titleOf(note)}</b>
                <button type="button" className="chip" onClick={() => onRestore(note)}>
                  Bring back
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <footer>
        <CodeForm label="Open a note or a class with its code" onCode={onCode} />
        {notes.length > 0 && <ClearDevice notes={notes} onClear={onClear} />}
      </footer>
    </Dialog>
  );
}
