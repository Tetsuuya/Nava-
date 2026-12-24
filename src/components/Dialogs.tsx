import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { encode } from 'uqr';
import { useAttempt } from '../hooks.ts';
import type { Attempt } from '../lib/attempt.ts';
import { linkTo, spoken } from '../lib/codes.ts';
import { copy } from '../lib/copy.ts';
import { titleOf } from '../lib/note.ts';
import type { Note } from '../lib/note.ts';
import { hasShareMenu, openShareMenu, shareLinks } from '../lib/share.ts';

interface DialogProps {
  title: string;
  look?: 'card' | 'board';
  onClose(): void;
  children: ReactNode;
}

export function Dialog({ title, look = 'card', onClose, children }: DialogProps) {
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
  const news = { idle: '', done: 'Copied', failed: 'Couldn’t copy' }[state];
  return (
    <>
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
        {news || label}
      </button>
      <span className="sr-only" role="status">
        {news}
      </span>
    </>
  );
}

/** A QR code. */
function Square({ link, label }: { link: string; label: string }) {
  const { data, size } = encode(link, { border: 2 });
  const path = data
    .flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <svg className="square" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
      <path d={path} shapeRendering="crispEdges" />
    </svg>
  );
}

interface SendProps {
  code: string;
  link: string;
  title: string;
  /** What the link is, for the people who get it. */
  text: string;
}

/** Every way to give a code to somebody else. */
function Send({ code, link, title, text }: SendProps) {
  return (
    <div className="send">
      <div className="pair">
        <CopyButton className="chip" text={spoken(code)} label="Copy the code" />
        {hasShareMenu() ? (
          <button type="button" className="chip" onClick={() => openShareMenu({ title, text, url: link })}>
            Share
          </button>
        ) : (
          <CopyButton className="chip" text={link} label="Copy the link" />
        )}
      </div>
      <p>
        Or send it with{' '}
        {shareLinks(title, text, link).map(([app, href], i, all) => (
          <Fragment key={app}>
            {i > 0 && (i === all.length - 1 ? ' or ' : ', ')}
            <a className="link" href={href} target="_blank" rel="noreferrer">
              {app}
            </a>
          </Fragment>
        ))}
      </p>
    </div>
  );
}

/** Asks once more before something that cannot be undone. */
export function Ask({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // The link that opened this is gone now, and on a small screen this part is out of sight.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} className="ask" role="group" aria-label={label} tabIndex={-1}>
      {children}
    </div>
  );
}

// ---- Your own code ----

interface CodeProps {
  code: string | null;
  onCreate: Attempt;
  onTurnOff: Attempt;
  onClose(): void;
}

export function CodeDialog({ code, onCreate, onTurnOff, onClose }: CodeProps) {
  const [asking, setAsking] = useState(false);
  const { busy, problem, attempt } = useAttempt();

  if (!code) {
    return (
      <Dialog title="Your notes everywhere" onClose={onClose}>
        <div className="stack">
          <p>
            You get one number for all your notes. Type it on any phone or computer, and they are all
            there. No email and no password.
          </p>
          <button type="button" className="btn" autoFocus onClick={() => attempt(onCreate)}>
            {busy ? 'Making the code…' : 'Get my code'}
          </button>
          <p role="alert">{problem}</p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Your code" onClose={onClose}>
      <div className="stack">
        <p className="tag">{spoken(code)}</p>
        <div className="scan">
          <Square link={linkTo('note', code)} label="QR code that opens your notes" />
          <p>
            Scan this with your other phone, or type the number there. <b>Keep the number.</b> Nobody can
            look it up for you.
          </p>
        </div>
        <CopyButton className="chip" text={spoken(code)} label="Copy the code" />
        <p>
          <b>Only for you.</b> Anyone who has this number can read, change and delete all your notes. To write
          with others, start an organization. Don’t keep passwords or secrets in here.
        </p>
        {asking ? (
          <Ask label="Turn off the code">
            <p>
              Everything online is deleted, and the code stops working. Your notes stay on the devices they
              are on now.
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

interface OpenMineProps {
  code: string;
  /** The code this device has now. */
  now: string | null;
  /** How many notes are on it. */
  count: number;
  onOpen(): void;
  onClose(): void;
}

/** Somebody types a code on a device that has notes already. Whose are they? */
export function OpenMine({ code, now, count, onOpen, onClose }: OpenMineProps) {
  const notes = count === 1 ? 'is 1 note' : `are ${count} notes`;
  return (
    <Dialog title={`Open ${spoken(code)}`} onClose={onClose}>
      <div className="stack">
        <p>
          {now
            ? `This device has the notes of ${spoken(now)}. They go away here, and stay safe behind that code.`
            : `There ${notes} on this device already. If you go on, they are put together with the notes behind this code. Only do that when they are yours.`}
        </p>
        <button type="button" className="btn" autoFocus onClick={onOpen}>
          {now ? 'Switch' : 'They’re mine, go on'}
        </button>
        <button type="button" className="link" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

// ---- The code of an organization ----

/** Made to be put on a projector, or held up on a phone. */
export function BoardDialog({ name, code, onClose }: { name: string; code: string; onClose(): void }) {
  const link = linkTo('org', code);
  return (
    <Dialog title={name} look="board" onClose={onClose}>
      <div className="board">
        <div>
          <p className="board-how">
            Go to <b>{location.host}</b> and type
          </p>
          <p className="board-code">{spoken(code)}</p>
          <Send
            code={code}
            link={link}
            title={`${name} in Nava`}
            text={`Join “${name}” in Nava. The code is ${spoken(code)}.`}
          />
          <p className="board-note">
            Everyone with this code can read, change and delete all notes in here. <b>Keep the number.</b>{' '}
            Nobody can look it up for you.
          </p>
        </div>
        <figure>
          <Square link={link} label="QR code that opens this organization" />
          <figcaption>or scan this</figcaption>
        </figure>
      </div>
    </Dialog>
  );
}

// ---- A shared computer ----

export function ClearDevice({ code, notes, onClear }: { code: string | null; notes: Note[]; onClear: Attempt }) {
  const [asking, setAsking] = useState(false);
  const { busy, problem, attempt } = useAttempt();
  const lost = code ? [] : notes.filter((note) => !note.deletedAt);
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
      <p>
        All notes and organizations are removed from this device.{' '}
        {code ? `Your code ${spoken(code)} brings your notes back, here or anywhere else.` : ''}
      </p>
      {lost.length > 0 && (
        <p>
          <b>
            {lost.length === 1 ? 'You have no code, so one note' : `You have no code, so ${lost.length} notes`} will be gone for
            good:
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
