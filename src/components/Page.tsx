import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { Lost } from '../lib/lines.ts';
import { moveCaret } from '../lib/merge.ts';
import { MINUTE, MISSED, minuteOf } from '../lib/note.ts';
import type { LineMeta, Note } from '../lib/note.ts';
import type { Said, Shown } from '../lib/room.ts';

export interface PageHandle {
  focus(): void;
  /** Adds a "missed" mark at the end of the notes. */
  mark(at: number): void;
  /** Puts a line from the class in place of the mark, or after what was written then. */
  keep(text: string, shown: Shown): void;
}

interface PageProps {
  ref: Ref<PageHandle>;
  note: Note;
  lost: Lost;
  /** Whether lines can be kept from the class one by one. */
  sharing: boolean;
  /** The part of the class that is open below the notes, and what was found there. */
  shown: Shown | null;
  said: Said[] | null;
  /** What stands between the title and the text. */
  children: ReactNode;
  onTitle(title: string): void;
  onText(text: string): void;
  onPrivate(line: number): void;
  /** A "missed" mark in the notes was pressed. */
  onMark(minute: number): void;
  onIdle(): void;
}

const HAS_KEYS = matchMedia('(hover: hover)').matches;
const KEYS = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ Enter' : 'Ctrl + Enter';

/** Puts the cursor in the notes, so that you can go on typing. */
function focusOn(el: HTMLTextAreaElement) {
  // On a phone the keyboard would cover half of a note that you may only want to read.
  if (!HAS_KEYS && el.value) return;
  // When a dialog closes, Chrome gives the focus back to the box but not the cursor, and
  // then nothing you type arrives. Leaving the box first brings back both.
  el.blur();
  el.focus({ preventScroll: true });
}

interface LineProps {
  index: number;
  text: string;
  meta: LineMeta;
  lock: boolean;
  onPrivate(line: number): void;
}

