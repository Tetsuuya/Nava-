import type { Editor } from '@tiptap/react';
import { useEditorState } from '@tiptap/react';
import { useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { COLOURS, FONTS, MARKERS, SIZES } from '../lib/rich.ts';

const LEVELS = { 1: 'Title', 2: 'Heading', 3: 'Small heading' } as const;
const SIDES = { left: 'Left', center: 'Middle', right: 'Right' };
const MOST = 5;

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path d={d} />
  </svg>
);

interface ToolProps {
  label: string;
  /** Left out for something that is done rather than turned on. */
  on?: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
  onPress(): void;
}

const Tool = ({ label, on, disabled, className, children, onPress }: ToolProps) => (
  <button
    type="button"
    className={className}
    aria-label={label}
    title={label}
    aria-pressed={on}
    disabled={disabled}
    onClick={onPress}
  >
    {children}
  </button>
);

interface MenuProps {
  label: string;
  className?: string;
  /** What is on the button. */
  face: ReactNode;
  children: ReactNode;
}

function Menu({ label, className = '', face, children }: MenuProps) {
  const id = useId();
  return (
    <>
      <button type="button" className={`opens ${className}`} aria-label={label} title={label} popoverTarget={id}>
        {face}
      </button>
      <div
        id={id}
        popover="auto"
        role="group"
        aria-label={label}
        className={`menu ${className}`}
        onBeforeToggle={(event) => {
          const menu = event.currentTarget;
          const button = menu.previousElementSibling!.getBoundingClientRect();
          menu.style.top = `${button.bottom + 6}px`;
          menu.style.left = `${Math.max(12, Math.min(button.left, document.documentElement.clientWidth - 272))}px`;
        }}
        onClick={(event) => {
          if ((event.target as Element).closest('button')) event.currentTarget.hidePopover();
        }}
      >
        {children}
      </div>
    </>
  );
}

/** Pick how big the new table is, by pressing its last cell. */
function NewTable({ onPick }: { onPick(rows: number, cols: number): void }) {
  const [[rows, cols], setSize] = useState([3, 3]);
  return (
    <>
      <p aria-hidden="true">
        New table: {cols} across, {rows} down
      </p>
      <div className="new-table">
        {Array.from({ length: MOST * MOST }, (_, i) => {
          const [down, across] = [Math.floor(i / MOST) + 1, (i % MOST) + 1];
          return (
            <button
              key={i}
              type="button"
              aria-label={`New table, ${across} across and ${down} down`}
              data-on={down <= rows && across <= cols}
              onPointerEnter={() => setSize([down, across])}
              onFocus={() => setSize([down, across])}
              onClick={() => onPick(down, across)}
            />
          );
        })}
      </div>
    </>
  );
}

