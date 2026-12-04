import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import {raw} from '../src/seed.js';

const types = ['TV Shows', 'K-Dramas', 'Movies'];
const groups = ['Favorites', 'Liked', 'Decent', 'Disliked'];
const hash = value => createHash('sha256').update(value).digest();
const json = (res, code, data, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(data)); };
async function body(req) {
  let text = '';
  for await (const chunk of req) { text += chunk; if (text.length > 30000) throw new Error('Request is too large.'); }
  try { return JSON.parse(text || '{}'); } catch { throw new Error('Invalid JSON.'); }
}
function validEntry(input) {
  const str = (key, max) => typeof input[key] === 'string' && input[key].trim().length <= max;
  if (!str('title', 200) || !input.title.trim() || !types.includes(input.type) || !groups.includes(input.group)) return 'A title, valid category, and section are required.';
  if (!['year','genre','description','poster','note'].every(key => str(key, key === 'description' ? 5000 : 1000))) return 'One or more fields are invalid or too long.';
  if (input.poster) { try { if (!['http:', 'https:'].includes(new URL(input.poster).protocol)) return 'Poster URL must use HTTP or HTTPS.'; } catch { return 'Enter a valid poster URL.'; } }
  if (input.rating !== '' && (typeof input.rating !== 'number' || !Number.isFinite(input.rating) || input.rating < 0 || input.rating > 10)) return 'Rating must be between 0 and 10.';
  return null;
}

