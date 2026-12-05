import {bundledDetails} from './tmdb.js';
import {normalizePosterUrl} from './posterUrl.js';
import {animeMetadata} from './anilist.js';
import {contentTypes} from './contentTypes.js';
import {validMalId} from './anime.js';

const STORAGE_KEY = 'watchlist:title-metadata:v2';
const CACHE_TTL = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 150;

function validDetails(data) {
  return data && ['title','year','description','genre','poster','type'].every(key => typeof data[key] === 'string')
    && contentTypes.includes(data.type)
    && (data.type !== 'Anime' || data.malId == null || validMalId(data.malId))
    && (!data.poster || normalizePosterUrl(data.poster) === data.poster)
    && (data.rating === '' || (Number.isFinite(data.rating) && data.rating >= 0 && data.rating <= 10));
}

// A caller can stop observing a shared lookup without cancelling the request
// for another card, the detail page, or a subsequent tab visit.
function withSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once:true});
    promise.then(value => {
      signal.removeEventListener('abort', abort);
      if (!signal.aborted) resolve(value);
    }, error => {
      signal.removeEventListener('abort', abort);
      if (!signal.aborted) reject(error);
    });
  });
}

// A grid can contain dozens of titles. Share lookups and limit concurrent work
// rather than issuing a burst of API requests for every render. Only public
// metadata is cached; sessionStorage is optional and never contains API keys.
export function createMetadataLoader(lookup, {concurrency = 4, timeout = 12000, storage = () => globalThis.sessionStorage, now = Date.now} = {}) {
  const cache = new Map(), pending = new Map(), queue = [];
  let running = 0, hydrated = false;
  function prune() {
    for (const [key, entry] of cache) if (entry.expires <= now()) cache.delete(key);
    while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  }
  function hydrate() {
    if (hydrated) return;
    hydrated = true;
    try {
      const entries = JSON.parse(storage()?.getItem(STORAGE_KEY) || '[]');
      if (Array.isArray(entries)) for (const entry of entries.slice(-MAX_ENTRIES)) {
        if (!Array.isArray(entry)) continue;
        const [key, record] = entry;
        if (typeof key === 'string' && Number.isFinite(record?.expires) && record.expires > now() && validDetails(record.data)) cache.set(key, record);
      }
    } catch { /* Storage may be disabled, full, or contain an older format. */ }
    prune();
  }
  function persist() {
    prune();
    try { storage()?.setItem(STORAGE_KEY, JSON.stringify([...cache])); } catch { /* Memory caching still works. */ }
  }
  async function run(job) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const data = await lookup(job.item, controller.signal);
      if (validDetails(data)) { cache.set(job.key, {data, expires:now() + CACHE_TTL}); persist(); }
      job.resolve(data);
    } catch (error) { job.reject(error); }
    finally { clearTimeout(timer); pending.delete(job.key); running--; pump(); }
  }
  function pump() {
    while (running < concurrency && queue.length) {
      running++;
      run(queue.shift());
    }
  }
  return async function load(item, signal, {refresh = false} = {}) {
    signal?.throwIfAborted();
    hydrate();
    prune();
    // Provider-specific Anime keys bypass stale/empty Jikan results, while
    // preserving the existing TMDB cache for the original collections.
    const key = JSON.stringify(item.type === 'Anime' ? (validMalId(item.malId) ? ['Anime','anilist','mal',Number(item.malId)] : ['Anime','anilist','title',item.title,String(item.year || '')]) : [item.type,item.title,String(item.year || '')]);
    if (refresh) cache.delete(key);
    const cached = cache.get(key);
    if (cached) return cached.data;
    let promise = pending.get(key);
    if (!promise) {
      promise = new Promise((resolve, reject) => queue.push({key, item:{title:item.title,type:item.type,year:item.year, ...(item.type === 'Anime' ? {malId:item.malId} : {})}, resolve, reject}));
      pending.set(key, promise);
      pump();
    }
    return withSignal(promise, signal);
  };
}

export const loadTitleMetadata = createMetadataLoader((item, signal) => item.type === 'Anime' ? animeMetadata(item, signal) : bundledDetails(item, signal));
