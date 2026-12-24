import { useState } from 'react';
import { previewOf, titleOf } from '../lib/note.ts';
import type { AnyNote } from '../lib/note.ts';

/** With only a few notes there is nothing to search. */
const ENOUGH_TO_SEARCH = 6;
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const hour = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function when(time: number) {
  const isToday = new Date(time).toDateString() === new Date().toDateString();
  return (isToday ? hour : day).format(time);
}

interface NoteListProps<T extends AnyNote> {
  notes: T[];
  openId: string;
  /** Shown when there are none. */
  empty: string;
  /** Something else worth knowing about a note. */
  detail?(note: T): string;
  onOpen(note: T): void;
}

export function NoteList<T extends AnyNote>({ notes, openId, empty, detail, onOpen }: NoteListProps<T>) {
  const [search, setSearch] = useState('');
  const canSearch = notes.length >= ENOUGH_TO_SEARCH;
  const wanted = canSearch ? search.trim().toLowerCase() : '';
  const found = notes.filter((note) => `${note.title}\n${note.text}`.toLowerCase().includes(wanted));

  const row = (note: T) => (
    <li key={note.id}>
      <button
        type="button"
        aria-current={note.id === openId ? 'true' : undefined}
        onClick={() => onOpen(note)}
      >
        <b>{titleOf(note)}</b>
        <time>{when(note.edited)}</time>
        <span>{previewOf(note)}</span>
        {detail && <em>{detail(note)}</em>}
      </button>
    </li>
  );

  return (
    <>
      {canSearch && (
        <input
          type="search"
          className="search"
          aria-label="Search these notes"
          placeholder="Search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          autoComplete="off"
        />
      )}
      {!found.length && <p className="soft">{notes.length ? 'No notes with those words.' : empty}</p>}
      {[true, false].map((pinned) => {
        const group = found.filter((note) => !!note.pinned === pinned);
        if (!group.length) return null;
        return (
          <section key={String(pinned)}>
            {found.some((note) => note.pinned) && <h2>{pinned ? 'Pinned' : 'Other notes'}</h2>}
            <ul className="notes">{group.map(row)}</ul>
          </section>
        );
      })}
    </>
  );
}