/** With the keyboard the whole bar is one stop. The arrow keys go from button to button. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  const here = event.target as HTMLElement;
  if (!step) return;
  const group = here.closest('.menu') ?? event.currentTarget;
  const all = [...group.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(
    (button) => (button.closest('.menu') ?? event.currentTarget) === group,
  );
  event.preventDefault();
  all.at((all.indexOf(here as HTMLButtonElement) + step) % all.length)?.focus();
}

export function Toolbar({ editor }: { editor: Editor }) {
  const now = useEditorState({
    editor,
    selector: ({ editor }) => ({
      level: ([1, 2, 3] as const).find((level) => editor.isActive('heading', { level })),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      strike: editor.isActive('strike'),
      bullets: editor.isActive('bulletList'),
      numbers: editor.isActive('orderedList'),
      ticks: editor.isActive('taskList'),
      table: editor.isActive('table'),
      font: editor.getAttributes('font').value as string | undefined,
      size: editor.getAttributes('size').value as string | undefined,
      ink: editor.getAttributes('ink').value as string | undefined,
      marker: editor.getAttributes('marker').value as string | undefined,
      side: (editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph').side as string) ?? 'left',
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  const put = (mark: string, value?: string) =>
    value ? run().setMark(mark, { value }).run() : run().unsetMark(mark).run();

  /** One look out of a few, the first of which is "nothing special". */
  const choices = (mark: 'font' | 'size', normal: string, options: Record<string, string>) =>
    [['', normal], ...Object.entries(options)].map(([value, name]) => (
      <button
        key={value}
        type="button"
        aria-pressed={(now[mark] ?? '') === value}
        onClick={() => put(mark, value)}
      >
        <span {...{ [`data-${mark}`]: value }}>{name}</span>
      </button>
    ));
  const swatches = (mark: 'ink' | 'marker', none: string, options: Record<string, string>) => (
    <div className="swatches">
      {[['', none], ...Object.entries(options)].map(([value, name]) => (
        <Tool key={value} label={name} on={(now[mark] ?? '') === value} onPress={() => put(mark, value)}>
          <span {...{ [`data-${mark}`]: value }}>A</span>
        </Tool>
      ))}
    </div>
  );

  function newTable(rows: number, cols: number) {
    run()
      .insertTable({ rows, cols, withHeaderRow: true })
      // There has to be a line under it to go on writing.
      .command(({ tr, state }) => {
        if (tr.doc.lastChild?.type.name === 'table') tr.insert(tr.doc.content.size, state.schema.nodes.paragraph.create());
        return true;
      })
      .run();
  }

  return (
    <div
      className="tools"
      role="toolbar"
      aria-label="How it looks"
      onKeyDown={walk}
      // The cursor stays in the note, and on a phone the keyboard stays open.
      onMouseDown={(event) => event.preventDefault()}
    >
      <Menu
        label={`Kind of text: ${now.level ? LEVELS[now.level] : 'Normal'}`}
        className="kind"
        face={now.level ? LEVELS[now.level] : 'Normal'}
      >
        <button type="button" aria-pressed={!now.level} onClick={() => run().setParagraph().run()}>
          Normal
        </button>
        {([1, 2, 3] as const).map((level) => (
          <button
            key={level}
            type="button"
            data-level={level}
            aria-pressed={now.level === level}
            onClick={() => run().setHeading({ level }).run()}
          >
            {LEVELS[level]}
          </button>
        ))}
      </Menu>
      <Tool label="Bold" on={now.bold} className="b" onPress={() => run().toggleBold().run()}>
        B
      </Tool>
      <Tool label="Italic" on={now.italic} className="i" onPress={() => run().toggleItalic().run()}>
        I
      </Tool>
      <Tool label="Underline" on={now.underline} className="u" onPress={() => run().toggleUnderline().run()}>
        U
      </Tool>
      <Tool label="Cross out" on={now.strike} className="s" onPress={() => run().toggleStrike().run()}>
        S
      </Tool>
      <Menu label="Font and size" className="font" face="Aa">
        <p>Font</p>
        {choices('font', 'Normal', FONTS)}
        <p>Size</p>
        {choices('size', 'Normal', SIZES)}
      </Menu>
      <Menu
        label="Colour"
        className="colour"
        face={
          <span data-marker={now.marker}>
            <span data-ink={now.ink}>A</span>
          </span>
        }
      >
        <p>Letters</p>
        {swatches('ink', 'Dark blue', COLOURS)}
        <p>Marker</p>
        {swatches('marker', 'No marker', MARKERS)}
      </Menu>
      <Tool label="Bullet list" on={now.bullets} onPress={() => run().toggleBulletList().run()}>
        <Icon d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
      </Tool>
      <Tool label="Numbered list" on={now.numbers} onPress={() => run().toggleOrderedList().run()}>
        <Icon d="M10 6h10M10 12h10M10 18h10M3.5 5 5 4v5M3.5 15.5c.5-1.5 3-1 2.5.5L3.5 19H6.5" />
      </Tool>
      <Tool label="List to tick off" on={now.ticks} onPress={() => run().toggleTaskList().run()}>
        <Icon d="M12 6h8M12 17h8M3 6l2 2 4-4M3 17l2 2 4-4" />
      </Tool>
      <Menu
        label="Which side"
        className="side-menu"
        face={
          <Icon
            d={
              { center: 'M4 6h16M7 12h10M5 18h14', right: 'M4 6h16M10 12h10M7 18h13' }[now.side] ??
              'M4 6h16M4 12h10M4 18h13'
            }
          />
        }
      >
        {Object.entries(SIDES).map(([side, name]) => (
          <button
            key={side}
            type="button"
            aria-pressed={now.side === side}
            onClick={() => {
              const value = { side: side === 'left' ? null : side };
              run().updateAttributes('paragraph', value).updateAttributes('heading', value).run();
            }}
          >
            {name}
          </button>
        ))}
      </Menu>
      <Menu
        label={now.table ? 'Change this table' : 'Table'}
        className={now.table ? 'in-table' : ''}
        face={<Icon d="M4 5h16v14H4zM4 10h16M10 5v14" />}
      >
        {now.table ? (
          <>
            <button type="button" onClick={() => run().addRowAfter().run()}>
              Add a row below
            </button>
            <button type="button" onClick={() => run().addRowBefore().run()}>
              Add a row above
            </button>
            <button type="button" onClick={() => run().addColumnAfter().run()}>
              Add a column to the right
            </button>
            <button type="button" onClick={() => run().addColumnBefore().run()}>
              Add a column to the left
            </button>
            <button type="button" onClick={() => run().toggleHeaderRow().run()}>
              Top row stands out, or not
            </button>
            <button type="button" onClick={() => run().deleteRow().run()}>
              Delete this row
            </button>
            <button type="button" onClick={() => run().deleteColumn().run()}>
              Delete this column
            </button>
            <button type="button" onClick={() => run().deleteTable().run()}>
              Delete the table
            </button>
          </>
        ) : (
          <NewTable onPick={newTable} />
        )}
      </Menu>
      <Tool label="Undo" disabled={!now.canUndo} onPress={() => run().undo().run()}>
        <Icon d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3" />
      </Tool>
      <Tool label="Redo" disabled={!now.canRedo} onPress={() => run().redo().run()}>
        <Icon d="m16 5 4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h3" />
      </Tool>
    </div>
  );
}
