/** One line that somebody else wrote. `who` only tells people apart; it is not a name. */
export interface Said {
  id: string;
  who: string;
  text: string;
}

/** A part of the class that is on screen. Without one, the screen shows what happens now. */
export interface Shown {
  /** One minute, or also the one before it: you press the button just after it was said. */
  minutes: number[];
  /** Where the lines you keep go in your notes. */
  at: number;
  /** There is a "missed" mark for it in your notes. */
  marked: boolean;
}

/** A class while you are in it. There is a real one (cloud.ts) and a made-up one (practice.ts). */
export interface Room {
  /** How often to ask for fresh counts. */
  every: number;
  /** The time on the class's own clock, so that people with a wrong clock still line up. */
  now(): number;
  people(): Promise<number>;
  /** Replaces what this person has shared for one minute. No lines takes it back. */
  post(minute: number, lines: string[]): Promise<void>;
  /** How many people wrote in each of these minutes, this person included. */
  counts(minutes: number[]): Promise<number[]>;
  /** What the others wrote in these minutes. */
  said(minutes: number[]): Promise<Said[]>;
  /** What the teacher is saying. Only the practice class has this. */
  caption?(): string;
}
