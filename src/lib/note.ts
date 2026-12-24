export const MINUTE = 60_000;
export const CLASS_LENGTH = 12 * 60 * MINUTE;
export const KEEP_DELETED = 30 * 24 * 60 * MINUTE;
export const MISSED = 'Missed this';
export const PRACTICE = 'practice';

export interface LineMeta {
  /** When the line was started. In a class this is the class's clock, not the device's. */
  at: number;
  /** A gap you marked, or a line you kept from someone else. Neither is shared back. */
  kind?: 'missed' | 'room';
  private?: true;
  /** Which device wrote the line, once the note has a code. */
  by?: string;
}

export interface ClassInfo {
  code: string;
  title: string;
  startedAt: number;
  /** Whether the class can see this person's lines. */
  share: boolean;
  left?: true;
  /** Minute of the class → how many other people wrote something. */
  counts: Record<number, number>;
  /** How many people joined, this person included. */
  people?: number;
  /** People whose lines are hidden on this device. */
  hidden?: string[];
  /** Minute → lines this device has already shared. Stays on the device. */
  posted?: Record<number, string[]>;
}

/** The part of a note that is the same on every device that has its code. */
export interface Content {
  title: string;
  text: string;
  /** One entry per line of `text`. */
  lines: LineMeta[];
}

export interface Note extends Content {
  id: string;
  created: number;
  edited: number;
  cls?: ClassInfo;
  deletedAt?: number;
  /** Four words that open this note, and only this note, on any device. */
  code?: string;
  /** What this device is called in `LineMeta.by`. */
  me?: string;
  /** What is saved online, for as long as this device has changes that are not. */
  base?: Content;
  /** Somebody turned the code off on another device. */
  codeOff?: true;
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function blank(cls?: ClassInfo): Note {
  const now = Date.now();
  return {
    id: newId(),
    title: cls?.title ?? '',
    text: '',
    lines: [{ at: now }],
    created: now,
    edited: now,
    cls,
  };
}

export const isPractice = (note: Note) => note.cls?.code === PRACTICE;

export const isEmpty = (note: Note) => !note.text.trim() && (!note.title.trim() || !!note.cls);

export const minuteOf = (cls: ClassInfo, at: number) =>
  Math.max(0, Math.floor((at - cls.startedAt) / MINUTE));

export const minuteStart = (cls: ClassInfo, minute: number) => cls.startedAt + minute * MINUTE;

const filled = (note: Note) => note.text.split('\n').filter((line) => line.trim());

export const titleOf = (note: Note) => note.title.trim() || filled(note)[0]?.trim() || 'Empty note';

export const previewOf = (note: Note) =>
  filled(note)
    .slice(note.title.trim() ? 0 : 1)
    .join(' ')
    .slice(0, 140);

/** The whole note as plain text, for copying and downloading. */
export const plainText = (note: Note) => [note.title.trim(), note.text].filter(Boolean).join('\n\n');

const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** 10:41, without AM or PM: during a class it is obvious, and there is little room. */
export const clock = (ms: number) =>
  clockFormat
    .formatToParts(ms)
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim();
