import {readFileSync} from 'node:fs';

// Serve only generated snapshot assets, never source/credentials. This also
// verifies that lazy route chunks work after relocating the built asset tree.
export function fallbackAsset(pathname) {
  if(!/^\/watchlist\/pages-fallback\/assets\/[\w.-]+$/.test(pathname))return null;
  const path=pathname.slice('/watchlist/'.length);
  try{return {body:readFileSync(path),type:path.endsWith('.css')?'text/css':path.endsWith('.js')?'text/javascript':'application/octet-stream'};}catch{return null;}
}
