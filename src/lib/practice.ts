import { MINUTE, PRACTICE } from './note.ts';
import type { ClassInfo } from './note.ts';
import type { Room } from './room.ts';

// A made-up class, so that anyone can try Nava alone. One of its minutes lasts 12 seconds.
const SPEED = 5;
const PEOPLE = 24;

const SCRIPT: { teacher: string; count: number; lines: string[] }[] = [
  {
    teacher: 'Morning, everyone. Today: why the Moon seems to change shape.',
    count: 5,
    lines: ['Topic: phases of the Moon', 'why does the moon change shape?'],
  },
  {
    teacher: 'The Moon makes no light of its own. What you see is sunlight bouncing off it.',
    count: 9,
    lines: ['moon = reflected sunlight, no light of its own', "Moon doesn't glow, it reflects the Sun"],
  },
  {
    teacher: 'Half of the Moon is always lit. We just see that half from different angles as it goes round us.',
    count: 17,
    lines: [
      'half of the Moon is ALWAYS lit',
      'phases = the angle we see the lit half from',
      'half always lit, we see it from different angles',
    ],
  },
  {
    teacher: "People say it's Earth's shadow. It isn't. That's a lunar eclipse. Remember this for Friday's quiz.",
    count: 21,
    lines: [
      "Friday's quiz: phases are NOT Earth's shadow",
      "Earth's shadow on the Moon = lunar eclipse, different thing",
      "phases are not earth's shadow!! (quiz)",
    ],
  },
  {
    teacher: 'One full cycle, new moon to new moon, takes about twenty-nine and a half days.',
    count: 14,
    lines: ['full cycle ≈ 29.5 days', 'new moon to new moon: 29.5 days'],
  },
  { teacher: 'Any questions so far? No? Good.', count: 2, lines: ['ask about eclipses later'] },
  {
    teacher: "Now, tides. The Moon's gravity pulls on the ocean, so water bulges on the near side and the far side.",
    count: 13,
    lines: ["tides: Moon's gravity makes 2 bulges, near side + far side", 'water bulges on both sides of Earth'],
  },
  {
    teacher: "Two bulges. That's why most coasts get two high tides a day.",
    count: 15,
    lines: ['2 bulges = 2 high tides a day', 'most coasts: two high tides a day'],
  },
  {
    teacher: "For Friday, read chapter four. That's all for today.",
    count: 19,
    lines: ['Homework: read chapter 4 for Friday', 'read ch. 4 for friday'],
  },
];

export function practiceClass(): ClassInfo {
  const start = new Date();
  start.setHours(10, 0, 0, 0);
  return {
    code: PRACTICE,
    title: 'Astronomy',
    startedAt: start.getTime(),
    share: true,
    counts: {},
    people: PEOPLE,
  };
}

/** With `live` off the whole class has already happened. */
export function practiceRoom(cls: ClassInfo, live: boolean): Room {
  const began = Date.now();
  const now = () => cls.startedAt + (live ? (Date.now() - began) * SPEED : SCRIPT.length * MINUTE);
  const passed = () => (now() - cls.startedAt) / MINUTE;
  const mine = new Set<number>();
  return {
    every: 1500,
    now,
    people: async () => PEOPLE,
    post: async (minute, lines) => {
      if (lines.length) mine.add(minute);
      else mine.delete(minute);
    },
    counts: async (minutes) =>
      minutes.map((m) => {
        const full = SCRIPT[m]?.count ?? 0;
        // The room fills up while the minute is still going.
        const others = Math.round(full * Math.min(1, Math.max(0, passed() - m) * 1.4));
        return others + (mine.has(m) ? 1 : 0);
      }),
    said: async (minutes) =>
      minutes.flatMap((m) =>
        m < Math.floor(passed()) || passed() % 1 > 0.35
          ? (SCRIPT[m]?.lines ?? []).map((text, i) => ({ id: `${m}-${i}`, who: `${i}`, text }))
          : [],
      ),
    caption: () =>
      SCRIPT[Math.floor(passed())]?.teacher ?? 'That was the class. Pick a time below to see what mattered.',
  };
}
