import {createClient} from '@supabase/supabase-js';
import {getSiteConfig, hasSupabaseConfig} from './config.js';
import {normalizePosterUrl} from './posterUrl.js';
import {validMalId, watchStatuses} from './anime.js';

const toDbType = {'TV Shows':'TV Show', 'K-Dramas':'K-Drama', Movies:'Movie', Anime:'Anime'};
const fromDbType = Object.fromEntries(Object.entries(toDbType).map(([ui,db])=>[db,ui]));
const toDbCategory = {Favorites:'Favorite', Liked:'Liked', Decent:'Decent', Disliked:'Disliked'};
const fromDbCategory = Object.fromEntries(Object.entries(toDbCategory).map(([ui,db])=>[db,ui]));
let servicesPromise;
export function getServices() {
  if (!servicesPromise) servicesPromise = getSiteConfig().then(config => {
    if (!hasSupabaseConfig(config)) throw new Error('Supabase is not configured. Set its public project URL and anon key in watchlist-config.json.');
    return {client:createClient(config.supabaseUrl,config.supabaseAnonKey),config};
  }).catch(error => {servicesPromise = undefined; throw error;});
  return servicesPromise;
}
export function fromShow(row) {
  const anime = row.type === 'Anime';
  const rating = anime ? row.mal_rating : row.tmdb_rating;
  return {id:row.id,title:row.title,type:fromDbType[row.type],group:fromDbCategory[row.category],poster:normalizePosterUrl(row.poster_url),description:row.description || '',genre:row.genre || '',rating:rating == null ? null : Number(rating),year:row.release_year || '',note:row.note || '',
    ...(anime ? {malId:row.mal_id == null ? null : Number(row.mal_id), malScore:row.mal_score == null ? null : Number(row.mal_score), watchStatus:row.watch_status || ''} : {}),
  };
}
export function normalizeTitle(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const type = toDbType[input.type], category = toDbCategory[input.group];
  if (!title || title.length > 200 || !type || !category) throw new Error('A title, content type and category are required.');
  const fields = {};
  for (const [name,max] of Object.entries({year:20,genre:1000,description:5000,poster:1000,note:1000})) {
    if (typeof input[name] !== 'string' || input[name].trim().length > max) throw new Error(`Invalid ${name}.`);
    fields[name] = input[name].trim();
  }
  if (fields.poster) {
    fields.poster = normalizePosterUrl(fields.poster);
    if (!fields.poster) throw new Error('Enter a valid HTTP or HTTPS poster URL.');
  }
  const rating = input.rating === '' || input.rating == null ? null : Number(input.rating);
  if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 10)) throw new Error('Rating must be between 0 and 10.');
  const values = {title,type,category,poster_url:fields.poster,description:fields.description,genre:fields.genre,tmdb_rating:rating,release_year:fields.year,note:fields.note};
  if (type === 'Anime') {
    const malId = input.malId === '' || input.malId == null ? null : input.malId;
    const malScore = input.malScore === '' || input.malScore == null ? null : Number(input.malScore);
    const watchStatus = input.watchStatus === '' || input.watchStatus == null ? null : input.watchStatus;
    if (malId !== null && !validMalId(malId)) throw new Error('Enter a positive MAL anime ID.');
    if (malScore !== null && (!Number.isInteger(malScore) || malScore < 1 || malScore > 10)) throw new Error('Personal MAL score must be 1–10, or blank for unscored.');
    if (watchStatus !== null && !watchStatuses.includes(watchStatus)) throw new Error('Invalid MAL watch status.');
    Object.assign(values, {tmdb_rating:null, mal_rating:rating, mal_id:malId === null ? null : Number(malId), mal_score:malScore, watch_status:watchStatus});
  }
  return values;
}
export async function listShows(client) {
  const rows = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const {data,error} = await client.from('shows').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows.map(fromShow).filter(item => item.type && item.group);
}
export async function insertShow(client,input) {
  const values = normalizeTitle(input);
  const {data,error} = await client.from('shows').insert(values).select('id').single();
  if (error) {
    if (error.code === '23505' && values.mal_id) throw new Error('This MAL anime is already published. Re-import its MAL export to update its score and status, or delete it before adding it again.');
    throw error;
  }
  return data;
}
export async function upsertAnimeShow(client, input) {
  if (input.type !== 'Anime' || !validMalId(input.malId)) throw new Error('An Anime title with a MAL ID is required for import.');
  const values = normalizeTitle(input);
  // Omit notes from the conflict update; an XML import must not erase curation.
  delete values.note;
  const {data,error} = await client.from('shows').upsert(values, {onConflict:'mal_id'}).select('id,mal_id').single();
  if (error) throw error;
  if (!data?.id || data.mal_id !== values.mal_id) throw new Error('Supabase did not confirm this anime was saved. Refresh and retry the import.');
  return data;
}
export async function upsertMalTitle(input) {
  const {client} = await getServices();
  return upsertAnimeShow(client, input);
}
export async function deleteShow(client, id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid title id.');
  // RLS can filter out a DELETE without returning an error. Require a deleted
  // row before reporting success so denied writes never just hide a card.
  const {data,error} = await client.from('shows').delete().eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('This title was not deleted. It may already be removed, or your account may not have admin access. Refresh the collection and try again.');
  return data;
}
export async function deleteTitle(id) {
  const {client} = await getServices();
  return deleteShow(client, id);
}

export function subscribeTitles(onData,onError) {
  let active = true, sequence = 0;
  async function refresh() {
    const current = ++sequence;
    try {
      const {client} = await getServices();
      const data = await listShows(client);
      if (active && current === sequence) onData(data);
    } catch(error) {if (active && current === sequence) onError(error);}
  }
  refresh();
  const onFocus = () => refresh();
  if (typeof window !== 'undefined') window.addEventListener('focus',onFocus);
  return () => {active = false; sequence++; if (typeof window !== 'undefined') window.removeEventListener('focus',onFocus);};
}
export async function getTitle(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const {client} = await getServices();
  const {data,error} = await client.from('shows').select('*').eq('id',id).maybeSingle();
  if (error) throw error;
  return data ? fromShow(data) : null;
}
export function observeAdmin(onState) {
  let active = true, subscription, revision = 0;
  getServices().then(({client,config}) => {
    if (!active) return;
    const verify = async (session, current) => {
      if (!session?.user) { if (active && current === revision) onState({status:'signed-out',config}); return; }
      try {
        const {data,error} = await client.from('watchlist_admins').select('user_id').eq('user_id',session.user.id).maybeSingle();
        if (error) throw error;
        if (active && current === revision) onState({status:data ? 'signed-in' : 'unauthorized',config});
      } catch {
        if (active && current === revision) onState({status:'error',message:'Could not verify admin access. Check Supabase permissions and connection.',config});
      }
    };
    // Defer database calls outside the auth callback to avoid SDK auth deadlocks.
    const result = client.auth.onAuthStateChange((_event,session) => { const current = ++revision; setTimeout(()=>{if (active && current === revision) verify(session,current);},0); });
    subscription = result.data.subscription;
  }).catch(error => {if (active) onState({status:'setup',message:error.message});});
  return () => {active = false; revision++; subscription?.unsubscribe();};
}
export async function login(email,password) {
  const {client} = await getServices();
  const {error} = await client.auth.signInWithPassword({email,password});
  if (error) throw error;
}
export async function logout() {
  const {client} = await getServices();
  const {error} = await client.auth.signOut();
  if (error) throw error;
}
export async function publishTitle(input) {
  const {client} = await getServices();
  return insertShow(client,input);
}
