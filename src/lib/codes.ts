const DIGITS = 8;

/** The parts of Nava. Each one is a page of its own. */
export type Place = 'note' | 'org';

export const pageOf = (place: Place) => `${import.meta.env.BASE_URL}${place}/`;

/** Fair random digits (a remainder of a whole byte would favour the small ones). */
export function newCode(): string {
  let out = '';
  while (out.length < DIGITS) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < 250) out += byte % 10;
  }
  return out;
}

/** Accepts spaces and dashes anywhere, and a pasted link. */
export function readCode(input: string): string | null {
  const link = input.match(/[?&#]c=([^&#\s]+)/);
  const code = (link ? link[1] : input).normalize('NFKC').replace(/[\s.\-–—]+/g, '');
  return /^[0-9]+$/.test(code) && code.length === DIGITS ? code : null;
}

/** In two groups, the way people read numbers out: 4827 1936. */
export const spoken = (code: string) => `${code.slice(0, DIGITS / 2)} ${code.slice(DIGITS / 2)}`;

/** What comes after a # is not sent to the server, so the code stays out of its logs. */
export const linkTo = (place: Place, code: string) => `${location.origin}${pageOf(place)}#c=${code}`;
