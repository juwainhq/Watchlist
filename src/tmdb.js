import {getSiteConfig} from './config.js';
import {normalizePosterUrl} from './posterUrl.js';

async function request(path, params, signal) {
  const config = await getSiteConfig();
  signal?.throwIfAborted();
  if (typeof config.tmdbApiKey !== 'string' || !config.tmdbApiKey.trim()) throw new Error('TMDB is not configured. Add a browser API key to watchlist-config.json.');
  const url = new URL(`https://api.themoviedb.org/3/${path}`);
  url.searchParams.set('api_key', config.tmdbApiKey.trim());
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  let response;
  try { response = await fetch(url, {signal}); }
  catch (error) { if (error.name === 'AbortError') throw error; throw new Error('Could not reach TMDB. Check your connection and try again.'); }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('TMDB rejected the configured API key. Check the v3 API key in watchlist-config.json.');
    if (response.status === 429) throw new Error('TMDB’s request limit was reached. Wait a moment and retry.');
    throw new Error('TMDB is unavailable. Please try again.');
  }
  try { return await response.json(); }
  catch (error) { if (error.name === 'AbortError') throw error; throw new Error('TMDB returned an unreadable response. Please try again.'); }
}

const normalize = value => (value || '').normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isKoreanSeries = title => title.origin_country?.includes('KR') || title.original_language === 'ko';

// K-dramas are TV series on TMDB. Multi-search preserves TMDB's relevance
// order across both media types instead of locking a query to the form's type.
export async function searchTitles(query, signal) {
  const input = typeof query === 'string' ? query.trim() : '';
  if (input.length < 2) return [];
  // A pasted label such as "Pay it Forward (2000)" is not a TMDB title.
  // Only strip a parenthesized year; keep real titles like "Blade Runner 2049".
  const parts = input.match(/^(.+?)\s*\(((?:18|19|20|21)\d{2})\)$/);
  const title = parts ? parts[1].trim() : input;
  const year = parts?.[2];
  const data = await request('search/multi', {query:title, include_adult:'false', language:'en-US', page:'1'}, signal);
  const results = (data.results || []).filter(x => x.media_type === 'movie' || x.media_type === 'tv');
  const score = x => (year && (x.release_date || x.first_air_date || '').slice(0, 4) === year ? 2 : 0)
    + (normalize(x.title || x.name) === normalize(title) || normalize(x.original_title || x.original_name) === normalize(title) ? 1 : 0);
  return results.sort((a, b) => score(b) - score(a)).map(x => ({
    id:x.id,
    kind:x.media_type,
    title:x.title || x.name || x.original_title || x.original_name || '',
    titles:[...new Set([x.title,x.name,x.original_title,x.original_name].filter(value=>typeof value === 'string' && value.trim()))],
    year:(x.release_date || x.first_air_date || '').slice(0, 4),
    poster:normalizePosterUrl(x.poster_path),
    media:x.media_type === 'movie' ? 'Movie' : isKoreanSeries(x) ? 'K-drama' : 'TV series',
  }));
}

// Always use the selected result's media kind, never the current form type.
export async function titleDetails(id, kind, signal) {
  if (!/^[1-9]\d*$/.test(String(id))) throw new Error('Invalid TMDB title.');
  if (kind !== 'movie' && kind !== 'tv') throw new Error('Unknown title type.');
  const x = await request(`${kind}/${id}`, {language:'en-US', append_to_response:'images', include_image_language:'en,null'}, signal);
  const posters = x.images?.posters || [];
  const fallback = posters.find(p => p.iso_639_1 === 'en' && p.file_path) || posters.find(p => p.file_path);
  return {
    title:x.title || x.name || x.original_title || x.original_name || '',
    year:(x.release_date || x.first_air_date || '').slice(0, 4),
    description:x.overview || '',
    genre:(x.genres || []).map(g => g.name).join(' · '),
    poster:normalizePosterUrl(x.poster_path) || normalizePosterUrl(fallback?.file_path),
    rating:x.vote_count > 0 && Number.isFinite(x.vote_average) ? x.vote_average : '',
    type:kind === 'movie' ? 'Movies' : isKoreanSeries(x) ? 'K-Dramas' : 'TV Shows',
  };
}

export async function bundledDetails(item, signal) {
  const aliases = {'The Office (US)':'The Office', 'What If / The F Word':'What If', 'Secret Life of My Secretary':'The Secret Life of My Secretary'};
  const lookup = aliases[item.title] || item.title;
  const matches = await searchTitles(item.year ? `${lookup} (${item.year})` : lookup, signal);
  const kind = item.type === 'Movies' ? 'movie' : 'tv';
  const exact = matches.filter(x => x.kind === kind && normalize(x.title) === normalize(lookup));
  // Without a year, only use a unique exact match; never guess a remake.
  const match = item.year ? exact.find(x => x.year === String(item.year)) : exact.length === 1 ? exact[0] : null;
  if (!match) throw new Error('No matching TMDB details found.');
  return titleDetails(match.id, match.kind, signal);
}
