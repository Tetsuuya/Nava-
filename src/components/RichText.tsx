import { Editor } from '@tiptap/react';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import * as Y from 'yjs';
import { colourOf } from '../friends.tsx';
import { describe, openDoc, saveDoc, toBytes } from '../lib/doc.ts';
import { docOf } from '../lib/note.ts';
import type { AnyNote, Content } from '../lib/note.ts';
import type { Member } from '../lib/org.ts';
import { kit } from '../lib/rich.ts';
import { Avatar } from './Face.tsx';
import { Toolbar } from './Toolbar.tsx';

/** Marks a change that came from outside, so that it is not sent back. */
const OUTSIDE = 'outside';

interface Written {
  ids: string[];
  /** How it starts, for people who cannot see where the name stands. */
  start: string;
  top: number;
  height: number;
}

/** Every paragraph, list item or table row, who wrote it, and where it is on the page. */
function findWriters(editor: Editor, paper: HTMLElement): Written[] {
  const found: Written[] = [];
  const top = paper.getBoundingClientRect().top;
  let last = '';
  editor.state.doc.descendants((node, at) => {
    const isRow = node.type.name === 'tableRow';
    if (!isRow && !node.isTextblock) return true;
    const ids = new Set<string>();
    node.descendants((child) => {
      const id: unknown = child.marks.find((mark) => mark.type.name === 'by')?.attrs.id;
      if (typeof id === 'string' && child.text?.trim()) ids.add(id);
    });
    // An empty line does not break up what one person wrote.
    if (!ids.size || [...ids].join() === last) return false;
    last = [...ids].join();
    const el = editor.view.nodeDOM(at);
    if (el instanceof HTMLElement) {
      const line = isRow ? (el.querySelector('p, h1, h2, h3') ?? el) : el;
      found.push({
        ids: [...ids],
        start: node.textContent.slice(0, 40),
        top: line.getBoundingClientRect().top - top + parseFloat(getComputedStyle(line).paddingTop),
        height: parseFloat(getComputedStyle(line).lineHeight),
      });
    }
    return false;
  });
  return found;
}

interface WritersProps {
  editor: Editor;
  paper: RefObject<HTMLDivElement | null>;
  members: Member[];
}

/** Who wrote what: a name next to the first line of everything somebody wrote in one go. */
const Writers = memo(function Writers({ editor, paper, members }: WritersProps) {
  const [written, setWritten] = useState<Written[]>([]);
  useEffect(() => {
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!paper.current || editor.isDestroyed) return;
        const next = findWriters(editor, paper.current);
        setWritten((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
      });
    };
    look();
    editor.on('update', look);
    // A narrower window or a font that arrives late moves the lines.
    const observer = new ResizeObserver(look);
    observer.observe(paper.current!);
    observer.observe(editor.view.dom);
    return () => {
      cancelAnimationFrame(frame);
      editor.off('update', look);
      observer.disconnect();
    };
  }, [editor, paper]);

  const names = new Map(members.map(({ id, name }) => [id, name]));
  return (
    <div className="writers">
      {written.map(({ ids, start, top, height }, i) => {
        const who = ids.map((id) => names.get(id) ?? 'Someone').join(', ');
        return (
          <b key={i} title={who} style={{ top, height }} data-colour={colourOf(ids.at(-1)!)}>
            <span className="sr-only">“{start}” is by </span>
            {ids.slice(-2).map((id) => (
              <Avatar key={id} id={id} />
            ))}
            <span className="full">{who}</span>
          </b>
        );
      })}
    </div>
  );
});

interface RichTextProps {
  note: AnyNote;
  placeholder: string;
  members?: Member[];
  me?: string;
  onEdit(change: Partial<Content & { by: string[] }>): void;
}

export default function RichText({ note, placeholder, members, me, onEdit }: RichTextProps) {
  const [ydoc] = useState(() => openDoc(docOf(note)));
  const paper = useRef<HTMLDivElement>(null);
  const known = useRef(note.doc);
  const edit = useRef(onEdit);
  useLayoutEffect(() => {
    edit.current = onEdit;
  });

  const [editor, setEditor] = useState<Editor | null>(null);
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const made = new Editor({
      element: place.current,
      extensions: kit(ydoc, me),
      editorProps: { attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note' } },
    });
    setEditor(made);
    // A new note is there to write in. One that says something may only be there to read.
    if (made.isEmpty) made.view.focus();
    return () => {
      setEditor(null);
      made.destroy();
    };
  }, [ydoc, me]);

  useEffect(() => {
    const send = (_change: Uint8Array, origin: unknown) => {
      if (origin === OUTSIDE) return;
      known.current = saveDoc(ydoc);
      edit.current({ doc: known.current, ...describe(ydoc) });
    };
    ydoc.on('update', send);
    return () => ydoc.off('update', send);
  }, [ydoc]);

  // What others wrote. The line you are on stays where it is on the screen.
  useLayoutEffect(() => {
    if (!editor || !note.doc || note.doc === known.current) return;
    known.current = note.doc;
    const line = () => editor.view.coordsAtPos(editor.state.selection.head).top;
    const before = editor.isFocused ? line() : null;
    Y.applyUpdate(ydoc, toBytes(note.doc), OUTSIDE);
    if (before !== null) window.scrollBy(0, line() - before);
  }, [note.doc, ydoc, editor]);

  const isBlank = !note.text && (!editor || editor.isEmpty);
  return (
    <>
      {editor && <Toolbar editor={editor} />}
      <div ref={paper} className={members ? 'paper signed' : 'paper'}>
        {isBlank && <p aria-hidden="true">{placeholder}</p>}
        <div ref={place} className="page" />
        {members && editor && <Writers editor={editor} paper={paper} members={members} />}
      </div>
    </>
  );
}
