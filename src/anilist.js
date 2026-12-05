import {normalizePosterUrl} from './posterUrl.js';
import {validMalId} from './anime.js';

const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const yearOf = media => String(media.startDate?.year || media.seasonYear || '');
const namesOf = media => [...new Set([media.title?.english,media.title?.romaji,media.title?.native,...(Array.isArray(media.synonyms) ? media.synonyms : [])].filter(name=>typeof name === 'string' && name.trim()))];
const posterOf = media => normalizePosterUrl(media.coverImage?.large);
export const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
export const ANILIST_REQUEST_INTERVAL = 2000;
export const ANILIST_MAX_COOLDOWN = 5 * 60 * 1000;

// Only public metadata is requested. AniList IDs and MAL IDs are distinct;
// idMal is used for saved MAL imports, id only for a selected AniList result.
const fields = `id idMal type format title { english romaji native } synonyms
  startDate { year } seasonYear description(asHtml: false) genres coverImage { large }`;
const detailsQuery = `query AnimeDetails($id: Int, $idMal: Int) {
  Media(id: $id, idMal: $idMal, type: ANIME) { ${fields} }
}`;
const searchQuery = `query AnimeSearch($search: String!) {
  Page(page: 1, perPage: 20) {
    pageInfo { hasNextPage }
    media(search: $search, type: ANIME) { ${fields} }
  }
}`;

function descriptionOf(value) {
  if (typeof value !== 'string') return '';
  const entities = {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '};
  return value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<br\s*\/?\s*>/gi,'\n').replace(/<\/p\s*>/gi,'\n\n').replace(/<[^>]*>/g,'')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi,(match,entity)=>{
      if (entity[0] !== '#') return entities[entity.toLowerCase()] || match;
      const point = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2),16) : Number(entity.slice(1));
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    }).trim().slice(0,5000);
}
function apiError(message, status) { return Object.assign(new Error(message),{status}); }
function pause(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const abort = () => {clearTimeout(timer);reject(signal.reason);};
    const timer = setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
    signal?.addEventListener('abort',abort,{once:true});
  });
}
function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve,reject)=>{
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}
export function normalizeAnimeDetails(media) {
  if (!media || !validMalId(media.id) || media.type !== 'ANIME' || !namesOf(media).length || (media.idMal != null && !validMalId(media.idMal))) throw new Error('AniList returned incomplete anime details. Please retry.');
  return {
    title:text(media.title?.english || media.title?.romaji || namesOf(media)[0],200),
    type:'Anime',malId:media.idMal == null ? null : Number(media.idMal),year:yearOf(media).slice(0,20),
    description:descriptionOf(media.description),genre:text((Array.isArray(media.genres) ? media.genres : []).filter(genre=>typeof genre === 'string').join(' · '),1000),
    poster:posterOf(media),
    // Existing mal_rating values are MAL community scores. Do not put an
    // AniList 0–100 score into that column or relabel a previously saved score.
    rating:'',
  };
}

