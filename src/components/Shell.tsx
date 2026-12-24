import type { ReactNode } from 'react';
import type { ToastState } from '../hooks.ts';
import { pageOf } from '../lib/codes.ts';
import type { Place } from '../lib/codes.ts';
import Logo from './Logo/logo.tsx';

/** The same on every page. These are real links: every page starts fresh. */
export function Top({ place, children }: { place?: Place; children?: ReactNode }) {
  return (
    <header className="top">
      <a className="home" href={import.meta.env.BASE_URL} aria-label="Nava, start page">
        <Logo variant="mark" />
      </a>
      <nav aria-label="Main">
        <a href={pageOf('note')} aria-current={place === 'note' ? 'page' : undefined}>
          My notes
        </a>
        <a href={pageOf('org')} aria-current={place === 'org' ? 'page' : undefined}>
          Organization
        </a>
      </nav>
      {children}
    </header>
  );
}

export function Toast({ toast, onClose }: { toast: ToastState | null; onClose(): void }) {
  return (
    <div className="toast" role="status" hidden={!toast}>
      {toast && (
        <>
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                onClose();
                toast.undo?.();
              }}
            >
              Undo
            </button>
          )}
          <button type="button" onClick={onClose}>
            Close
          </button>
        </>
      )}
    </div>
  );
}

/** Something that is not there, or not there yet. */
export const Message = ({ children }: { children: ReactNode }) => (
  <div className="message" role="status">
    {children}
  </div>
);
