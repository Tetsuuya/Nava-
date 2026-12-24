import { Fragment, Suspense, lazy, useEffect, useLayoutEffect, useRef } from 'react';
import { colourOf } from '../friends.tsx';
import type { ToastState } from '../hooks.ts';
import { Avatar } from './Face.tsx';
import { copy } from '../lib/copy.ts';
import { moveCaret } from '../lib/merge.ts';
import { isEmpty, plainText, titleOf } from '../lib/note.ts';
import type { AnyNote, Content } from '../lib/note.ts';
import type { Member } from '../lib/org.ts';
import { hasShareMenu, openShareMenu } from '../lib/share.ts';

// Most of the code of a page like this is the editor, so the rest does not wait for it.
const RichText = lazy(() => import('./RichText.tsx'));

interface TitleProps {
  value: string;
  onChange(value: string): void;
  /** Enter was pressed. */
  onDone(): void;
}

/**
 * The title is as high as its text. Others can change it too: your cursor stays with the
 * letters around it.
 */
function Title({ value, onChange, onDone }: TitleProps) {
  const box = useRef<HTMLTextAreaElement>(null);
  const mine = useRef(value);
  const cursor = useRef<[number, number]>([0, 0]);

  // Browsers report a moved cursor in different places, and React does not hear all of them
  // (dragging the cursor on a phone, for one). So this listens to the whole page.
  useEffect(() => {
    const follow = () => {
      const el = box.current!;
      if (document.activeElement === el) cursor.current = [el.selectionStart, el.selectionEnd];
    };
    document.addEventListener('selectionchange', follow, true);
    return () => document.removeEventListener('selectionchange', follow, true);
  }, []);

  useLayoutEffect(() => {
    const before = mine.current;
    if (before === value) return;
    mine.current = value;
    const [start, end] = cursor.current.map((at) => moveCaret(before, value, at));
    if (document.activeElement === box.current) box.current!.setSelectionRange(start, end);
    cursor.current = [start, end];
  }, [value]);

  return (
    <div className="title">
      <textarea
        ref={box}
        rows={1}
        aria-label="Title"
        placeholder="Title"
        value={value}
        maxLength={200}
        onChange={(event) => {
          const el = event.target;
          cursor.current = [el.selectionStart, el.selectionEnd];
          mine.current = el.value;
          onChange(el.value.replace(/\s*\n\s*/g, ' '));
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onDone();
        }}
      />
      <span aria-hidden="true">{`${value || 'Title'}\u200b`}</span>
    </div>
  );
}

/** On a phone there is only room for faces next to the lines, so here are the names. */
function Legend({ by, members }: { by: string[]; members: Member[] }) {
  const writers = members.filter(({ id }) => by.includes(id));
  if (!writers.length) return null;
  return (
    <p className="legend">
      Written by{' '}
      {writers.map(({ id, name }, i) => (
        <Fragment key={id}>
          {i > 0 && ', '}
          <b data-colour={colourOf(id)}>
            <Avatar id={id} /> {name}
          </b>
        </Fragment>
      ))}
    </p>
  );
}

function download(note: Content) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([plainText(note)], { type: 'text/plain' }));
  link.download = `${
    titleOf(note)
      .replace(/[^\p{L}\p{N} -]+/gu, '')
      .trim()
      .slice(0, 60) || 'note'
  }.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

interface EditorProps {
  note: AnyNote;
  placeholder: string;
  /** How saving is going. */
  status: string;
  /** In an organization, names stand next to the lines. */
  members?: Member[];
  /** And this is you. */
  me?: string;
  /** False for a new note that nothing has been written in. */
  isKept: boolean;
  deleteLabel: string;
  onEdit(change: Partial<Content & { by: string[] }>): void;
  onDelete(): void;
  onToast(toast: ToastState): void;
}

/** One note. Give it the note's id as its key, so that every note starts fresh. */
export function Editor(props: EditorProps) {
  const { note, placeholder, status, members, me, isKept, deleteLabel, onEdit, onDelete, onToast } =
    props;

  return (
    <article className="editor">
      <Title
        value={note.title}
        onChange={(title) => onEdit({ title })}
        onDone={() => document.querySelector<HTMLElement>('.ProseMirror')?.focus()}
      />
      <div className="facts">
        <p role="status">{status}</p>
        <button
          type="button"
          className="pin"
          aria-pressed={!!note.pinned}
          aria-label="Pin to the top of the list"
          title={note.pinned ? 'Pinned' : 'Pin to the top of the list'}
          disabled={!isKept}
          onClick={() => onEdit({ pinned: !note.pinned })}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M8 3h8l-1 7 3 4H6l3-4zM12 14v7" />
          </svg>
        </button>
        <button type="button" className="more" popoverTarget="more" aria-label="More">
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        </button>
        <div
          id="more"
          popover="auto"
          className="menu"
          onBeforeToggle={(event) => {
            const button = document.querySelector('.more')!.getBoundingClientRect();
            event.currentTarget.style.top = `${button.bottom + 6}px`;
            event.currentTarget.style.left = `${Math.max(12, button.right - 232)}px`;
          }}
          onClick={(event) => event.currentTarget.hidePopover()}
        >
          <button
            type="button"
            disabled={isEmpty(note)}
            onClick={() =>
              copy(plainText(note)).then(
                () => onToast({ text: 'Copied' }),
                () => onToast({ text: 'Couldn’t copy. Select the text and copy it instead.' }),
              )
            }
          >
            Copy the text
          </button>
          {hasShareMenu() && (
            <button
              type="button"
              disabled={isEmpty(note)}
              onClick={() => openShareMenu({ title: titleOf(note), text: plainText(note) })}
            >
              Share the text
            </button>
          )}
          <button type="button" disabled={isEmpty(note)} onClick={() => download(note)}>
            Download
          </button>
          <button type="button" disabled={!isKept} onClick={onDelete}>
            {deleteLabel}
          </button>
        </div>
      </div>
      {members && note.by && <Legend by={note.by} members={members} />}
      <Suspense 
        fallback={
          <>
            <div className="tools" />
            <div className={members ? 'paper signed' : 'paper'} />
          </>
        }
      >
        <RichText note={note} placeholder={placeholder} members={members} me={me} onEdit={onEdit} />
      </Suspense>
    </article>
  );
}
