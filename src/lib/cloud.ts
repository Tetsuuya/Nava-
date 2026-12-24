// Everything that talks to Firebase. It is loaded only when someone uses a code, so that
// writing starts straight away.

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
  getDoc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore';
import type { DocumentData, DocumentReference } from 'firebase/firestore';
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

let signingIn: Promise<unknown> | null = null;

/** Gives this device an id, without the person having to do anything. */
async function ready() {
  // Firebase would wait for the internet to come back. The person has to hear about it now.
  if (!navigator.onLine) throw Object.assign(new Error('Offline'), { code: 'unavailable' });
  signingIn ??= auth
    .authStateReady()
    .then(async () => {
      if (!auth.currentUser) await signInAnonymously(auth);
    })
    .catch((error) => {
      signingIn = null;
      throw error;
    });
  await signingIn;
}

export async function forgetDevice() {
  signingIn = null;
  await signOut(auth);
}

/** The most that fits in one place in the database, and what the rules allow. */
const MOST_BYTES = 900_000;

const personAt = (id: string) => doc(db, 'people', id);
const myNoteAt = (person: string, id: string) => doc(db, 'people', person, 'notes', id);
const orgAt = (id: string) => doc(db, 'orgs', id);
const memberAt = (org: string, id: string) => doc(db, 'orgs', org, 'members', id);
const placeAt = (org: string, id: string) => doc(db, 'orgs', org, 'places', id);
const orgNoteAt = (org: string, id: string) => doc(db, 'orgs', org, 'notes', id);

function toData({ iv, data }: Sealed) {
  if (data.length > MOST_BYTES) throw Object.assign(new Error('Too long'), { code: 'too-long' });
  return { iv: Bytes.fromUint8Array(iv), data: Bytes.fromUint8Array(data), saved: serverTimestamp() };
}
const toSealed = (data: DocumentData): Sealed => ({
  iv: (data.iv as Bytes).toUint8Array(),
  data: (data.data as Bytes).toUint8Array(),
});

async function read(place: DocumentReference): Promise<Sealed | null> {
  await ready();
  // One hiccup of the connection is no reason to say that somebody is offline.
  const found = await getDoc(place).catch(() => getDoc(place));
  return found.exists() ? toSealed(found.data()) : null;
}

/** People and organizations share their codes, so one box can open both. */
async function add(place: DocumentReference, id: string, sealed: Sealed): Promise<boolean> {
  await ready();
  return runTransaction(db, async (transaction) => {
    const taken = await Promise.all([personAt(id), orgAt(id)].map((at) => transaction.get(at)));
    if (taken.some((at) => at.exists())) return false;
    transaction.set(place, toData(sealed));
    return true;
  });
}

type Change = (now: Sealed | null) => Promise<Sealed>;

/**
 * Changes a note without losing what another device saved in the meantime: `change` gets the
 * newest version, or null when there is none, and is asked again if that was overtaken.
 */
async function changeAt(place: DocumentReference, change: Change) {
  await ready();
  await runTransaction(db, async (transaction) => {
    const found = await transaction.get(place);
    transaction.set(place, toData(await change(found.exists() ? toSealed(found.data()) : null)));
  });
}

// ---- Your own notes ----

/** Somebody with a code. There is nothing in it, it only says that the code is taken. */
export const readPerson = (id: string) => read(personAt(id));
/** Resolves with false when somebody else, or an organization, happens to have the same code. */
export const addPerson = (id: string, sealed: Sealed) => add(personAt(id), id, sealed);

/** Tells about every note that was saved after `since`, and then about every change as it happens. */
export function watchMyNotes(
  person: string,
  since: number,
  onChange: (changes: { id: string; sealed: Sealed; saved: number }[]) => void,
  onError: (error: unknown) => void,
): () => void {
  return onSnapshot(
    query(collection(db, 'people', person, 'notes'), where('saved', '>', Timestamp.fromMillis(since))),
    (found) => {
      if (found.metadata.fromCache && found.empty) return;
      onChange(
        found
          .docChanges()
          .filter(({ type }) => type !== 'removed')
          .map(({ doc }) => ({
            id: doc.id,
            sealed: toSealed(doc.data()),
            saved: (doc.data().saved as Timestamp).toMillis(),
          })),
      );
    },
    onError,
  );
}

export const changeMyNote = (person: string, id: string, change: Change) => changeAt(myNoteAt(person, id), change);
export const removeMyNote = (person: string, id: string) => deleteDoc(myNoteAt(person, id));

/** Everything behind a code. The person goes first: after that nothing can be added any more. */
export async function removePerson(person: string) {
  await ready();
  await deleteDoc(personAt(person));
  const { docs } = await getDocs(collection(db, 'people', person, 'notes'));
  await Promise.all(docs.map(({ ref }) => deleteDoc(ref)));
}

// ---- Organizations ----

export const readOrg = (id: string) => read(orgAt(id));
export const addOrg = (id: string, sealed: Sealed) => add(orgAt(id), id, sealed);

/** Adds a person. When there is one already, nothing changes and that one is given back. */
export async function addMember(org: string, id: string, sealed: Sealed): Promise<Sealed | null> {
  await ready();
  return runTransaction(db, async (transaction) => {
    const found = await transaction.get(memberAt(org, id));
    if (found.exists()) return toSealed(found.data());
    transaction.set(memberAt(org, id), toData(sealed));
    return null;
  });
}

/** Tells about everything that is there, and then about every change as it happens. */
export function watchOrg(
  org: string,
  what: 'notes' | 'members' | 'places',
  most: number,
  onChange: (changes: { id: string; sealed: Sealed | null }[]) => void,
  onError: (error: unknown) => void,
): () => void {
  return onSnapshot(
    query(collection(db, 'orgs', org, what), limit(most)),
    (found) => {
      if (found.metadata.fromCache && found.empty) return;
      onChange(
        found.docChanges().map(({ type, doc }) => ({
          id: doc.id,
          sealed: type === 'removed' ? null : toSealed(doc.data()),
        })),
      );
    },
    onError,
  );
}

export const changeOrgNote = (org: string, id: string, change: Change) => changeAt(orgNoteAt(org, id), change);

export async function removeOrgNote(org: string, id: string) {
  await ready();
  await deleteDoc(orgNoteAt(org, id));
}

/** Says where somebody is, or with null that this is nobody's business any more. */
export async function putPlace(org: string, id: string, sealed: Sealed | null) {
  if (sealed) await setDoc(placeAt(org, id), toData(sealed));
  else await deleteDoc(placeAt(org, id));
}

/** Why something did not work, in words the person can act on. */
export function explain(error: unknown): string {
  const code = String((error as { code?: unknown })?.code ?? '');
  if (code === 'too-long') return 'This note is too long to save online. Split it into two notes.';
  if (/resource-exhausted|quota/.test(code)) {
    return 'Nava has been used so much today that its online part is full. What you wrote is safe on this device. Please try again tomorrow.';
  }
  if (!navigator.onLine || /unavailable|network|deadline/.test(code)) {
    return 'You’re offline. What you wrote is safe on this device.';
  }
  if (/permission-denied|operation-not-allowed|admin-restricted|configuration-not-found/.test(code)) {
    console.error('Nava: check the Firebase steps in README.md (rules and anonymous sign-in).', error);
    return 'Nava’s online part isn’t available right now. What you wrote is safe on this device.';
  }
  console.error(error);
  return 'That didn’t work. What you wrote is safe on this device. Please try again.';
}
