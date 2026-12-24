// Turns the code of a note into the place where it is kept and the key that unlocks it.
// The code itself never leaves the device, so a lost one cannot be looked up. Codes are
// short, though: whoever has a copy of the database could try them all. The many rounds
// make that slow, not impossible.

export interface Lock {
  id: string;
  key: CryptoKey;
  /** For marks that only someone with the code can work out. */
  marker: CryptoKey;
}

export interface Sealed {
  iv: Uint8Array;
  data: Uint8Array;
}

const ROUNDS = 250_000;
const bytes = (text: string) => new TextEncoder().encode(text);

export const hex = (buffer: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

export async function lockFor(code: string): Promise<Lock> {
  if (!crypto.subtle) throw new Error('Codes need a secure (https) address.');
  const base = await crypto.subtle.importKey('raw', bytes(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-512', salt: bytes('nava.note.1'), iterations: ROUNDS },
      base,
      512,
    ),
  );
  const key = await crypto.subtle.importKey('raw', bits.slice(32), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  const marker = await crypto.subtle.importKey(
    'raw',
    bits.slice(32),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return { id: hex(bits.slice(0, 32)), key, marker };
}

/** The same text gives the same mark, and the mark does not give away the text or the code. */
export const markOf = async (lock: Lock, text: string) =>
  hex(await crypto.subtle.sign('HMAC', lock.marker, bytes(text)));

export async function seal(lock: Lock, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock.key, bytes(JSON.stringify(value)));
  return { iv, data: new Uint8Array(data) };
}

export async function unseal(lock: Lock, sealed: Sealed): Promise<unknown> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(sealed.iv) },
    lock.key,
    new Uint8Array(sealed.data),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
