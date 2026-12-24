# Nava

Notes with a number instead of an account. Free, for everyone.

- **My notes** (`/note/`): your own notes, on your own device. One code of 8 numbers belongs to
  you, and opens all of them on any phone or computer. Changes arrive on your other devices live.
- **Organization** (`/org/`): one code for a whole group. Everyone who joins sees all its notes, adds
  new ones, and writes in them together, live. Names and faces stand next to what people wrote.

In an organization you give a name and a PIN of 4 numbers. The device remembers you. On another
device, the same name and PIN make you yourself again. There is no way to recover a forgotten PIN,
and nobody can delete an organization or remove a person from it.

An organization also has a small map, under the list of notes. People are on it only after they press share, for 15 minutes, 1 hour or
8 hours, and they can stop at any time. A web page only knows where a phone is while it is open, so
after that the others see the last place for up to an hour. The map itself comes from
[OpenFreeMap](https://openfreemap.org): free, no key, no promises that it is always there. It sees which
part of the world somebody looks at, not who is there.

## Before codes work online

Two steps in the [Firebase console](https://console.firebase.google.com), project `nava-ed64b`.
**Keep this order.** Visitors get an anonymous sign-in, and under the old rules that might be enough
to read other people's old notes.

1. Firestore Database → Rules: replace what is there with [firestore.rules](firestore.rules), then
   press Publish. Do this again whenever that file changes.
2. Authentication → Sign-in method → Anonymous: turn it on.

Nobody notices this sign-in. Without a code your own notes work without any of this.

## Run it

```
npm install
npm run dev
```

This uses the real Firebase project. To try things without touching it, run a local copy of Firebase
next to it (needs Java 21 or newer), in two terminals:

```
npx firebase-tools emulators:start --project demo-nava
npm run dev:local
```

Checks: `npm test`, `npm run lint`, `npm run build`. The build writes three static pages to `dist/`,
with their contents already in the HTML.

## How safe it is

Notes are encrypted on the device before they are sent, with a key made from the code. But 8 numbers
are short: whoever has the code can read, change and delete everything behind it, and someone with a
copy of the database could try all codes. A PIN keeps people from using each other's names by
accident or as a joke, no more than that. Nava is not the place for passwords or secrets.

The same goes for the map: everyone who has the code sees the people who share where they are. Places are
encrypted like notes, only the last one is kept, and it is deleted when somebody stops sharing.

## What it costs

Firebase's free plan allows 50,000 reads and 20,000 writes a day. In an organization:

- Your own notes: opening Nava reads only what changed since last time. A new device reads all of them once.
- Opening it reads every note and every name once: 40 notes and 30 people are about 70 reads.
- Somebody writing without a break saves every 5 seconds, or every 1.5 seconds while others write
  too. Each save is 1 write and 1 read, and 1 more read for everyone who has the organization open.

- Somebody who shares where they are and moves saves every 30 seconds: 1 write, and 1 read for everyone who
  has the map open. Ten people walking around with the map open use about 12,000 reads an hour.

So ten people who write together all the time can use up a day's reads in about ten minutes. Normal
use, with a few lines now and then, goes much further. When it is used up, codes and organizations
stop until the next day, and notes on people's own devices keep working. For a busy group, plan for
Firebase's paid plan.

## Where things are

| | |
|---|---|
| `index.html`, `note/`, `org/` | The three pages |
| `src/pages/` | What is on each page |
| `src/components/` | The note itself, lists, dialogs, faces and the front page's animation |
| `src/lib/store.ts` | Your own notes on the device |
| `src/lib/sync.ts` | Your code, and your own notes on all your devices |
| `src/lib/org.ts` | Organizations: live updates, saving, who you are |
| `src/lib/doc.ts` | What is written in a note, as a Yjs document that several people can change at once |
| `src/lib/place.ts`, `src/components/OrgMap.tsx` | The map of an organization, and sharing where you are |
| `src/lib/share.ts` | Sending a code or a note with WhatsApp, Telegram, email or the phone's share menu |
| `src/lib/merge.ts` | Putting two versions of a note together |
| `src/lib/rich.ts` | What a note can hold: headings, tables, colours, and who wrote which words (Tiptap) |
| `src/lib/cloud.ts` | Everything that talks to Firebase |
| `scripts/prerender.js` | The last step of the build: writes the pages into the HTML |
| `old/` | The previous version, with accounts. Nothing uses it any more |
