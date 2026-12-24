import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Three separate pages. `npm run build` also writes their contents into the HTML,
// see scripts/prerender.js.
export default defineConfig(({ isSsrBuild }) => ({
  appType: 'mpa',
  plugins: [react(), tailwindcss()],
  // Found too late otherwise, and then the page reloads the first time a code is used.
  optimizeDeps: { include: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'maplibre-gl'] },
  build: isSsrBuild
    ? { copyPublicDir: false }
    : { rollupOptions: { input: ['index.html', 'note/index.html', 'org/index.html'] } },
}));
