import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works at a subpath (GitHub Pages /handsign/)
  // as well as at the domain root.
  base: '/handsign/',
  server: {
    host: true,
    allowedHosts: true,
  },
  preview: {
    host: true,
    allowedHosts: true,
  },
});
