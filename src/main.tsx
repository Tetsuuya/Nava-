import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './index.css';
import { pages } from './pages/index.ts';
import type { PageName } from './pages/index.ts';

const name = document.body.dataset.page as PageName;
const Page = pages[name];
const root = document.getElementById('root')!;
const page = (
  <StrictMode>
    <Page />
  </StrictMode>
);

// Everywhere else there is a note to write in, so its editor is fetched right away.
if (name !== 'home') import('./components/RichText.tsx').catch(() => undefined);

// The front page is the same for everyone, so the built one only has to come to life. The
// others show their empty state until now, and what is on this device replaces it.
if (name === 'home' && root.firstElementChild) hydrateRoot(root, page);
else {
  root.inert = false;
  createRoot(root).render(page);
}
