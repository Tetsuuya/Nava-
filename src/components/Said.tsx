import { useState } from 'react';
import { clock, minuteStart } from '../lib/note.ts';
import type { ClassInfo } from '../lib/note.ts';
import { rank } from '../lib/review.ts';
import type { Said, Shown } from '../lib/room.ts';
import type { SaidState } from '../useRoom.ts';

const FIRST_SHOWN = 4;

interface SaidPanelProps {
  shown: Shown;
  said: SaidState;
  cls: ClassInfo;
  live: boolean;
  onKeep(line: Said): void;
  onHide(line: Said): void;
  onClose(): void;
}

/** What the others wrote. Press a line to put it in your own notes. */
export function SaidPanel({ shown, said, cls, live, onKeep, onHide, onClose }: SaidPanelProps) {
  const [kept, setKept] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const lines = rank((said.lines ?? []).filter((line) => !cls.hidden?.includes(line.who)));
  const visible = all ? lines : lines.slice(0, FIRST_SHOWN);

  let message = '';
  if (said.failed) message = 'Can’t reach the class right now.';
  else if (!said.lines) message = 'Looking…';
  else if (!lines.length) {
    if (said.waiting) message = 'Nobody has written it down yet. Still looking…';
    else if (shown.marked) message = 'Nobody caught this one. It’s marked in your notes, so you can ask.';
    else message = 'Nobody shared a line here.';
  }

  return (
    <section className="said" aria-labelledby="said-title">
      <header>
        <h2 id="said-title">
          What they wrote {shown.minutes.length > 1 ? 'around' : 'at'} {clock(minuteStart(cls, shown.minutes[0]))}
        </h2>
        <button
          type="button"
          className="link"
          onPointerDown={(event) => event.preventDefault()}
          onClick={onClose}
        >
          {live ? 'Back to now' : 'Close'}
        </button>
      </header>
      <p role="status" className={message ? undefined : 'sr-only'}>
        {message || `${lines.length} ${lines.length === 1 ? 'line' : 'lines'} from the class`}
      </p>
      <ul>
        {visible.map((line) => {
          const done = kept.includes(line.id);
          return (
            <li key={line.id}>
              <button
                type="button"
                className="said-line"
                aria-disabled={done}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (done) return;
                  onKeep(line);
                  setKept([...kept, line.id]);
                }}
              >
                <span>{line.text}</span>
                <b>{done ? 'Kept' : 'Keep'}</b>
              </button>
              <button
                type="button"
                className="said-hide"
                aria-label={`Hide everything from whoever wrote: ${line.text}`}
                title="Hide this person’s lines"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => onHide(line)}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
      {lines.length > visible.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show {lines.length - visible.length} more
        </button>
      )}
    </section>
  );
}
