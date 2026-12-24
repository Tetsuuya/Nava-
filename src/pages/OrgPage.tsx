import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { CodeForm } from '../components/CodeForm.tsx';
import { Avatar, Peek } from '../components/Face.tsx';
import { Ask, BoardDialog, Dialog } from '../components/Dialogs.tsx';
import { Editor } from '../components/Editor.tsx';
import { NoteList } from '../components/NoteList.tsx';
import { Message, Toast, Top } from '../components/Shell.tsx';
import { useAttempt, useToast, useView } from '../hooks.ts';
import { attempt as tryTo } from '../lib/attempt.ts';
import { linkTo, pageOf, readCode, spoken } from '../lib/codes.ts';
import { blank, isEmpty, titleOf } from '../lib/note.ts';
import type { AnyNote } from '../lib/note.ts';
import { MOST_NOTES, createOrg, knownOrgs, leaveOrg, openOrg } from '../lib/org.ts';
import type { Member, Org } from '../lib/org.ts';

const OrgMap = lazy(() => import('../components/OrgMap.tsx'));

const codeInAddress = () => (location.hash.startsWith('#c=') ? readCode(location.hash) : null);

/** The code stays in the address, so a reload or a bookmark brings you back. */
export function OrgPage() {
  const [code, setCode] = useState(codeInAddress);
  const [isNew, setIsNew] = useState(false);
  useEffect(() => {
    const visit = () => {
      setIsNew(false);
      setCode(codeInAddress());
    };
    window.addEventListener('hashchange', visit);
    return () => window.removeEventListener('hashchange', visit);
  }, []);

  if (code) return <Opening key={code} code={code} isNew={isNew} />;
  return (
    <Door
      onCreated={(made) => {
        history.pushState(null, '', linkTo('org', made));
        setIsNew(true);
        setCode(made);
      }}
    />
  );
}

// ---- Outside ----

