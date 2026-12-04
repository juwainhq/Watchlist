import {normalizePosterUrl} from './posterUrl.js';
import {validMalId} from './anime.js';

const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const yearOf = x => String(x.year || x.aired?.prop?.from?.year || x.aired?.from?.slice(0, 4) || '');
const namesOf = x => [...new Set([x.title_english, x.title, x.title_japanese, ...(x.titles || []).map(t => t.title)].filter(value => typeof value === 'string' && value.trim()))];
const posterOf = x => normalizePosterUrl(x.images?.webp?.large_image_url || x.images?.jpg?.large_image_url || x.images?.webp?.image_url || x.images?.jpg?.image_url);

function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once:true});
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function pause(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, {once:true});
  });
}

function apiError(message, status) {
  return Object.assign(new Error(message), {status});
}

export function normalizeAnimeDetails(x) {
  if (!x || !validMalId(x.mal_id) || !namesOf(x).length) throw new Error('Jikan returned incomplete anime details. Please retry.');
  return {
    title:text(x.title_english || x.title || namesOf(x)[0], 200),
    type:'Anime', malId:Number(x.mal_id), year:yearOf(x).slice(0, 20),
    description:text(x.synopsis, 5000),
    genre:text((x.genres || []).map(g => g.name).filter(Boolean).join(' · '), 1000),
    poster:posterOf(x),
    rating:Number.isFinite(x.score) && x.score > 0 && x.score <= 10 ? x.score : '',
  };
}

// One shared queue covers search, artwork recovery, details and MAL imports.
// A 1.1s minimum interval stays below Jikan's 3/s AND 60/min public limits.
// Inject time/fetch in tests; no API key, cookies or MAL username are sent.
export function createJikanClient({fetchImpl = (...args) => fetch(...args), interval = 1100, timeout = 12000, now = Date.now, sleep = pause} = {}) {
  let tail = Promise.resolve(), nextStart = 0;
  async function fetchJson(url, signal) {
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.throwIfAborted();
    signal?.addEventListener('abort', abort, {once:true});
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetchImpl(url, {signal:controller.signal, credentials:'omit', headers:{accept:'application/json'}});
      if (!response.ok) return {response};
      let json;
      try { json = await response.json(); }
      catch { throw new Error('Jikan returned an unreadable response. Please retry.'); }
      return {response, json};
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (controller.signal.aborted) throw new Error('Jikan took too long to respond. Please retry.');
      if (error.message?.startsWith('Jikan ')) throw error;
      throw new Error('Could not reach Jikan. Check your connection and retry.');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  function request(path, params, signal) {
    const task = tail.then(async () => {
      const url = new URL(`https://api.jikan.moe/v4/${path}`);
      Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
      for (let attempt = 0; attempt < 3; attempt++) {
        signal?.throwIfAborted();
        const delay = nextStart - now();
        if (delay > 30000) throw apiError('Jikan is busy. Please wait and retry the import later.', 429);
        if (delay > 0) await sleep(delay, signal);
        signal?.throwIfAborted();
        nextStart = now() + interval;
        const {response, json} = await fetchJson(url, signal);
        if (response.ok) return json;
        if ([429, 503].includes(response.status)) {
          const header = response.headers.get('retry-after');
          const retryAfter = header == null ? 0 : /^\d+(\.\d+)?$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now();
          // Do not retry earlier than the server asks, or wait indefinitely.
          nextStart = Math.max(nextStart, now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 1500 * 2 ** attempt));
          if (retryAfter > 30000) throw apiError('Jikan is busy. Please wait and retry the import later.', response.status);
          if (attempt < 2) continue;
        }
        throw apiError(response.status === 404 ? 'This MAL anime ID was not found on Jikan.' : response.status === 429 ? 'Jikan’s request limit was reached. Wait a moment and retry.' : 'Jikan is unavailable. Please retry later.', response.status);
      }
    });
    tail = task.catch(() => {});
    return abortable(task, signal);
  }
  async function searchAnime(query, signal) {
    const input = typeof query === 'string' ? query.trim() : '';
    if (input.length < 2) return [];
    const parts = input.match(/^(.+?)\s*\(((?:18|19|20|21)\d{2})\)$/);
    const title = parts ? parts[1].trim() : input;
    const year = parts?.[2];
    const json = await request('anime', {q:title, sfw:'true', limit:'12'}, signal);
    if (!Array.isArray(json?.data)) throw new Error('Jikan returned an unreadable search result. Please retry.');
    const score = x => (year && yearOf(x) === year ? 2 : 0) + (namesOf(x).some(name => normalize(name) === normalize(title)) ? 1 : 0);
    return json.data.filter(x => validMalId(x?.mal_id) && namesOf(x).length).sort((a, b) => score(b) - score(a)).map(x => ({
      id:Number(x.mal_id), kind:'anime', title:text(x.title_english || x.title || namesOf(x)[0], 200),
      titles:namesOf(x), year:yearOf(x), poster:posterOf(x), media:`Anime${x.type ? ` · ${x.type}` : ''}`,
    }));
  }
  async function animeDetails(id, signal) {
    if (!validMalId(id)) throw new Error('Invalid MAL anime ID.');
    const json = await request(`anime/${Number(id)}`, {}, signal);
    const details = normalizeAnimeDetails(json?.data);
    if (details.malId !== Number(id)) throw new Error('Jikan returned a different anime. Please retry.');
    return details;
  }
  async function animeMetadata(item, signal) {
    if (item.malId != null && item.malId !== '') return animeDetails(item.malId, signal);
    const matches = await searchAnime(item.title, signal);
    const exact = matches.filter(x => x.titles.some(title => normalize(title) === normalize(item.title)) && (!item.year || x.year === String(item.year)));
    if (exact.length !== 1) throw new Error('No unique matching Jikan details found. Add a MAL anime ID in Admin.');
    return animeDetails(exact[0].id, signal);
  }
  return {searchAnime, animeDetails, animeMetadata};
}

export const {searchAnime, animeDetails, animeMetadata} = createJikanClient();
