// The last step of `npm run build`: writes what each page looks like, before anyone has
// written anything, into its HTML file. So a page is there before its script has loaded.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const nothing = () => {};

// As much of a browser as the pages ask for while they load: an empty one.
const browser = {
  document: { addEventListener: nothing, visibilityState: 'visible' },
  window: { addEventListener: nothing },
  location: { hash: '', pathname: '/' },
  localStorage: {},
};
for (const [name, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, name, { value, configurable: true });
}

const { render } = await import(pathToFileURL(at('dist/.server/prerender.js')));

const pages = { home: 'index.html', note: 'note/index.html', org: 'org/index.html' };
for (const [name, file] of Object.entries(pages)) {
  const path = at(`dist/${file}`);
  const html = readFileSync(path, 'utf8');
  const empty = '<div id="root"></div>';
  if (!html.includes(empty)) throw new Error(`${file} has no place for the page.`);
  // Nothing typed before the script runs would be kept, so it cannot be typed in yet.
  const root = name === 'home' ? '<div id="root">' : '<div id="root" inert>';
  writeFileSync(path, html.replace(empty, () => `${root}${render(name)}</div>`));
  console.log(`prerendered ${file}`);
}

rmSync(at('dist/.server'), { recursive: true });
process.exit(0);
