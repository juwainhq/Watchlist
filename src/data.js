import moviePosters from './moviePosters.json' with {type:'json'};
import {raw} from './seed.js';
import {normalizePosterUrl} from './posterUrl.js';
export {sections} from './seed.js';

// Keep known TMDB artwork as a fast initial source. The shared Poster component
// resolves missing/stale artwork through the same title/year lookup as details.
// Old third-party hotlinks are deliberately not used: they often block embeds.
const source = {
  Psych: 'https://image.tmdb.org/t/p/w500/dD7Wy1RKutzATogW4OV4ttcnxbU.jpg',
  Chuck: 'https://image.tmdb.org/t/p/w500/t6rElWJ9EJAt5D5SMOw4ixHM38L.jpg',
  'Boy Meets World': 'https://image.tmdb.org/t/p/w500/k1vbAJBnTNWQICRFX767TNrbg1V.jpg',
  'The Rookie': 'https://image.tmdb.org/t/p/w500/6hChiX0vIjWY4y2kz1WndHVMsDu.jpg',
};
export const collection = Object.fromEntries(Object.entries(raw).map(([type, groups]) => [type,Object.fromEntries(Object.entries(groups).map(([group, entries]) => [group,entries.map(([title,year,genre,note]) => {
  const movie = type === 'Movies' ? moviePosters[title.toLowerCase()] : null;
  return {title,year,genre,note,type,group,poster:normalizePosterUrl(source[title] || (movie?.year === year ? movie.poster : ''))};
})]))]));
