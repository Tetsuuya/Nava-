import { Extension, Mark } from '@tiptap/core';
import { Collaboration, isChangeOrigin } from '@tiptap/extension-collaboration';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import type { Doc } from 'yjs';
import { FIELD } from './doc.ts';

// Everything a note can hold. Looks are kept by name ("red"), never as CSS: a note can come
// from anybody with the code, and the names keep every note readable and in Nava's style.

export const FONTS = { hand: 'Handwriting', book: 'Book', type: 'Typewriter', fat: 'Bubbly' };
export const SIZES = { small: 'Small', large: 'Large', huge: 'Huge' };
export const COLOURS = { red: 'Red', orange: 'Orange', green: 'Green', blue: 'Blue', purple: 'Purple', pink: 'Pink' };
export const MARKERS = { yellow: 'Yellow', green: 'Green', blue: 'Blue', pink: 'Pink' };
const SIDES = ['center', 'right'];

const choice = (name: string, options: Record<string, string>) =>
  Mark.create({
    name,
    addAttributes: () => ({
      value: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`),
        renderHTML: ({ value }: { value?: string }) =>
          value && Object.hasOwn(options, value) ? { [`data-${name}`]: value } : {},
      },
    }),
    parseHTML: () => [{ tag: `span[data-${name}]` }],
    renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
  });

const Side = Extension.create({
  name: 'side',
  addGlobalAttributes: () => [
    {
      types: ['paragraph', 'heading'],
      attributes: {
        side: {
          default: null,
          parseHTML: (el: HTMLElement) => {
            const side = el.dataset.side ?? el.style.textAlign;
            return SIDES.includes(side) ? side : null;
          },
          renderHTML: ({ side }: { side?: string }) => (side && SIDES.includes(side) ? { 'data-side': side } : {}),
        },
      },
    },
  ],
});

/**
 * Tables repair themselves when two people change one at the same time. If every device did
 * that the moment it hears from the others, they would all add the same cell, and then have
 * to repair that. So it waits until somebody here changes something.
 */
const SharedTable = Table.extend({
  addProseMirrorPlugins() {
    return (this.parent?.() ?? []).map((plugin) => {
      const repair = plugin.spec.appendTransaction;
      if (!repair) return plugin;
      return new Plugin({
        ...plugin.spec,
        appendTransaction: (changes, before, after) =>
          changes.some(isChangeOrigin) ? null : repair.call(plugin, changes, before, after),
      });
    });
  },
});

/** Pressing the empty space under a table or a list gives you a new line there. */
const Below = Extension.create({
  name: 'below',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleClick(view, _at, event) {
          const last = view.dom.lastElementChild;
          const { doc, schema, tr } = view.state;
          if (!last || event.clientY <= last.getBoundingClientRect().bottom) return false;
          if (doc.lastChild?.type === schema.nodes.paragraph) return false;
          const added = tr.insert(doc.content.size, schema.nodes.paragraph.create());
          view.dispatch(added.setSelection(TextSelection.atEnd(added.doc)).scrollIntoView());
          return true;
        },
      },
    }),
  ],
});

interface Stretch {
  from: number;
  to: number;
}

/** Signs everything you write with your id, so that the others can see it was you. */
const Signed = Mark.create<{ me: string }>({
  name: 'by',
  addOptions: () => ({ me: '' }),
  addAttributes: () => ({ id: { default: null, rendered: false } }),
  renderHTML: () => ['span', 0],

  addProseMirrorPlugins() {
    const { type } = this;
    const { me } = this.options;
    const key = new PluginKey<Stretch[]>('by');
    let view: EditorView | undefined;
    // Touching a word that a phone's keyboard is still putting together would write it
    // twice. So what is new is remembered, and signed once the word is done.
    return [
      new Plugin<Stretch[]>({
        key,
        view(made) {
          view = made;
          return {};
        },
        state: {
          init: () => [],
          apply(tr, unsigned) {
            if (tr.getMeta(key)) return [];
            if (!tr.docChanged) return unsigned;
            const out = unsigned.map(({ from, to }) => ({
              from: tr.mapping.map(from, -1),
              to: tr.mapping.map(to, 1),
            }));
            // What comes from others, or back from an undo, is signed. Moving words is not writing.
            if (!isChangeOrigin(tr) && tr.getMeta('uiEvent') !== 'drop') {
              tr.steps.forEach((step, i) => {
                const rest = tr.mapping.slice(i + 1);
                step.getMap().forEach((_from, _to, from, to) => {
                  if (to > from) out.push({ from: rest.map(from, -1), to: rest.map(to, 1) });
                });
              });
            }
            return out.filter(({ from, to }) => to > from);
          },
        },
        appendTransaction(_changes, _before, state) {
          const unsigned = key.getState(state)!;
          if (!unsigned.length || view?.composing) return null;
          const tr = state.tr.setMeta(key, true);
          for (const { from, to } of unsigned) tr.addMark(from, to, type.create({ id: me }));
          return tr.setStoredMarks(state.storedMarks);
        },
        props: {
          handleDOMEvents: {
            compositionend(composed) {
              setTimeout(() => {
                if (!composed.isDestroyed && !composed.composing) composed.dispatch(composed.state.tr);
              }, 60);
              return false;
            },
          },
        },
      }),
    ];
  },
});

/** `me` is who you are in an organization. In your own notes there is nobody to tell apart. */
export const kit = (document: Doc, me?: string) => [
  StarterKit.configure({
    // Undo comes with Collaboration: it takes back only what you did yourself.
    undoRedo: false,
    // It would add a line on every device that opens the note.
    trailingNode: false,
    code: false,
    codeBlock: false,
    blockquote: false,
    horizontalRule: false,
    heading: { levels: [1, 2, 3] },
    link: { defaultProtocol: 'https' },
    dropcursor: { color: '#d8330f', width: 3 },
  }),
  Collaboration.configure({ document, field: FIELD }),
  choice('font', FONTS),
  choice('size', SIZES),
  choice('ink', COLOURS),
  choice('marker', MARKERS),
  Side,
  TaskList,
  TaskItem.configure({ nested: true }),
  SharedTable.configure({ resizable: true, cellMinWidth: 90 }),
  TableRow,
  TableHeader,
  TableCell,
  Below,
  ...(me ? [Signed.configure({ me })] : []),
];
