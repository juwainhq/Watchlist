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
