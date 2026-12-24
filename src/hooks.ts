import { useCallback, useEffect, useState } from 'react';
import type { Attempt } from './lib/attempt.ts';

const TOAST_LASTS = 8_000;

export interface ToastState {
  text: string;
  undo?: () => void;
}

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_LASTS);
    return () => clearTimeout(timer);
  }, [toast]);
  return [toast, setToast] as const;
}

/** Runs one thing at a time, and remembers what went wrong. */
export function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = async (action: Attempt) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setProblem(await action());
    setBusy(false);
  };
  return { busy, problem, attempt };
}

export type View = 'list' | 'note';

/**
 * A phone shows the list or the note, never both. The phone's own back button goes from
 * the note to the list. A wide screen shows both, and there this changes nothing.
 */
export function useView(first: View) {
  const [view, setView] = useState<View>(first);
  useEffect(() => {
    const back = () => setView(history.state?.view ?? first);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [first]);

  const show = useCallback(
    (next: View) => {
      if (next === view) return;
      if (matchMedia('(max-width: 900px)').matches) {
        if (next === 'note') history.pushState({ view: 'note', pushed: true }, '');
        else if (history.state?.pushed) return history.back();
        else history.replaceState({ view: 'list' }, '');
      }
      setView(next);
      window.scrollTo(0, 0);
    },
    [view],
  );
  return [view, show] as const;
}