function Door({ onCreated }: { onCreated(code: string): void }) {
  const [orgs] = useState(knownOrgs);
  const [name, setName] = useState('');
  const { busy, problem, attempt } = useAttempt();

  useEffect(() => {
    document.title = 'Organization · Nava';
  }, []);

  function create(event: FormEvent) {
    event.preventDefault();
    attempt(async () => {
      let code = '';
      const failed = await tryTo(async () => {
        code = await createOrg(name.trim());
      });
      if (!failed) onCreated(code);
      return failed;
    });
  }

  return (
    <div className="app door">
      <Top place="org" />
      <main className="both">
        <section className="side" aria-label="About organizations">
          <h1>One code. Everyone’s notes.</h1>
          <p className="soft">
            Everyone who joins an organization sees all its notes, adds new ones, and writes in them together,
            at the same time.
          </p>
          <Peek />
        </section>
        <div className="desk">
          {orgs.length > 0 && (
            <section>
              <h2>Your organizations</h2>
              <ul className="orgs">
                {orgs.map((org) => (
                  <li key={org.code}>
                    <a href={linkTo('org', org.code)}>
                      <b>{org.name}</b>
                      <span>{spoken(org.code)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2>Join one</h2>
            <CodeForm label="Type the code you were given" action="Join" />
          </section>
          <section>
            <h2>Start one</h2>
            <form className="line-form" onSubmit={create}>
              <label htmlFor="org-name">What is it called?</label>
              <div>
                <input
                  id="org-name"
                  value={name}
                  maxLength={80}
                  required
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Student council"
                  autoComplete="off"
                />
                <button type="submit">{busy ? 'Starting…' : 'Start'}</button>
              </div>
              <p role="alert">{problem}</p>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}

// ---- On the way in ----

function Opening({ code, isNew }: { code: string; isNew: boolean }) {
  const [org, setOrg] = useState<Org | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let gone = false;
    let opened: Org | null = null;
    tryTo(async () => {
      opened = await openOrg(code);
      if (gone) opened?.close();
      else if (opened) setOrg(opened);
      else setProblem('There’s no organization with that code. Check the 8 numbers.');
    }).then((failed) => {
      if (failed && !gone) setProblem(failed);
    });
    return () => {
      gone = true;
      opened?.close();
    };
  }, [code, tries]);

  if (org) return <Entrance org={org} isNew={isNew} />;
  return (
    <div className="app door">
      <Top place="org" />
      <main className="both">
        <div className="desk">
          <Message>
            <h1>{problem ? spoken(code) : 'Opening…'}</h1>
            {problem && <p>{problem}</p>}
          </Message>
          {problem && (
            <div className="row">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setProblem(null);
                  setTries(tries + 1);
                }}
              >
                Try again
              </button>
              <a className="chip" href={pageOf('org')}>
                Type another code
              </a>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

/** Everyone in an organization has a name, so that you can see who wrote what. */
function Entrance({ org, isNew }: { org: Org; isNew: boolean }) {
  const { me, members } = useSyncExternalStore(org.subscribe, org.state, org.state);
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const { busy, problem, attempt } = useAttempt();

  useEffect(() => {
    document.title = `${org.name} · Nava`;
  }, [org]);

  if (me) return <Room org={org} me={me} isNew={isNew} />;

  function submit(event: FormEvent) {
    event.preventDefault();
    attempt(async () => {
      let isYou = true;
      const failed = await tryTo(async () => {
        isYou = await org.join(name, pin);
      });
      if (failed || isYou) return failed;
      return `“${name.trim()}” is already here, with another PIN. If that’s you, check your PIN. If not, use a longer name, like your full name.`;
    });
  }

  return (
    <div className="app door">
      <Top place="org" />
      <main className="both">
        <section className="side" aria-label="Organization">
          <h1>{org.name}</h1>
          <p className="soft">Everyone here sees who wrote what. That’s why you need a name.</p>
          <Peek />
        </section>
        <div className="desk">
          <form className="who" onSubmit={submit}>
            <h2>Who are you?</h2>
            <div className="field">
              <label htmlFor="who-name">Your name</label>
              <input
                id="who-name"
                value={name}
                maxLength={40}
                required
                pattern=".*\S.*"
                title="Your name"
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="who-pin">A PIN of 4 numbers</label>
              <input
                id="who-pin"
                className="pin-box"
                value={pin}
                maxLength={4}
                required
                pattern="[0-9]{4}"
                title="4 numbers"
                inputMode="numeric"
                autoComplete="off"
                aria-describedby="who-help"
                onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
              />
              <p id="who-help" className="soft">
                <b>First time?</b> Pick any 4 numbers and remember them, but not your bank PIN.{' '}
                <b>Been here before?</b> The same name and PIN make you yourself again.
              </p>
            </div>
            <button type="submit" className="btn">
              {busy ? 'Going in…' : 'Go in'}
            </button>
            <p role="alert">{problem}</p>
          </form>
          {members.length > 0 && (
            <section>
              <h2>Already in here</h2>
              <p className="soft">Is one of these you? Press it, then type your PIN.</p>
              <ul className="names">
                {members.map((member) => (
                  <li key={member.id}>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => {
                        setName(member.name);
                        document.getElementById('who-pin')?.focus();
                      }}
                    >
                      <Avatar id={member.id} />
                      {member.name}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

// ---- Inside ----

function Leave({ org, me }: { org: Org; me: Member }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="link" onClick={() => setAsking(true)}>
        Leave this organization
      </button>
    );
  }
  return (
    <Ask label="Leave this organization">
      <p>
        The notes stay there for the others. To come back as yourself you need the code{' '}
        <b>{spoken(org.code)}</b>, your name <b>{me.name}</b>, and your PIN.
      </p>
      <div className="row">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            // Leaving also takes you off the map. Without a connection that cannot wait.
            if (org.sharing.state().until) {
              await Promise.race([org.sharing.stop(), new Promise((go) => setTimeout(go, 2000))]);
            }
            leaveOrg(org.code);
            location.href = pageOf('org');
          }}
        >
          Leave
        </button>
        <button type="button" className="chip" onClick={() => setAsking(false)}>
          Stay
        </button>
      </div>
    </Ask>
  );
}

const PinIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path d="M12 22s7-7.2 7-12.5a7 7 0 0 0-14 0C5 14.8 12 22 12 22z" fill="currentColor" />
    <circle cx="12" cy="9.5" r="2.75" fill="#fff" />
  </svg>
);

function writersOf(note: AnyNote, members: Member[]) {
  const ids = new Set(note.by);
  return members
    .filter(({ id }) => ids.has(id))
    .map(({ name }) => name)
    .join(', ');
}

function Room({ org, me, isNew }: { org: Org; me: Member; isNew: boolean }) {
  const { notes, members, ready, problem } = useSyncExternalStore(org.subscribe, org.state, org.state);
  const [draft, setDraft] = useState<AnyNote>(blank);
  /** Until you choose one, the note that was changed last is open. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [first, setFirst] = useState<string | null>(null);
  if (ready && !first) setFirst(notes[0]?.id ?? draft.id);
  const openId = chosen ?? first;
  const note = notes.find((one) => one.id === openId) ?? draft;
  const isKept = notes.includes(note);
  const isFull = notes.length >= MOST_NOTES;

  const sharing = useSyncExternalStore(org.sharing.subscribe, org.sharing.state, org.sharing.state);
  const [mapOpen, setMapOpen] = useState(false);
  const [view, show] = useView('list');
  const [boardOpen, setBoardOpen] = useState(isNew);
  const [toast, setToast] = useToast();

  useEffect(() => {
    document.title = `${isKept ? titleOf(note) : org.name} · Nava`;
  }, [note, isKept, org]);

  function open(next: AnyNote) {
    setChosen(next.id);
    show('note');
  }
  function add() {
    const next = blank();
    setDraft(next);
    open(next);
  }
  function bringBack(gone: AnyNote) {
    org.edit(gone);
    open(gone);
  }

  // Someone else can delete the note you are looking at.
  const last = useRef<AnyNote | null>(null);
  useEffect(() => {
    const gone = last.current;
    last.current = isKept ? note : null;
    if (!gone || gone.id !== openId || isKept) return;
    const next = blank();
    setDraft(next);
    setChosen(next.id);
    if (isEmpty(gone)) return;
    setToast({
      text: `Someone deleted “${titleOf(gone).slice(0, 40)}”`,
      undo: () => {
        org.edit(gone);
        setChosen(gone.id);
      },
    });
  }, [note, isKept, openId, org, setToast]);

  async function remove() {
    const gone = note;
    last.current = null;
    const failed = await tryTo(() => org.remove(gone.id));
    if (failed) {
      setToast({ text: failed });
      return;
    }
    last.current = null;
    const next = blank();
    setDraft(next);
    setChosen(next.id);
    show('list');
    setToast({ text: 'Deleted for everyone', undo: () => bringBack(gone) });
  }

  let status = '';
  if (problem) status = problem;
  else if (isKept) status = org.isSaved(note.id) ? 'Saved. Everyone here sees it.' : 'Saving…';

  return (
    <div className="app" data-view={view}>
      <Top place="org">
        {sharing.until && (
          <button
            type="button"
            className="live"
            aria-label="Others can see where you are. Open the map."
            title="Others can see where you are"
            onClick={() => setMapOpen(true)}
          >
            <PinIcon />
          </button>
        )}
      </Top>
      <main className="both">
        <section className="side" aria-label={`Notes in ${org.name}`}>
          <div className="side-head">
            <h1>{org.name}</h1>
            <button type="button" className="btn" disabled={!ready || isFull} onClick={add}>
              New note
            </button>
          </div>
          <button type="button" className="invite" onClick={() => setBoardOpen(true)}>
            <span>Others join with</span>
            <b>{spoken(org.code)}</b>
            <span className="chip">Show it big</span>
          </button>
          {isFull && <p>This organization is full. Delete a note to add a new one.</p>}
          <NoteList
            notes={notes}
            openId={openId ?? ''}
            empty={ready ? 'No notes yet. The first one can be yours.' : problem || 'Fetching the notes…'}
            detail={(one) => writersOf(one, members)}
            onOpen={open}
          />
          <footer>
            <details className="deleted">
              <summary>Who is in here ({members.length})</summary>
              <ul className="names">
                {members.map((member) => (
                  <li key={member.id}>
                    <Avatar id={member.id} />
                    {member.id === me.id ? `${member.name} (you)` : member.name}
                  </li>
                ))}
              </ul>
            </details>
            <p>
              <button type="button" className="link" onClick={() => setMapOpen(true)}>
                Map
              </button>
            </p>
            <Leave org={org} me={me} />
          </footer>
        </section>

        <div className="desk">
          <h1 className="phone-title">{titleOf(note)}</h1>
          <button type="button" className="back" onClick={() => show('list')}>
            <span aria-hidden="true">‹</span> All notes
          </button>
          {ready && !(isFull && !isKept) && (
            <Editor
              key={note.id}
              note={note}
              placeholder="Write something. Everyone here sees it and can write along."
              status={status}
              isKept={isKept}
              members={members}
              me={me.id}
              deleteLabel="Delete for everyone"
              onEdit={(change) => {
                if (!chosen) setChosen(note.id);
                org.edit({ ...note, ...change });
              }}
              onDelete={remove}
              onToast={setToast}
            />
          )}
        </div>
      </main>

      {mapOpen && (
        <Dialog title="Map" onClose={() => setMapOpen(false)}>
          <Suspense fallback={<div className="map" />}>
            <OrgMap org={org} members={members} me={me} />
          </Suspense>
        </Dialog>
      )}
      {boardOpen && <BoardDialog name={org.name} code={org.code} onClose={() => setBoardOpen(false)} />}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
