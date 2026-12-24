# Nava

Notes for class. Everyone writes their own. When you miss something, press **Missed it** and see
what the others wrote in that minute. Free, and nobody needs an account.

- **A class** has a code like `mango river 417`. It is open for 12 hours after it starts.
- **A note** can get its own code of four words. Whoever types those words opens that note, and only
  that note, on any phone or computer.
- A note without a code never leaves the device. A note with a code is encrypted on the device
  before it is saved. The code is the key, so a lost code cannot be looked up.
- Lines you share in a class can be read by anyone who has the class code, without your name.

## Before classes and codes work online

Two steps in the [Firebase console](https://console.firebase.google.com), project `nava-ed64b`.
**Keep this order.** Visitors get an anonymous sign-in, and under the old rules that might be enough
to read other people's old notes.

1. Firestore Database → Rules: replace what is there with [firestore.rules](firestore.rules), then
   press Publish.
2. Authentication → Sign-in method → Anonymous: turn it on.

Nobody notices this sign-in. It gives each device an id, so that people can change or take back
their own lines in a class, and nobody else's.

Writing notes works without any of this.

## Run it

```
npm install
npm run dev
```

This uses the real Firebase project. To try things without touching it, run a local copy of Firebase
next to it (needs Java 25 or newer), in two terminals:

```
npx firebase-tools emulators:start --project demo-nava
npm run dev:local
```

Checks: `npm test`, `npm run lint`, `npm run build`.

## What it costs

Firebase's free plan allows 50,000 reads a day. One person in a class uses about 600 an hour, so
that covers two or three one-hour classes of 30 people a day. After that, classes and codes stop
until the next day. Notes on people's own devices keep working.

## Where things are

| | |
|---|---|
| `src/App.tsx` | The screen, and what each button does |
| `src/components/` | The parts of the screen: your page, the room, the dialogs |
| `src/useRoom.ts` | Being in a class: sharing lines, counting, asking what others wrote |
| `src/lib/store.ts` | Notes on the device |
| `src/lib/sync.ts` | Notes with a code: saving, opening, and two people writing at once |
| `src/lib/cloud.ts` | Everything that talks to Firebase |
| `old/` | The previous version, with accounts. Nothing uses it any more |