// One shared queue covers search, detail lookups and background recovery.
// AniList also has rate/burst limits; keep the conservative 2s spacing and
// honor Retry-After/reset headers rather than assuming requests are unlimited.
export function createAniListClient({fetchImpl = (...args)=>fetch(...args),interval = ANILIST_REQUEST_INTERVAL,timeout = 12000,now = Date.now,sleep = pause} = {}) {
  let tail = Promise.resolve(),nextStart = 0,cooldown = null;
  async function fetchGraphql(query, variables, signal) {
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.throwIfAborted();signal?.addEventListener('abort',abort,{once:true});
    const timer = setTimeout(()=>controller.abort(),timeout);
    try {
      const response = await fetchImpl(ANILIST_ENDPOINT,{method:'POST',signal:controller.signal,credentials:'omit',cache:'no-store',headers:{accept:'application/json','content-type':'application/json'},body:JSON.stringify({query,variables})});
      let json;
      if (response.ok) {
        try {json = await response.json();}
        catch {throw new Error('AniList returned an unreadable response. Please retry.');}
      }
      return {response,json};
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (controller.signal.aborted) throw Object.assign(new Error('AniList took too long to respond.'),{retryable:true});
      if (error.message?.startsWith('AniList ')) throw error;
      throw Object.assign(new Error('Could not reach AniList. Check your connection or browser/network access to graphql.anilist.co.'),{retryable:true});
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  function request(query, variables, signal, onStatus) {
    const task = tail.then(async()=>{
      let lastError;
      for (let attempt = 1; attempt <= 3; attempt++) {
        signal?.throwIfAborted();
        const notify = value => {if (!signal?.aborted) onStatus?.({attempt,maxAttempts:3,...value});};
        const delay = Math.max(0,nextStart - now());
        if (delay > ANILIST_MAX_COOLDOWN) throw Object.assign(apiError('AniList requested a cooldown longer than five minutes. Retry missing posters after the cooldown.',cooldown?.status || 429),{retryAt:nextStart,pauseQueue:true});
        if (delay > 0) {
          notify({stage:lastError ? 'retrying' : cooldown ? 'cooldown' : 'waiting',retryAt:nextStart,status:lastError?.status || cooldown?.status,message:lastError?.message || cooldown?.message || 'Spacing AniList requests two seconds apart.'});
          await sleep(delay,signal);
        }
        signal?.throwIfAborted();cooldown = null;nextStart = now() + interval;
        notify({stage:'fetching',retryAt:null,message:`Fetching from AniList (attempt ${attempt}/3).`});
        let result;
        try {result = await fetchGraphql(query,variables,signal);}
        catch (error) {
          if (signal?.aborted) throw signal.reason;
          if (!error.retryable || attempt === 3) throw error;
          lastError = error;nextStart = Math.max(nextStart,now() + Math.max(interval,2000 * 2 ** (attempt - 1)));
          continue;
        }
        const {response,json} = result;
        const graphErrors = Array.isArray(json?.errors) ? json.errors : [];
        const statusFor = error => Number(error?.status || error?.extensions?.status || error?.extensions?.http?.status) || (['RATE_LIMITED','TOO_MANY_REQUESTS'].includes(error?.extensions?.code) ? 429 : 400);
        const status = !response.ok ? response.status : graphErrors.some(error=>statusFor(error) === 429) ? 429 : graphErrors.length ? Math.max(...graphErrors.map(statusFor)) : 0;
        const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
        if (response.headers.get('x-ratelimit-remaining') === '0' && Number.isFinite(reset) && reset > now()) {
          nextStart = Math.max(nextStart,reset);cooldown = {status:429,message:'Waiting for AniList’s rate-limit window to reset.'};
        }
        if (!status) return json;
        const message = status === 404 ? 'This anime was not found on AniList (404).' : status === 429 ? 'AniList is rate limiting requests (429).' : graphErrors.length ? `AniList GraphQL error (${status}): ${text(graphErrors[0]?.message,300) || 'Please retry.'}` : `AniList returned HTTP ${status}.`;
        const error = apiError(message,status);
        if (status === 429 || status >= 500) {
          const header = response.headers.get('retry-after');
          const retryAfter = header == null ? 0 : /^\d+(\.\d+)?$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now();
          const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2000 * 2 ** (attempt - 1);
          nextStart = Math.max(nextStart,now() + Math.max(interval,backoff),Number.isFinite(reset) ? reset : 0);
          cooldown = {status,message};error.retryAt = nextStart;
          if (nextStart - now() > ANILIST_MAX_COOLDOWN) {error.pauseQueue = true;throw error;}
          if (attempt < 3) {lastError = error;continue;}
        }
        throw error;
      }
    });
    tail = task.catch(()=>{});
    return abortable(task,signal);
  }
  const splitTitle = value => {
    const input = typeof value === 'string' ? value.trim() : '';
    const parts = input.match(/^(.+?)\s*\(((?:18|19|20|21)\d{2})\)$/);
    return {title:parts ? parts[1].trim() : input,year:parts?.[2] || ''};
  };
  async function searchMedia(title, signal, onStatus) {
    const json = await request(searchQuery,{search:title},signal,onStatus);
    if (!Array.isArray(json?.data?.Page?.media)) throw new Error('AniList returned an unreadable search result. Please retry.');
    return {media:json.data.Page.media.filter(media=>media && validMalId(media.id) && media.type === 'ANIME' && namesOf(media).length),hasNextPage:json.data.Page.pageInfo?.hasNextPage === true};
  }
  async function searchAnime(query, signal) {
    const {title,year} = splitTitle(query);
    if (title.length < 2) return [];
    const {media} = await searchMedia(title,signal);
    const score = media => (year && yearOf(media) === year ? 2 : 0) + (namesOf(media).some(name=>normalize(name) === normalize(title)) ? 1 : 0);
    return media.sort((a,b)=>score(b) - score(a)).map(media=>({id:Number(media.id),malId:validMalId(media.idMal) ? Number(media.idMal) : null,kind:'anime',title:text(media.title?.english || media.title?.romaji || namesOf(media)[0],200),titles:namesOf(media),year:yearOf(media),poster:posterOf(media),media:`Anime${media.format ? ` · ${media.format.replace(/_/g,' ')}` : ''}`}));
  }
  async function detailsBy(key, id, signal, onStatus) {
    if (!validMalId(id)) throw new Error(key === 'idMal' ? 'Invalid MAL anime ID.' : 'Invalid AniList anime ID.');
    const json = await request(detailsQuery,{[key]:Number(id)},signal,onStatus);
    if (json?.data?.Media === null) throw apiError('This anime was not found on AniList (404).',404);
    const media = json?.data?.Media;
    const details = normalizeAnimeDetails(media);
    if (Number(media[key]) !== Number(id)) throw new Error('AniList returned a different anime. Please retry.');
    return details;
  }
  async function animeDetails(id, signal, {onStatus} = {}) {return detailsBy('id',id,signal,onStatus);}
  async function animeMetadata(item, signal, {onStatus} = {}) {
    if (item.malId != null && item.malId !== '') return detailsBy('idMal',item.malId,signal,onStatus);
    const {title,year:queryYear} = splitTitle(item.title),year = String(item.year || queryYear || '');
    if (!title) throw new Error('An anime title or MAL ID is required.');
    const {media,hasNextPage} = await searchMedia(title,signal,onStatus);
    const exact = media.filter(media=>namesOf(media).some(name=>normalize(name) === normalize(title)) && (!year || yearOf(media) === year));
    if (exact.length !== 1 || hasNextPage) throw new Error('No unique matching AniList anime found. Add a MAL anime ID in Admin to avoid choosing the wrong poster.');
    return normalizeAnimeDetails(exact[0]);
  }
  return {searchAnime,animeDetails,animeMetadata};
}

export const {searchAnime,animeDetails,animeMetadata} = createAniListClient();
