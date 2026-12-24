import { memo } from 'react';

// The class from above. A lit seat is someone writing, and one of the seats is yours.
// Only the numbers are known, not who wrote, so which of the others light up is made up.

const FEWEST_SEATS = 24;
const MOST_SEATS = 300;
const FIRST_ANGLE = 209;
const ALL_ANGLES = 122;
/** Your seat is the one closest to here, however big the class is. */
const YOU = { x: 254, y: 154 };

interface Seat {
  x: number;
  y: number;
  turn: number;
  size: number;
}

/** Curved rows around the teacher. The bigger the class, the smaller the seats. */
function arrange(needed: number): Seat[] {
  for (let size = 1; ; size -= 0.03) {
    const seats: Seat[] = [];
    for (let radius = 115 + 50 * size; radius <= 376; radius += 70 * size) {
      const gaps = Math.floor((ALL_ANGLES * Math.PI * radius) / 180 / (106 * size));
      for (let i = 0; i <= gaps; i++) {
        const angle = FIRST_ANGLE + (ALL_ANGLES / gaps) * i;
        const turn = (angle * Math.PI) / 180;
        seats.push({
          x: 360 + radius * Math.cos(turn),
          y: 440 + radius * Math.sin(turn),
          turn: angle - 270,
          size: size * 0.92,
        });
      }
    }
    if (seats.length >= needed) return seats;
  }
}

/** The same mix every time for the same minute, so seats do not jump around. */
function shuffled(seats: number[], seed: number): number[] {
  const mix = (seat: number) => {
    let x = Math.imul(seat + 1, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
    return (x ^ (x >>> 13)) >>> 0;
  };
  return [...seats].sort((a, b) => mix(a) - mix(b));
}

interface HallProps {
  /** Everyone who is here, you included. */
  people: number;
  /** How many of the others are writing. */
  others: number;
  /** Whether you are. */
  you: boolean;
  minute: number;
  /** The same in words, for people who cannot see the picture. */
  label: string;
}

export const Hall = memo(function Hall({ people, others, you, minute, label }: HallProps) {
  const seats = arrange(Math.min(MOST_SEATS, Math.max(FEWEST_SEATS, people)));
  const far = ({ x, y }: Seat) => Math.hypot(x - YOU.x, y - YOU.y);
  const mine = seats.reduce((best, seat, i) => (far(seat) < far(seats[best]) ? i : best), 0);

  const rest = seats.map((_, i) => i).filter((i) => i !== mine);
  const here = shuffled(rest, 0).slice(0, Math.max(0, people - 1));
  const lit = Math.round((others * here.length) / Math.max(1, people - 1));
  const writing = new Set(shuffled(here, minute + 1).slice(0, lit));
  const taken = new Set(here);

  return (
    <svg className="hall" viewBox="0 0 720 440" preserveAspectRatio="xMidYMax" role="img" aria-label={label}>
      <path className="hall-desk" d="M290 440a70 70 0 0 1 140 0z" />
      <text x="360" y="424" textAnchor="middle">
        Teacher
      </text>
      {seats.map(({ x, y, turn, size }, i) => (
        <g
          key={i}
          className="seat"
          data-state={(i === mine ? you : writing.has(i)) ? 'writing' : i === mine || taken.has(i) ? 'here' : 'empty'}
          transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)}) scale(${size.toFixed(3)})`}
        >
          <rect x="-25" y="-19" width="50" height="34" rx="11" />
          <rect x="-25" y="20" width="50" height="7" rx="3.5" />
          {i === mine && <rect className="seat-ring" x="-32" y="-26" width="64" height="60" rx="16" />}
        </g>
      ))}
    </svg>
  );
});
