import { spoken } from '../lib/codes.ts';
import { PRACTICE, clock, minuteOf, minuteStart } from '../lib/note.ts';
import type { ClassInfo, Note } from '../lib/note.ts';
import { moments } from '../lib/review.ts';
import type { Moment } from '../lib/review.ts';
import type { Shown } from '../lib/room.ts';
import { isRunning } from '../useRoom.ts';
import type { RoomState } from '../useRoom.ts';
import { CodeForm } from './CodeForm.tsx';
import { Hall } from './Hall.tsx';

// The dark half of the screen: the class you are in, or a way into one.

interface WelcomeProps {
  /** Nothing was written on this device before. */
  first: boolean;
  typing: boolean;
  onStart(): void;
  onPractice(): void;
  onCode(input: string): Promise<string | null>;
}

export function Welcome({ first, typing, onStart, onPractice, onCode }: WelcomeProps) {
  return (
    <aside className="side" aria-label="Classes">
      <Hall
        people={24}
        others={20}
        you={typing}
        minute={12}
        label="Example: a class of 24 seen from above. The seats of the 20 people who are writing are lit."
      />
      <div className="pitch">
        <h2>{first ? 'Missed it? See what everyone else wrote.' : 'In class?'}</h2>
        <p>
          {first
            ? 'Everyone takes their own notes, and a lit seat is someone writing. Miss something, and one press shows you what they wrote that minute.'
            : 'Take notes together. When you miss something, see what the others wrote that minute.'}
        </p>
      </div>
      <button type="button" className="btn btn-big" onClick={onStart}>
        Start a class
      </button>
      <CodeForm label="Have a code?" onCode={onCode} />
      <button type="button" className="link" onClick={onPractice}>
        Try it alone, with a made-up class
      </button>
    </aside>
  );
}

const Arrow = ({ back }: { back?: boolean }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d={back ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

const YOURS: Record<Moment['yours'], string> = {
  missed: 'you missed it',
  nothing: 'you wrote nothing',
  have: 'you have this',
};

interface ClassSideProps {
  note: Note;
  cls: ClassInfo;
  state: RoomState;
  shown: Shown | null;
  /** How many different people the lines on screen come from. */
  writers: number;
  typing: boolean;
  onStep(by: -1 | 1): void;
  onShow(minute: number): void;
  onBoard(): void;
  onLeave(): void;
  onStart(): void;
  onJoin(): void;
  onMissed(): void;
}

export function ClassSide(props: ClassSideProps) {
  const { note, cls, state, shown, writers, typing } = props;
  const { live, minute } = state;
  const practice = cls.code === PRACTICE;
  const people = Math.max(1, cls.people ?? 1);
  const alone = live && !practice && people < 2;

  const minutes = shown?.minutes ?? (live ? [minute, minute - 1] : []);
  const others = Math.min(
    people - 1,
    Math.max(shown ? writers : 0, ...minutes.map((m) => cls.counts[m] ?? 0)),
  );
  const text = note.text.split('\n');
  const you = shown
    ? note.lines.some(
        (meta, i) => !meta.kind && !!text[i]?.trim() && minuteOf(cls, meta.at) === shown.minutes[0],
      )
    : live && typing;
  const count = others + (you ? 1 : 0);
  const worth = moments(note);
  const label = `${count} of ${people} ${shown ? 'wrote' : 'writing'}`;

  return (
    <aside className="side" data-class="true" aria-label="The class">
      <div className="side-top">
        <div>
          {practice ? (
            <b>Practice class</b>
          ) : (
            <button type="button" className="class-code" onClick={props.onBoard}>
              Class code <b>{spoken(cls.code)}</b>
            </button>
          )}
          {practice ? <span>Everyone here is made up</span> : <span className="joined">{people} joined</span>}
        </div>
        {live && (
          <button type="button" className="link" onClick={props.onLeave}>
            Leave
          </button>
        )}
      </div>

      <Hall people={people} others={others} you={you} minute={shown?.minutes[0] ?? minute} label={`The class from above. ${label}.`} />

      {live && state.caption && (
        <p className="caption" aria-live="polite">
          {state.caption}
        </p>
      )}

      <div className="count">
        <div>
          {alone ? (
            <>
              <p className="count-big">You’re the first one here</p>
              <p>Others join with the class code.</p>
            </>
          ) : live || shown ? (
            <>
              <p className="count-big">{label}</p>
              <p>A lit seat is someone writing. The ringed one is you.</p>
            </>
          ) : (
            <>
              <p className="count-big">
                {practice ? 'That was practice' : isRunning(cls) ? 'You’re not in this class' : 'This class is over'}
              </p>
              <p>Pick a time to see what the others wrote then.</p>
            </>
          )}
        </div>
        {alone ? (
          <button type="button" className="chip" onClick={props.onBoard}>
            Show the code
          </button>
        ) : (
          <div className="stepper" role="group" aria-label="Time">
            <button type="button" onClick={() => props.onStep(-1)} aria-label="One minute earlier">
              <Arrow back />
            </button>
            <b aria-live="polite">
              {shown ? clock(minuteStart(cls, shown.minutes[0])) : live ? 'Now' : '–'}
            </b>
            <button type="button" disabled={!shown} onClick={() => props.onStep(1)} aria-label="One minute later">
              <Arrow />
            </button>
          </div>
        )}
      </div>

      {worth.length > 0 && (
        <section className="worth" aria-labelledby="worth-title">
          <h2 id="worth-title">Most people wrote at</h2>
          <ul>
            {worth.map((moment) => (
              <li key={moment.minute}>
                <button
                  type="button"
                  className="chip"
                  data-yours={moment.yours}
                  aria-pressed={shown?.minutes[0] === moment.minute}
                  onClick={() => props.onShow(moment.minute)}
                >
                  {clock(minuteStart(cls, moment.minute))}
                  <span className="sr-only">
                    , {moment.count} wrote, {YOURS[moment.yours]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!state.connected && (
        <p className="side-note" role="status">
          Can’t reach the class. Keep writing, your notes are safe here.
        </p>
      )}

      {live ? (
        <button
          type="button"
          className="btn btn-big missed"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          // Keeps the keyboard open and the cursor in the notes.
          onPointerDown={(event) => event.preventDefault()}
          onClick={props.onMissed}
        >
          Missed it
        </button>
      ) : practice ? (
        <button type="button" className="btn btn-big" onClick={props.onStart}>
          Start a real class
        </button>
      ) : (
        isRunning(cls) && (
          <button type="button" className="btn btn-big" onClick={props.onJoin}>
            Join the class
          </button>
        )
      )}
    </aside>
  );
}
