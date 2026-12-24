import * as Y from 'yjs';

// What is written in a note: headings, bold words, tables. It is kept as a Yjs document,
// which is made for several people changing the same thing at the same time. Two versions
// of a note always go together, in any order, and everyone ends up with the same one.
// Here it is a string, so that it can be stored and sealed like everything else.

/** The name the editor looks for inside the document. */
export const FIELD = 'default';

/** What the rest of the app needs to know about it. */
export interface Said {
  /** The words, without how they look. For lists, searching, copying. */
  text: string;
  /** In an organization: the ids of everyone who wrote some of it. */
  by: string[];
}

function toString(bytes: Uint8Array): string {
  let out = '';
  // In pieces, because a function cannot take a whole long note as its arguments.
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(out);
}
export const toBytes = (doc: string) => Uint8Array.from(atob(doc), (letter) => letter.charCodeAt(0));

export function openDoc(...docs: string[]): Y.Doc {
  const open = new Y.Doc();
  for (const doc of docs) if (doc) Y.applyUpdate(open, toBytes(doc));
  return open;
}
export const saveDoc = (open: Y.Doc) => toString(Y.encodeStateAsUpdate(open));

/** Everything from both. Something deleted in one of them stays deleted. */
export const mergeDocs = (a: string, b: string) => (a === b ? a : saveDoc(openDoc(a, b)));
export const sameDoc = (a: string, b: string) =>
  a === b || Y.equalSnapshots(Y.snapshot(openDoc(a)), Y.snapshot(openDoc(b)));

const isElement = (node: unknown): node is Y.XmlElement => node instanceof Y.XmlElement;

/** The words of a document, and who wrote them. */
export function describe(open: Y.Doc): Said {
  const by = new Set<string>();

  /** The words in one paragraph, heading or link. */
  function words(node: Y.XmlElement): string {
    return node
      .toArray()
      .map((child) => {
        if (!(child instanceof Y.XmlText)) return '\n';
        return (child.toDelta() as { insert: unknown; attributes?: { by?: { id?: unknown } } }[])
          .map(({ insert, attributes }) => {
            if (typeof insert !== 'string') return '';
            if (typeof attributes?.by?.id === 'string' && insert.trim()) by.add(attributes.by.id);
            return insert;
          })
          .join('');
      })
      .join('');
  }

  function lines(node: Y.XmlElement | Y.XmlFragment): string[] {
    const children = node.toArray().filter(isElement);
    return children.flatMap((child, i) => {
      switch (child.nodeName) {
        case 'bulletList':
        case 'orderedList':
        case 'taskList':
          return lines(child);
        case 'listItem':
        case 'taskItem': {
          const isDone = (child.getAttribute('checked') as unknown) === true;
          const isNumbered = isElement(node) && node.nodeName === 'orderedList';
          const mark = child.nodeName === 'taskItem' ? (isDone ? '[x] ' : '[ ] ') : isNumbered ? `${i + 1}. ` : '- ';
          return lines(child).map((line, at) => (at ? '  ' : mark) + line);
        }
        case 'table':
          return lines(child);
        case 'tableRow':
          return [`| ${child.toArray().filter(isElement).map((cell) => lines(cell).join(' ')).join(' | ')} |`];
        default:
          return words(child).split('\n');
      }
    });
  }

  return { text: lines(open.getXmlFragment(FIELD)).join('\n'), by: [...by] };
}

/**
 * A document from plain text: notes from before there was formatting. It comes out exactly
 * the same on every device, or the same note would be there twice after putting two together.
 */
export function fromText(text: string, by: string[][] = []): string {
  if (!text) return '';
  const open = new Y.Doc();
  let number = 7;
  for (const letter of text) number = (Math.imul(number, 31) + letter.codePointAt(0)!) >>> 0;
  open.clientID = number;
  const paragraphs = text.split('\n').map((line, i) => {
    const paragraph = new Y.XmlElement('paragraph');
    const id = by[i]?.at(-1);
    if (line) {
      const words = new Y.XmlText();
      words.insert(0, line, id ? { by: { id } } : {});
      paragraph.insert(0, [words]);
    }
    return paragraph;
  });
  open.getXmlFragment(FIELD).insert(0, paragraphs);
  return saveDoc(open);
}
