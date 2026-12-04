import {getSiteConfig} from './config.js';
export const kindFor = type => type === 'Movies' ? 'movie' : 'tv';
async function request(path, params, signal, fetchImpl = fetch) {
  const config = await getSiteConfig();
  if (!config.tmdbApiKey || typeof config.tmdbApiKey !== 'string') throw new Error('TMDB is not configured. Add a browser API key to watchlist-config.json.');
  const url = new URL(`https://api.themoviedb.org/3/${path}`);
  url.searchParams.set('api_key',config.tmdbApiKey);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key,value);
  let response;
  try { response = await fetchImpl(url,{signal}); } catch (error) { if (error.name === 'AbortError') throw error; throw new Error('Could not reach TMDB. Check your connection and try again.'); }
  if (!response.ok) throw new Error(response.status === 401 ? 'TMDB rejected the configured API key.' : 'TMDB is unavailable. Please try again.');
  return response.json();
}
export async function searchTitles(query, type, signal) {
  const data = await request(`search/${kindFor(type)}`,{query,include_adult:'false',language:'en-US',page:'1'},signal);
  return (data.results || []).slice(0,8).map(x => ({id:x.id,title:x.name || x.title,year:(x.first_air_date || x.release_date || '').slice(0,4),poster:x.poster_path ? `https://image.tmdb.org/t/p/w92${x.poster_path}` : ''}));
}
export async function titleDetails(id, type, signal) {
  if (!/^\d+$/.test(String(id))) throw new Error('Invalid TMDB title.');
  const x = await request(`${kindFor(type)}/${id}`,{language:'en-US'},signal);
  return {title:x.name || x.title || '',year:(x.first_air_date || x.release_date || '').slice(0,4),description:x.overview || '',genre:(x.genres || []).map(g=>g.name).join(' · '),poster:x.poster_path ? `https://image.tmdb.org/t/p/w500${x.poster_path}` : '',rating:x.vote_count > 0 && Number.isFinite(x.vote_average) ? x.vote_average : ''};
}
export async function bundledDetails(item, signal) {
  const aliases = {'The Office (US)':'The Office','What If / The F Word':'What If','Secret Life of My Secretary':'The Secret Life of My Secretary'};
  const lookup = aliases[item.title] || item.title;
  const normalize = value => (value || '').toLowerCase().replace(/[’‘]/g,"'").replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const matches = await searchTitles(lookup, item.type, signal);
  const match = matches.find(x => normalize(x.title) === normalize(lookup) && x.year === item.year);
  if (!match) throw new Error('No matching TMDB details found.');
  return titleDetails(match.id,item.type,signal);
}
