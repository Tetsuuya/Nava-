import { renderToString } from 'react-dom/server';
import { pages } from './pages/index.ts';
import type { PageName } from './pages/index.ts';

/** Used by scripts/prerender.js while building. Never sent to a browser. */
export function render(name: PageName): string {
  const Page = pages[name];
  return renderToString(<Page />);
}