const Line = memo(function Line({ index, text, meta, lock, onPrivate }: LineProps) {
  return (
    <div className="ln" data-kind={meta.kind} data-private={meta.private}>
      {(lock || meta.private) && (
        <button
          type="button"
          className="ln-lock"
          aria-pressed={!!meta.private}
          aria-label={`Keep line ${index + 1} private`}
          title={meta.private ? 'Only you can see this line' : 'Keep this line private'}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onPrivate(index)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M5 11h14v10H5z" fill={meta.private ? 'currentColor' : 'none'} />
            <path d={meta.private ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.6-1.7'} />
          </svg>
        </button>
      )}
      <span className="ln-text" aria-hidden="true">
        {text || '\u200b'}
      </span>
    </div>
  );
});

export function Page(props: PageProps) {
  const { ref, note, lost, sharing, shown, said, children } = props;
  const { onTitle, onText, onPrivate, onMark, onIdle } = props;
  const { cls } = note;
  const box = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState(0);
  const text = note.text.split('\n');
  let placeholder = 'Just start writing. It’s free, and there’s no account.';
  if (cls) placeholder = `Write what you catch.${HAS_KEYS ? ` If you miss something, press ${KEYS}.` : ''}`;

  // The text as this box left it, and where the cursor was. When the note changes on
  // another device, the cursor has to move along with the words around it.
  const mine = useRef(note.text);
  const cursor = useRef<[number, number]>([0, 0]);

  // Browsers report a moved cursor in different places, and React does not hear all of them
  // (dragging the cursor on a phone, for one). So this listens to the whole page.
  const follow = useCallback(() => {
    const el = box.current!;
    if (document.activeElement !== el) return;
    cursor.current = [el.selectionStart, el.selectionEnd];
    setCaret(el.value.slice(0, el.selectionStart).split('\n').length - 1);
  }, []);
  useEffect(() => {
    document.addEventListener('selectionchange', follow, true);
    return () => document.removeEventListener('selectionchange', follow, true);
  }, [follow]);

  // You go on at the end, although a note you open is shown from its top.
  useLayoutEffect(() => {
    const el = box.current!;
    el.setSelectionRange(el.value.length, el.value.length);
    focusOn(el);
  }, []);

  function change(next: string) {
    mine.current = next;
    onText(next);
  }

  useLayoutEffect(() => {
    const before = mine.current;
    if (before === note.text) return;
    mine.current = note.text;
    const el = box.current!;
    const [start, end] = cursor.current.map((at) => moveCaret(before, note.text, at));
    if (document.activeElement === el) el.setSelectionRange(start, end);
    cursor.current = [start, end];
  }, [note.text]);

  /** Replaces part of the text. Goes through the browser when it can, so undo still works. */
  function splice(start: number, end: number, insert: string, caretAt?: number) {
    const el = box.current!;
    const value = el.value;
    let at = caretAt ?? el.selectionStart;
    if (caretAt === undefined && start < at) at += insert.length - (end - start);
    if (document.activeElement === el) {
      el.setSelectionRange(start, end);
      if (document.execCommand('insertText', false, insert)) {
        el.setSelectionRange(at, at);
        return;
      }
    }
    change(value.slice(0, start) + insert + value.slice(end));
    requestAnimationFrame(() => el.setSelectionRange(at, at));
  }

  useImperativeHandle(ref, () => ({
    focus: () => focusOn(box.current!),
    mark(at) {
      const value = box.current!.value;
      const lastLine = value.lastIndexOf('\n') + 1;
      const empty = !value.slice(lastLine).trim();
      const insert = `${empty ? '' : '\n'}${MISSED}\n`;
      const start = empty ? lastLine : value.length;
      lost.set(MISSED, { at, kind: 'missed' });
      splice(start, value.length, insert, start + insert.length);
    },
    keep(line, { at, minutes }) {
      const offsets: number[] = [];
      text.reduce((sum, t) => (offsets.push(sum), sum + t.length + 1), 0);
      // You press the button just after it was said, so the mark can be a minute late.
      const near = [...minutes, minutes[0] + 1];
      const isMark = (meta: LineMeta, i: number) =>
        meta.kind === 'missed' && text[i] === MISSED && !!cls && near.includes(minuteOf(cls, meta.at));
      const exact = note.lines.findIndex((meta, i) => isMark(meta, i) && meta.at === at);
      const mark = exact >= 0 ? exact : note.lines.findIndex(isMark);
      if (mark >= 0) {
        lost.set(line, { at: note.lines[mark].at, kind: 'room' });
        splice(offsets[mark], offsets[mark] + MISSED.length, line);
        return;
      }
      lost.set(line, { at, kind: 'room' });
      const after = note.lines.findLastIndex((meta, i) => meta.at < at + MINUTE && !!text[i].trim());
      if (after < 0) splice(0, 0, `${line}\n`);
      else {
        const end = offsets[after] + text[after].length;
        splice(end, end, `\n${line}`);
      }
    },
  }));

  // Lines are shared when you finish one, or stop typing for a moment.
  const count = text.length;
  const idle = useRef(onIdle);
  useEffect(() => {
    idle.current = onIdle;
  });
  useEffect(() => {
    idle.current();
  }, [count]);
  useEffect(() => {
    const timer = setTimeout(() => idle.current(), 3000);
    return () => clearTimeout(timer);
  }, [note.text]);

  // What the class wrote, the button and a phone's keyboard can all cover the line you are
  // on, or the one you just marked.
  const marked = note.lines.findIndex((meta) => !!meta.kind && meta.at === shown?.at);
  useEffect(() => {
    const index = document.activeElement === box.current ? caret : marked;
    const line = layer.current?.children[index]?.getBoundingClientRect();
    if (!line) return;
    const covers = [...document.querySelectorAll('.said, .missed')]
      .map((cover) => cover.getBoundingClientRect())
      .filter((cover) => cover.left < line.right && cover.right > line.left && cover.bottom > line.top);
    const top = Math.min(...covers.map((cover) => cover.top));
    if (line.bottom > top - 12) window.scrollBy({ top: line.bottom - top + 12 });
  }, [note.text, caret, marked, shown, said]);

  return (
    <>
      <div className="title">
        <textarea
          rows={1}
          aria-label="Title"
          placeholder="Title"
          value={note.title}
          maxLength={200}
          onChange={(event) => onTitle(event.target.value.replace(/\s*\n\s*/g, ' '))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
            event.preventDefault();
            box.current?.focus();
          }}
        />
        <span aria-hidden="true">{note.title || 'Title'}</span>
      </div>
      {children}
      <div className="paper" data-sharing={sharing}>
        {/* You type in this box. Its words are see-through: the layer below shows them, line by line. */}
        <textarea
          ref={box}
          id="notes"
          aria-label="Your notes"
          placeholder={placeholder}
          value={note.text}
          spellCheck
          onChange={(event) => {
            const { selectionStart, selectionEnd, value } = event.target;
            cursor.current = [selectionStart, selectionEnd];
            change(value);
          }}
          onBlur={onIdle}
          onFocus={follow}
          onClick={(event) => {
            const { selectionStart, selectionEnd, value } = event.currentTarget;
            const meta = note.lines[value.slice(0, selectionStart).split('\n').length - 1];
            if (cls && meta?.kind === 'missed' && selectionStart === selectionEnd) onMark(minuteOf(cls, meta.at));
          }}
        />
        <div className="layer" ref={layer}>
          {text.map((line, i) => (
            <Line
              key={i}
              index={i}
              text={line}
              meta={note.lines[i]}
              lock={sharing && i === caret && !!line.trim() && !note.lines[i].kind}
              onPrivate={onPrivate}
            />
          ))}
        </div>
      </div>
    </>
  );
}
