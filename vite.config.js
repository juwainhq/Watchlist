import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  // GitHub Pages hosts this repository under /Watchlist/. The Node server
  // serves the full app from /, so its build uses the normal production mode.
  base: mode === 'pages' ? '/Watchlist/' : '/',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
  preview: { host: '0.0.0.0', allowedHosts: true },
}));
