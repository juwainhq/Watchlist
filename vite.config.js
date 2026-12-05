import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {compressedAssets} from './scripts/build-assets.mjs';

export default defineConfig(({ mode }) => ({
  // GitHub Pages hosts this repository under /watchlist/.
  base: mode === 'pages' ? '/watchlist/' : '/',
  plugins: [react(), compressedAssets()],
  // Chunk preloads must stay relative to their importing module: the same
  // hashed assets also run from pages-fallback/assets on branch-source Pages.
  experimental: {renderBuiltUrl(_filename,{hostType}) {if(hostType === 'js')return {relative:true};}},
  build: {minify:true,cssMinify:true,manifest:true},
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true },
}));
