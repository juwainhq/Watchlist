const TMDB_BASE = 'https://image.tmdb.org/t/p/w500/';
const imageFile = /^[\w-]+\.(?:jpe?g|png|webp)$/i;
const tmdbHosts = new Set(['image.tmdb.org', 'media.themoviedb.org', 'www.themoviedb.org']);

// All TMDB posters have one canonical, absolute HTTPS URL, whether the source
// is a raw poster_path, an old thumbnail, or an original-size image URL.
export function normalizePosterUrl(value) {
  if (typeof value !== 'string') return '';
  const input = value.trim();
  if (!input || /^(?:null|undefined)$/i.test(input)) return '';
  const path = input.match(/^\/?t\/p\/[^/]+\/([^/]+)$/)?.[1] || input.replace(/^\//, '');
  if (imageFile.test(path)) return `${TMDB_BASE}${path}`;
  try {
    const url = new URL(input.startsWith('//') ? `https:${input}` : input);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    if (tmdbHosts.has(url.hostname)) {
      const file = url.pathname.match(/^\/t\/p\/[^/]+\/([^/]+)$/)?.[1];
      return file && imageFile.test(file) ? `${TMDB_BASE}${file}` : '';
    }
    // Preserve custom artwork, but never send a mixed-content image request.
    url.protocol = 'https:';
    return url.href;
  } catch { return ''; }
}
