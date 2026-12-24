import type { ReactNode } from 'react';

// The four friends from the front page. People in an organization get their faces from the
// same parts.

/** What somebody looks like. */
export interface Looks {
  skin: string;
  top: string;
  hair: string;
  /** Hair behind the head, hair in front of it, and anything worn. Drawn around the middle of the face. */
  behind?: ReactNode;
  front: ReactNode;
  mouth: 'smile' | 'laugh';
}

export interface Friend extends Looks {
  name: string;
  x: number;
  y: number;
  /** The colour of the name on the page. */
  ink: string;
}

export const DARK = '#1b2150';
export const FRIENDS: Friend[] = [
  {
    name: 'Ana',
    x: 135,
    y: 300,
    skin: '#8d5636',
    top: '#ff5a3c',
    ink: '#c42c0b',
    hair: '#2a1714',
    mouth: 'smile',
    front: (
      <>
        <circle cx="-58" cy="-68" r="42" />
        <circle cx="58" cy="-68" r="42" />
        <path d="M-84-4c-8-120 176-120 168 0c-30-44-130-44-168 0z" />
      </>
    ),
  },
  {
    name: 'Ben',
    x: 350,
    y: 215,
    skin: '#f6c39c',
    top: '#2f6bff',
    ink: '#1f55dd',
    hair: '#e5672a',
    mouth: 'laugh',
    front: <path d="M-89-2L-106-80L-73-74L-68-130L-31-104L0-148L31-104L68-130L73-74L106-80L89-2C58-58-58-58-89-2z" />,
  },
  {
    name: 'Mia',
    x: 570,
    y: 290,
    skin: '#d99a6c',
    top: '#17a673',
    ink: '#0b7550',
    hair: '#1c1420',
    mouth: 'smile',
    behind: <path d="M-96 130V-10c0-140 192-140 192 0v140z" />,
    front: (
      <>
        <path d="M-88 10c-4-140 180-140 176 0c-10-40-40-58-70-62c-30 34-76 46-106 62z" />
        <g fill="none" stroke={DARK} strokeWidth="7">
          <circle cx="-34" cy="4" r="30" />
          <circle cx="34" cy="4" r="30" />
          <path d="M-4 2h8" />
        </g>
      </>
    ),
  },
  {
    name: 'Leo',
    x: 775,
    y: 235,
    skin: '#c57f52',
    top: '#ff8fc0',
    ink: '#b72368',
    hair: '#7a3ff2',
    mouth: 'laugh',
    front: (
      <>
        <path d="M-92-28c4-92 180-92 184 0z" />
        <rect x="-98" y="-44" width="196" height="26" rx="13" fill={DARK} />
        <circle cy="-108" r="19" fill={DARK} />
      </>
    ),
  },
];

const SKINS = ['#8d5636', '#f6c39c', '#d99a6c', '#c57f52', '#ffd9b8', '#6b3f27'];
const HAIRS = ['#2a1714', '#e5672a', '#1c1420', '#7a3ff2', '#8a4b20', '#e9b63b', '#d6386f'];
/** Behind a face. The ink that goes with each one is in index.css. */
const BACKS = ['#ff9d85', '#9dbcff', '#8fe0c0', '#ffb3d5', '#cdb4ff', '#ffd98a', '#9fe3ee', '#ffc09a'];

/** People keep their colour and their face, because both come from their id. */
export const colourOf = (id: string) => parseInt(id.slice(0, 6), 16) % BACKS.length;

export function looksOf(id: string): Looks & { back: string } {
  const number = parseInt(id.slice(6, 14), 16) || 0;
  const { behind, front, mouth, top } = FRIENDS[number % 4];
  return {
    behind,
    front,
    mouth,
    top,
    skin: SKINS[Math.floor(number / 4) % SKINS.length],
    hair: HAIRS[Math.floor(number / 24) % HAIRS.length],
    back: BACKS[colourOf(id)],
  };
}
