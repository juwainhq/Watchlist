import {normalizePosterUrl} from './posterUrl.js';

export const watchStatuses = ['Watching', 'Completed', 'On Hold', 'Dropped', 'Plan to Watch'];

export function validMalId(value) {
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) <= 2147483647;
}

// MAL uses zero for "not scored", not a negative opinion.
export function groupForMalScore(value) {
  if (value === '' || value == null) return null;
  const score = Number(value);
  if (!Number.isInteger(score) || score < 1 || score > 10) return null;
  return score >= 9 ? 'Favorites' : score >= 7 ? 'Liked' : score >= 5 ? 'Decent' : 'Disliked';
}

export function normalizeWatchStatus(value) {
  const key = String(value ?? '').toLowerCase().replace(/[\s_-]+/g, '');
  return ({'1':'Watching', '2':'Completed', '3':'On Hold', '4':'Dropped', '6':'Plan to Watch', watching:'Watching', currentlywatching:'Watching', completed:'Completed', onhold:'On Hold', dropped:'Dropped', plantowatch:'Plan to Watch'})[key] || null;
}

// A score still takes priority. Unscored watched titles use their list status
// without inventing a personal score or treating MAL's zero as a dislike.
export function groupForMalEntry({malScore, watchStatus}) {
  const fallback = {Completed:'Liked', Watching:'Liked', 'On Hold':'Decent', Dropped:'Disliked'}[normalizeWatchStatus(watchStatus)];
  if (!fallback) return null;
  const scored = groupForMalScore(malScore);
  if (scored) return scored;
  const unscored = malScore == null || ((typeof malScore === 'string' || typeof malScore === 'number') && Number(malScore) === 0);
  return unscored ? fallback : null;
}

// Imported anime resolve by MAL ID; manual entries can resolve by title.
const canLookupAnime = item => validMalId(item.malId) || ((item.malId == null || item.malId === '') && typeof item.title === 'string' && Boolean(item.title.trim()));

// NULL is legacy/manual metadata. Managed imports explicitly record pending,
// ready (including a genuine no-artwork response), or failed for safe resumption.
export function needsAnimeMetadata(item) {
  return item?.type === 'Anime' && Boolean(item.id) && canLookupAnime(item)
    && (['pending','failed'].includes(item.metadataState) || (!item.metadataState && (!item.poster || !item.description)));
}

// Poster recovery is deliberately independent of the old metadata marker:
// even a previously "ready" response can have had no artwork.
export function needsAnimePoster(item) {
  return item?.type === 'Anime' && Boolean(item.id) && canLookupAnime(item) && !normalizePosterUrl(item.poster);
}