export function createApp({ dbPath = './data/watchlist.sqlite', adminPassword = process.env.ADMIN_PASSWORD, tmdbKey = process.env.TMDB_API_KEY, fetchImpl = fetch, staticDir = resolve('dist'), secureCookie = process.env.NODE_ENV === 'production' } = {}) {
  if (dbPath !== ':memory:') mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, type TEXT NOT NULL, "group" TEXT NOT NULL, year TEXT NOT NULL DEFAULT '', genre TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', poster TEXT NOT NULL DEFAULT '', rating REAL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const sessions = new Map();
  const attempts = new Map();
  // Only bundled titles can use the public metadata lookup. Cache successful results
  // and coalesce concurrent requests to avoid exposing an unrestricted TMDB proxy.
  const metadataCache = new Map();
  const pendingMetadata = new Map();
  const sessionFor = req => {
    const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('watchlist_session='))?.slice('watchlist_session='.length);
    const expires = sessions.get(token);
    if (!expires || expires < Date.now()) { if (token) sessions.delete(token); return false; }
    return true;
  };
  const cookie = value => `watchlist_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${value ? 28800 : 0}${secureCookie ? '; Secure' : ''}`;
  async function tmdb(path, params = {}) {
    if (!tmdbKey) { const e = new Error('TMDB is not configured. Set TMDB_API_KEY on the server.'); e.status = 503; throw e; }
    const url = new URL(`https://api.themoviedb.org/3/${path}`);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
    const headers = { accept: 'application/json' };
    if (tmdbKey.startsWith('eyJ')) headers.authorization = `Bearer ${tmdbKey}`;
    else url.searchParams.set('api_key', tmdbKey);
    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10000) });
    if (!response.ok) { const e = new Error(response.status === 401 ? 'TMDB rejected the server API credential.' : 'TMDB is unavailable. Please try again.'); e.status = 502; throw e; }
    return response.json();
  }
  async function bundledMetadata(type, title) {
    const entries = raw[type] && Object.values(raw[type]).flat();
    const entry = entries?.find(item => item[0] === title);
    if (!entry) { const error = new Error('Title not found.'); error.status = 404; throw error; }
    const key = `${type}:${title}`;
    const cached = metadataCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.data;
    if (pendingMetadata.has(key)) return pendingMetadata.get(key);
    const task = (async () => {
      const aliases = {'The Office (US)':'The Office', 'What If / The F Word':'What If', 'Secret Life of My Secretary':'The Secret Life of My Secretary'};
      const lookup = aliases[title] || title;
      const kind = type === 'Movies' ? 'movie' : 'tv';
      const normalize = value => (value || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const data = await tmdb(`search/${kind}`, {query:lookup, include_adult:'false', language:'en-US', page:'1'});
      // Require both a matching title and year rather than showing metadata for a remake.
      const match = (data.results || []).find(item => normalize(item.name || item.title) === normalize(lookup) && (item.first_air_date || item.release_date || '').slice(0,4) === entry[1]);
      if (!match || !Number.isSafeInteger(match.id)) { const error = new Error('No matching TMDB details found.'); error.status = 404; throw error; }
      const detail = await tmdb(`${kind}/${match.id}`, {language:'en-US'});
      const result = {description:detail.overview || '', genre:(detail.genres || []).map(g => g.name).join(' · '), poster:detail.poster_path ? `https://image.tmdb.org/t/p/original${detail.poster_path}` : '', rating:detail.vote_count > 0 && Number.isFinite(detail.vote_average) ? detail.vote_average : null};
      metadataCache.set(key, {data:result, expires:Date.now() + 24 * 60 * 60 * 1000});
      return result;
    })();
    pendingMetadata.set(key, task);
    try { return await task; } finally { pendingMetadata.delete(key); }
  }
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local');
      if (url.pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return json(res, 403, { error: 'Invalid request origin.' });
        if (url.pathname === '/api/entries' && req.method === 'GET') return json(res, 200, db.prepare('SELECT id, title, type, "group", year, genre, description, poster, rating, note FROM entries ORDER BY id DESC').all());
        if (url.pathname === '/api/entry' && req.method === 'GET') {
          const id = url.searchParams.get('id');
          if (!/^[1-9]\d{0,14}$/.test(id || '')) return json(res, 400, {error:'Invalid title.'});
          const entry = db.prepare('SELECT id, title, type, "group", year, genre, description, poster, rating, note FROM entries WHERE id = ?').get(Number(id));
          return entry ? json(res, 200, entry) : json(res, 404, {error:'Title not found.'});
        }
        if (url.pathname === '/api/bundled-metadata' && req.method === 'GET') {
          const type = url.searchParams.get('type');
          const title = url.searchParams.get('title');
          return json(res, 200, await bundledMetadata(type, title));
        }
        if (url.pathname === '/api/admin/session' && req.method === 'GET') return json(res, 200, { authenticated: sessionFor(req), configured: Boolean(adminPassword), tmdbConfigured: Boolean(tmdbKey) });
        if (url.pathname === '/api/admin/login' && req.method === 'POST') {
          if (!adminPassword) return json(res, 503, { error: 'Admin access is not configured. Set ADMIN_PASSWORD on the server.' });
          const ip = req.socket.remoteAddress || 'unknown';
          const attempt = attempts.get(ip) || { count: 0, until: Date.now() + 15 * 60 * 1000 };
          if (attempt.until < Date.now()) { attempt.count = 0; attempt.until = Date.now() + 15 * 60 * 1000; }
          if (attempt.count >= 10) return json(res, 429, { error: 'Too many attempts. Try again later.' });
          const { password } = await body(req);
          if (typeof password !== 'string' || !timingSafeEqual(hash(password), hash(adminPassword))) { attempt.count++; attempts.set(ip, attempt); return json(res, 401, { error: 'Incorrect password.' }); }
          attempts.delete(ip);
          const token = randomBytes(32).toString('hex'); sessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
          return json(res, 200, { authenticated: true }, { 'Set-Cookie': cookie(token) });
        }
        if (url.pathname === '/api/admin/logout' && req.method === 'POST') { const token = (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith('watchlist_session='))?.split('=')[1]; sessions.delete(token); return json(res, 200, { ok: true }, { 'Set-Cookie': cookie('') }); }
        if (url.pathname.startsWith('/api/admin/')) {
          if (!sessionFor(req)) return json(res, 401, { error: 'Please sign in to the admin panel.' });
          if (url.pathname === '/api/admin/search' && req.method === 'GET') {
            const query = (url.searchParams.get('query') || '').trim();
            const kind = url.searchParams.get('kind');
            if (query.length < 2 || query.length > 200 || !['tv','movie'].includes(kind)) return json(res, 400, { error: 'Enter at least two characters and a valid category.' });
            const data = await tmdb(`search/${kind}`, { query, include_adult: 'false', language: 'en-US', page: '1' });
            return json(res, 200, (data.results || []).slice(0, 8).map(x => ({ id: x.id, title: x.name || x.title, year: (x.first_air_date || x.release_date || '').slice(0, 4), poster: x.poster_path ? `https://image.tmdb.org/t/p/w92${x.poster_path}` : '' })));
          }
          if (url.pathname === '/api/admin/details' && req.method === 'GET') {
            const kind = url.searchParams.get('kind'); const id = url.searchParams.get('id');
            if (!['tv','movie'].includes(kind) || !/^\d+$/.test(id || '')) return json(res, 400, { error: 'Invalid title selection.' });
            const x = await tmdb(`${kind}/${id}`, { language: 'en-US' });
            return json(res, 200, { title: x.name || x.title || '', year: (x.first_air_date || x.release_date || '').slice(0, 4), description: x.overview || '', genre: (x.genres || []).map(g => g.name).join(' · '), poster: x.poster_path ? `https://image.tmdb.org/t/p/w500${x.poster_path}` : '', rating: x.vote_count > 0 && Number.isFinite(x.vote_average) ? x.vote_average : '' });
          }
          if (url.pathname === '/api/admin/entries' && req.method === 'POST') {
            const input = await body(req); const error = validEntry(input);
            if (error) return json(res, 400, { error });
            const result = db.prepare('INSERT INTO entries (title, type, "group", year, genre, description, poster, rating, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(input.title.trim(), input.type, input.group, input.year.trim(), input.genre.trim(), input.description.trim(), input.poster.trim(), input.rating === '' ? null : input.rating, input.note.trim());
            return json(res, 201, { id: Number(result.lastInsertRowid) });
          }
        }
        return json(res, 404, { error: 'Not found.' });
      }
      if (!['GET','HEAD'].includes(req.method)) return json(res, 405, { error: 'Method not allowed.' });
      const root = resolve(staticDir); const requested = resolve(root, `.${decodeURIComponent(url.pathname)}`);
      if (requested !== root && !requested.startsWith(root + sep)) return json(res, 403, { error: 'Forbidden.' });
      const path = existsSync(requested) && extname(requested) ? requested : resolve(root, 'index.html');
      if (!existsSync(path)) return json(res, 404, { error: 'Build the client first.' });
      const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg' };
      res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream' }); res.end(req.method === 'HEAD' ? undefined : readFileSync(path));
    } catch (error) { json(res, error.status || 500, { error: error.status ? error.message : 'Request could not be completed.' }); }
  });
  server.on('close', () => db.close());
  return server;
}
