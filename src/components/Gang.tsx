import { useEffect, useReducer, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { DARK, FRIENDS } from '../friends.tsx';
import { Face } from './Face.tsx';

// The front page's moving picture: four friends write one page together, or one of them writes alone. Their eyes follow
// you, and whoever you press writes the next line.

/** Some pages are for everyone. On the others one friend writes alone, and the rest hide. */
const PAGES: { alone?: string; lines: string[] }[] = [
  {
    lines: [
      'Bus leaves at 8, not 9!',
      'I’ll bring the tent',
      'Rice for 12, who cooks?',
      'Me! Also two torches',
    ],
  },
  { alone: 'Mia', lines: ['My secret cake plan', '3 eggs, sugar, flour', '14 candles', 'Don’t tell Leo!!'] },
  {
    lines: [
      'Rehearsal moved to Room 9',
      'I can do the lights',
      'We still need a ghost',
      'My brother! He has a sheet',
    ],
  },
  {
    alone: 'Ben',
    lines: ['Things I keep forgetting', 'Library book, Friday', 'Call grandma', 'Where I put my list'],
  },
];
const LINES = 4;

const TICK = 50;
const LETTER = 55;
/** The next one starts before the last one is done: they write at the same time. */
const GAP = 1_250;
const READING = 4_500;

interface State {
  page: number;
  time: number;
  lines: { friend: number; at: number }[];
  next: number;
}
type Action = 'tick' | 'finish' | { press: number };

/** The friends first have to come up from behind the page. */
const START: State = { page: 0, time: 0, lines: [], next: 1_500 };

function nextOn(page: number, line: number) {
  const { alone } = PAGES[page];
  return alone ? FRIENDS.findIndex(({ name }) => name === alone) : (page + line) % FRIENDS.length;
}

function step(state: State, action: Action): State {
  const { page, time, lines, next } = state;
  if (action === 'finish') {
    return { ...state, time: 60_000, lines: FRIENDS.map((_, friend) => ({ friend, at: 0 })) };
  }
  const write = (friend: number): State => ({
    ...state,
    lines: [...lines, { friend, at: time }],
    next: time + GAP,
  });
  const following: State = { page: (page + 1) % PAGES.length, time: 0, lines: [], next: 1_000 };
  if (action !== 'tick') {
    const friend = action.press;
    if (lines.length < LINES) return write(friend);
    // Whoever you press comes with the others.
    const together = PAGES[following.page].alone ? (following.page + 1) % PAGES.length : following.page;
    return { ...following, page: together, lines: [{ friend, at: 0 }], next: GAP };
  }
  const moved = { ...state, time: time + TICK };
  if (lines.length < LINES) return time < next ? moved : write(nextOn(page, lines.length));
  return time > lines[LINES - 1].at + READING ? following : moved;
}

export function Gang() {
  const [{ page, time, lines }, act] = useReducer(step, START);
  const [playing, setPlaying] = useState(false);
  const picture = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) act('finish');
    else setPlaying(true);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => act('tick'), TICK);
    return () => clearInterval(timer);
  }, [playing]);

  // Straight to the picture: this happens far too often to go through React.
  useEffect(() => {
    if (!playing) return;
    const look = ({ clientX, clientY }: PointerEvent) => {
      for (const pupil of picture.current!.querySelectorAll<SVGCircleElement>('.pupil')) {
        const eye = pupil.previousElementSibling!.getBoundingClientRect();
        const [x, y] = [clientX - eye.left - eye.width / 2, clientY - eye.top - eye.height / 2];
        const far = Math.hypot(x, y) || 1;
        const by = Math.min(10, far / 14) / far;
        pupil.style.transform = `translate(${x * by}px, ${y * by}px)`;
      }
    };
    window.addEventListener('pointermove', look);
    return () => window.removeEventListener('pointermove', look);
  }, [playing]);

  const { alone } = PAGES[page];
  const written = lines.map(({ friend, at }, i) => {
    const text = PAGES[page].lines[i];
    const letters = Math.floor((time - at) / LETTER);
    return { friend, text: text.slice(0, letters), busy: letters < text.length };
  });
  const press = (friend: number) => () => {
    act({ press: friend });
    setPlaying(true);
  };
  const about = (friend: number) => ({
    'data-away': !!alone && FRIENDS[friend].name !== alone,
    'data-writing': written.some((line) => line.busy && line.friend === friend),
    style: { '--late': `${friend * 110}ms` } as CSSProperties,
    onClick: press(friend),
  });

  return (
    <div className="gang" data-paused={!playing}>
      <svg ref={picture} viewBox="0 0 900 860" preserveAspectRatio="xMidYMax" aria-hidden="true">
        {FRIENDS.map((friend, i) => (
          <g key={friend.name} transform={`translate(${friend.x} ${friend.y})`}>
            <g className="friend" {...about(i)}>
              <g className="friend-up">
                <Face {...friend} late={`${i * 0.9 + 1}s`} />
              </g>
            </g>
          </g>
        ))}
        <path d="M20 520H880a24 24 0 0 1 24 24V900H-4V544A24 24 0 0 1 20 520z" fill="#fff" />
        <path d="M40 612H862M40 678H862M40 744H862M40 810H862" stroke="#cfe0ff" strokeWidth="3" />
        {written.map(({ friend, text }, i) => (
          <g key={i} className="gang-line">
            {!alone && (
              <text x="48" y={600 + i * 66} fill={FRIENDS[friend].ink}>
                {FRIENDS[friend].name}
              </text>
            )}
            <text x={alone ? 48 : 140} y={600 + i * 66} fill={DARK}>
              {text}
            </text>
          </g>
        ))}
        {FRIENDS.map(({ name, x, skin, top }, i) => (
          <g key={name} className="hands" {...about(i)}>
            <g className="arm">
              <path d={`M${x + 58} 556l34-92`} stroke={DARK} strokeWidth="15" strokeLinecap="round" />
              <path d={`M${x + 88} 474l6-15`} stroke={top} strokeWidth="17" strokeLinecap="round" />
              <ellipse cx={x + 62} cy="524" rx="34" ry="25" fill={skin} />
            </g>
            <ellipse cx={x - 66} cy="522" rx="33" ry="23" fill={skin} />
          </g>
        ))}
      </svg>
      <button
        type="button"
        className="gang-pause"
        aria-label={playing ? 'Pause the animation' : 'Play the animation'}
        onClick={() => setPlaying(!playing)}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d={playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z'} />
        </svg>
      </button>
    </div>
  );
}
