import { DARK, FRIENDS, looksOf } from '../friends.tsx';
import type { Looks } from '../friends.tsx';

const EYES = [-34, 34];

/** Drawn around the middle of the face. With `late` the eyes blink, starting after that time. */
export function Face({ skin, hair, behind, front, mouth, top, late }: Looks & { late?: string }) {
  return (
    <>
      <g fill={hair}>{behind}</g>
      <path d="M-120 560V190c0-70 60-86 120-86s120 16 120 86V560z" fill={top} />
      <rect x="-30" y="60" width="60" height="62" rx="28" fill={skin} />
      <path d="M-30 88q30 24 60 0v10q-30 24-60 0z" opacity=".16" />
      <circle cx="-86" cy="8" r="15" fill={skin} />
      <circle cx="86" cy="8" r="15" fill={skin} />
      <ellipse rx="84" ry="94" fill={skin} />
      {EYES.map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="4" rx="21" ry="24" fill="#fff" />
          <circle className="pupil" cx={x} cy="4" r="11" fill={DARK} />
          {late && (
            <rect
              className="lid"
              style={{ animationDelay: late }}
              x={x - 23}
              y="-21"
              width="46"
              height="50"
              fill={skin}
            />
          )}
        </g>
      ))}
      <g fill={hair}>{front}</g>
      <path
        d={mouth === 'laugh' ? 'M-26 48q26 30 52 0z' : 'M-26 48q26 22 52 0'}
        fill={mouth === 'laugh' ? '#7c1f2a' : 'none'}
        stroke="#7c1f2a"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

/** Somebody's face in a small circle. Their name always stands next to it, or is in the title. */
export function Avatar({ id }: { id: string }) {
  const { back, ...looks } = looksOf(id);
  return (
    <svg className="avatar" viewBox="-130 -140 260 260" aria-hidden="true">
      <rect x="-130" y="-140" width="260" height="260" fill={back} />
      <Face {...looks} />
    </svg>
  );
}

/** The friends, or one of them, looking over whatever is below. */
export function Peek({ only }: { only?: string }) {
  const friends = FRIENDS.filter(({ name }) => !only || name === only);
  return (
    <svg
      className="peek"
      viewBox={only ? `${friends[0].x - 450} 70 900 450` : '0 70 900 450'}
      preserveAspectRatio="xMidYMax"
      aria-hidden="true"
    >
      {friends.map((friend, i) => (
        <g key={friend.name} transform={`translate(${friend.x} ${friend.y})`}>
          <g className="friend" style={{ animationDelay: `${i * 110}ms` }}>
            <Face {...friend} late={`${i * 0.9 + 1}s`} />
          </g>
        </g>
      ))}
    </svg>
  );
}
