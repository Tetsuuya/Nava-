// Everything that talks to Firebase. It is loaded only when someone opens a class
// or asks for a code, so that writing starts straight away.

import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  inMemoryPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  signInAnonymously,
  signOut,
} from 'firebase/auth';
import {
  Bytes,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getCount,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore/lite';
import type { DocumentData } from 'firebase/firestore/lite';
import { newClassCode } from './codes.ts';
import { MINUTE } from './note.ts';
import type { Room, Said } from './room.ts';
import { hex } from './secret.ts';
import type { Sealed } from './secret.ts';

// `npm run dev:local` uses the emulators and never touches the real project.
const local = import.meta.env.VITE_EMULATOR === 'true';

const app = initializeApp({
  apiKey: 'AIzaSyCfcdSVTP7Mu7CAZlDAAe04glVvv9IAcgc',
  authDomain: 'nava-ed64b.firebaseapp.com',
  projectId: local ? 'demo-nava' : 'nava-ed64b',
  storageBucket: 'nava-ed64b.firebasestorage.app',
  messagingSenderId: '19804904138',
  appId: '1:19804904138:web:0452c21e699c117e7e3233',
});
const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
});
const db = getFirestore(app);
if (local) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

let signingIn: Promise<string> | null = null;

/** Gives this device an id, without the person having to do anything. */
function me(): Promise<string> {
  signingIn ??= (async () => {
    await auth.authStateReady();
    return (auth.currentUser ?? (await signInAnonymously(auth)).user).uid;
  })().catch((error) => {
    signingIn = null;
    throw error;
  });
  return signingIn;
}

export async function forgetDevice() {
  signingIn = null;
  await signOut(auth);
}

// ---- Classes ----

export interface FoundClass {
  code: string;
  title: string;
  startedAt: number;
}

export async function findClass(code: string): Promise<FoundClass | null> {
  await me();
  const found = await getDoc(doc(db, 'classes', code));
  if (!found.exists()) return null;
  const { title, startedAt } = found.data();
  return { code, title: String(title), startedAt: (startedAt as Timestamp).toMillis() };
}

export async function startClass(title: string): Promise<FoundClass> {
  await me();
  for (let tries = 0; ; tries++) {
    const code = newClassCode();
    try {
      await setDoc(doc(db, 'classes', code), { title, startedAt: serverTimestamp() });
    } catch (error) {
      // An existing class cannot be overwritten, so this may only be a used code.
      if (tries < 3 && (await findClass(code).catch(() => null))) continue;
      throw error;
    }
    const made = await findClass(code);
    if (made) return made;
  }
}

/** Lines come from at most this many people at a time. More would mostly be repeats. */
const MOST_PEOPLE = 25;

/** With `live` off you can still read what the class wrote, but not add to it. */
export async function enterClass(code: string, live: boolean): Promise<Room> {
  const uid = await me();
  const id = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${uid}|${code}`)));
  const people = collection(db, 'classes', code, 'people');
  const lines = collection(db, 'classes', code, 'lines');

  let ahead = 0;
  if (live) {
    const mine = doc(people, id);
    const before = Date.now();
    await setDoc(mine, { joined: serverTimestamp() });
    const middle = (before + Date.now()) / 2;
    const joined = (await getDoc(mine)).data()?.joined as Timestamp | undefined;
    if (joined) ahead = joined.toMillis() - middle;
  }

  return {
    every: MINUTE / 2,
    now: () => Date.now() + ahead,
    people: async () => (await getCount(people)).data().count,
    post: async (minute, text) => {
      const line = doc(lines, `${id}_${minute}`);
      if (text.length) await setDoc(line, { m: minute, t: text });
      else await deleteDoc(line);
    },
    counts: (minutes) =>
      Promise.all(
        minutes.map(async (m) => (await getCount(query(lines, where('m', '==', m)))).data().count),
      ),
    said: async (minutes) => {
      const found = await getDocs(query(lines, where('m', 'in', minutes), limit(MOST_PEOPLE)));
      return found.docs.flatMap((line): Said[] => {
        const [who] = line.id.split('_');
        const text: unknown[] = Array.isArray(line.data().t) ? line.data().t : [];
        if (who === id) return [];
        return text
          .filter((t) => typeof t === 'string')
          .map((t, i) => ({ id: `${line.id}_${i}`, who, text: t }));
      });
    },
  };
}

// ---- Notes that have a code ----

/** The most that fits in one place in the database, and what the rules allow. */
const MOST_BYTES = 900_000;

const noteAt = (id: string) => doc(db, 'saved', id);

function toData({ iv, data }: Sealed) {
  if (data.length > MOST_BYTES) throw Object.assign(new Error('Too long'), { code: 'too-long' });
  return { iv: Bytes.fromUint8Array(iv), data: Bytes.fromUint8Array(data), saved: serverTimestamp() };
}
const toSealed = (data: DocumentData): Sealed => ({
  iv: (data.iv as Bytes).toUint8Array(),
  data: (data.data as Bytes).toUint8Array(),
});

export async function readNote(id: string): Promise<Sealed | null> {
  await me();
  const found = await getDoc(noteAt(id));
  return found.exists() ? toSealed(found.data()) : null;
}

export async function saveNote(id: string, sealed: Sealed) {
  await me();
  await setDoc(noteAt(id), toData(sealed));
}

/**
 * Changes a saved note without losing what another device saved in the meantime: `change`
 * gets the newest version, and is asked again if that was overtaken. When it returns null
 * nothing is written. Resolves with false when the note is no longer there.
 */
export async function changeNote(
  id: string,
  change: (now: Sealed) => Promise<Sealed | null>,
): Promise<boolean> {
  await me();
  return runTransaction(db, async (transaction) => {
    const found = await transaction.get(noteAt(id));
    if (!found.exists()) return false;
    const next = await change(toSealed(found.data()));
    if (next) transaction.set(noteAt(id), toData(next));
    return true;
  });
}

export async function removeNote(id: string) {
  await me();
  await deleteDoc(noteAt(id));
}

/** Why something did not work, in words the person can act on. */
export function explain(error: unknown): string {
  const code = String((error as { code?: unknown })?.code ?? '');
  if (code === 'too-long') return 'This note is too long for a code. Split it into two notes.';
  if (/resource-exhausted|quota/.test(code)) {
    return 'Nava has been used so much today that its online part is full. Your notes are safe on this device. Please try again tomorrow.';
  }
  if (!navigator.onLine || /unavailable|network|deadline/.test(code)) {
    return "You're offline. Your notes are safe on this device.";
  }
  if (/permission-denied|operation-not-allowed|admin-restricted|configuration-not-found/.test(code)) {
    console.error('Nava: check the Firebase steps in README.md (rules and anonymous sign-in).', error);
    return "Nava's online part isn't available right now. Your notes are safe on this device.";
  }
  console.error(error);
  return 'That didn’t work. Your notes are safe on this device. Please try again.';
}
