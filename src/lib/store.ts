import { KEEP_DELETED, isPractice } from './note.ts';
import type { Note } from './note.ts';
import { contentOf } from './saved.ts';

// Notes live on the device first. Each one has its own key, so two open tabs
// cannot overwrite each other's notes.

const PREFIX = 'nava.note.';
const notes = new Map<string, Note>();
const listeners = new Set<() => void>();
let list: Note[] = [];
let blocked = false;

const isExpired = (note: Note) =>
  note.deletedAt !== undefined && note.deletedAt < Date.now() - KEEP_DELETED;

function read(key: string): Note | null {
  try {
    const note = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!note || typeof note.text !== 'string' || !Array.isArray(note.lines)) return null;
    return { ...note, title: note.title ?? note.cls?.title ?? '' };
  } catch {
    return null;
  }
}

function changed() {
  list = [...notes.values()].sort((a, b) => b.edited - a.edited);
  listeners.forEach((listener) => listener());
}

try {
  for (const key of Object.keys(localStorage)) {
    const note = key.startsWith(PREFIX) ? read(key) : null;
    if (!note) continue;
    if (isExpired(note)) localStorage.removeItem(key);
    else notes.set(note.id, note);
  }
} catch {
  blocked = true;
}
changed();

window.addEventListener('storage', (event) => {
  if (event.key === null) notes.clear();
  else if (event.key.startsWith(PREFIX)) {
    const note = read(event.key);
    if (note) notes.set(note.id, note);
    else notes.delete(event.key.slice(PREFIX.length));
  } else return;
  changed();
});

function write(note: Note) {
  notes.set(note.id, note);
  // The practice class is thrown away when you leave it.
  if (isPractice(note)) return;
  try {
    localStorage.setItem(PREFIX + note.id, JSON.stringify(note));
    blocked = false;
  } catch {
    blocked = true;
  }
}

export const store = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  all: () => list,
  get: (id: string) => notes.get(id),
  /** True when the browser refuses to keep anything, so the person has to be told. */
  isBlocked: () => blocked,

  /** Saves a change the person made to what the note says. */
  edit(note: Note) {
    const was = notes.get(note.id);
    // Up to now this was the same as online. Remember it, to tell later who changed what.
    const base = note.base ?? (was?.code ? contentOf(was) : undefined);
    write({ ...note, base, edited: Math.max(Date.now(), note.edited + 1) });
    changed();
  },
  /** Saves something else about notes, or what came from online. */
  put(...many: Note[]) {
    many.forEach(write);
    changed();
  },
  remove(...ids: string[]) {
    for (const id of ids) {
      notes.delete(id);
      try {
        localStorage.removeItem(PREFIX + id);
      } catch {
        blocked = true;
      }
    }
    changed();
  },
};
