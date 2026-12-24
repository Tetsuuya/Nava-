// Where people are, for the map of an organization. Nobody is on it until they say so
// themselves, for a time they choose. Only the last place is kept, never the way there.

export interface Where {
  lat: number;
  lng: number;
  /** In metres: how far off this can be. */
  accuracy: number;
  at: number;
  /** When it stops by itself. */
  until: number;
}
export interface Person extends Where {
  id: string;
}

const MINUTE = 60_000;
/** Every send costs a write, and a read for everyone who looks at the map. */
const SEND_GAP = 30_000;
const STILL_HERE = 2 * MINUTE;
const MOVED = 20;
/** Somebody who closed the page stays where they were seen last, but not for long. */
const FORGET = 60 * MINUTE;
const LOOK = 5_000;

const NOT_FOUND = 'Looking for where you are. It works best outside or near a window.';
const NOT_SENT = 'Couldn’t send where you are. It tries again by itself.';

const isNumber = (value: unknown, most: number): value is number =>
  typeof value === 'number' && Math.abs(value) <= most;

/** Anyone with the code can write here, so nothing about the shape is taken for granted. */
export function readWhere(value: unknown): Where | null {
  const { lat, lng, accuracy, at, until } = (value ?? {}) as Record<string, unknown>;
  if (!isNumber(lat, 90) || !isNumber(lng, 180) || !isNumber(at, 1e15) || !isNumber(until, 1e15)) return null;
  return { lat, lng, at, until, accuracy: isNumber(accuracy, 1e8) ? Math.abs(accuracy) : 0 };
}
export const isOver = ({ at, until }: Where, now = Date.now()) => now >= until || now - at > FORGET;

/** In metres, in a straight line. */
export function distance(a: Pick<Where, 'lat' | 'lng'>, b: Pick<Where, 'lat' | 'lng'>): number {
  const angle = Math.PI / 180;
  const half = (from: number, to: number) => Math.sin(((to - from) * angle) / 2) ** 2;
  const across = Math.cos(a.lat * angle) * Math.cos(b.lat * angle) * half(a.lng, b.lng);
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(half(a.lat, b.lat) + across)));
}
export function inWords(metres: number): string {
  if (metres < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `${metres < 10_000 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000)} km`;
}
export function ago(at: number, now = Date.now()): string {
  const minutes = Math.floor((now - at) / MINUTE);
  return minutes < 3 ? 'now' : `${minutes} minutes ago`;
}

// ---- Sharing where you are ----

export interface SharingState {
  until: number | null;
  here: Where | null;
  problem: string;
}
export interface Sharing {
  state(): SharingState;
  subscribe(listener: () => void): () => void;
  start(minutes: number): void;
  /** Resolves when nobody can see it any more. */
  stop(): Promise<void>;
  /** The page is closing. On this device it goes on when the organization is opened again. */
  close(): void;
}

const SHARES = 'nava.share.';
export const forgetShares = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith(SHARES))
    .forEach((key) => localStorage.removeItem(key));

/** `put` makes a place visible to everyone, or takes it away. */
export function createSharing(code: string, put: (where: Where | null) => Promise<void>): Sharing {
  const key = SHARES + code;
  const listeners = new Set<() => void>();
  let state: SharingState = { until: null, here: null, problem: '' };
  let watching: number | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let sent: Where | null = null;

  function tell(change: Partial<SharingState>) {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }
  function keep(until: number | null) {
    try {
      if (until) localStorage.setItem(key, String(until));
      else localStorage.removeItem(key);
    } catch {
      // Then it does not go on after a reload.
    }
  }
  function rest() {
    if (watching !== undefined) navigator.geolocation.clearWatch(watching);
    clearInterval(timer);
    watching = timer = undefined;
    sent = null;
  }

  function send() {
    const { here, until } = state;
    if (!here || !until) return;
    const now = Date.now();
    const since = now - (sent?.at ?? 0);
    const isNews = !sent || sent.until !== until || distance(sent, here) > MOVED;
    if (sent && sent.until === until && since < (isNews ? SEND_GAP : STILL_HERE)) return;
    // Phones say nothing for as long as you stay in one place, so the time is now.
    const where = { ...here, at: now, until };
    sent = where;
    put(where).then(
      () => state.problem === NOT_SENT && tell({ problem: '' }),
      (error) => {
        console.error(error);
        if (sent !== where) return;
        sent = null;
        tell({ problem: NOT_SENT });
      },
    );
  }

  function begin(until: number) {
    tell({ until, problem: '' });
    if (watching !== undefined) {
      send();
      return;
    }
    if (!('geolocation' in navigator)) {
      tell({ until: null, problem: 'This browser can’t tell where you are.' });
      return;
    }
    watching = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (!state.until) return;
        const here = {
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy,
          at: Date.now(),
          until: state.until,
        };
        tell({ here, problem: state.problem === NOT_FOUND ? '' : state.problem });
        send();
      },
      (error) => {
        if (error.code !== error.PERMISSION_DENIED) {
          tell({ problem: NOT_FOUND });
          return;
        }
        void stop();
        tell({ problem: 'Your browser didn’t allow it. Allow “Location” for this page, then try again.' });
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    timer = setInterval(() => {
      if (state.until && Date.now() >= state.until) void stop();
      else if (state.problem !== NOT_FOUND) send();
    }, LOOK);
  }

  async function stop() {
    rest();
    keep(null);
    tell({ until: null, here: null, problem: '' });
    await put(null).catch(console.error);
  }

  // Stopped in another tab.
  const elsewhere = (event: StorageEvent) => {
    if (event.key === key && !event.newValue && state.until) void stop();
  };
  window.addEventListener('storage', elsewhere);

  try {
    const until = Number(localStorage.getItem(key));
    if (until > Date.now()) begin(until);
    else if (until) void stop();
  } catch {
    // Nothing that can be read.
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start(minutes) {
      const until = Date.now() + minutes * MINUTE;
      keep(until);
      begin(until);
    },
    stop,
    close() {
      rest();
      window.removeEventListener('storage', elsewhere);
    },
  };
}
