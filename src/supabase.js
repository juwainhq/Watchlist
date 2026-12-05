import {createClient} from '@supabase/supabase-js';
import {getSiteConfig, hasSupabaseConfig} from './config.js';
import {normalizePosterUrl} from './posterUrl.js';
import {validMalId, watchStatuses, needsAnimePoster} from './anime.js';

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
    ...(anime ? {malId:row.mal_id == null ? null : Number(row.mal_id), malScore:row.mal_score == null ? null : Number(row.mal_score), watchStatus:row.watch_status || '', metadataState:row.mal_metadata_state || null} : {}),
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
// Phase one deliberately writes only XML/list fields. Omitted artwork, notes
// and community ratings are never reset on a MAL-ID conflict.
export async function upsertAnimeBatch(client, inputs) {
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 100 || new Set(inputs.map(item=>Number(item?.malId))).size !== inputs.length) throw new Error('Import batches must contain 1–100 distinct MAL IDs.');
  const values = inputs.map(input => {
    if (input?.type !== 'Anime' || !validMalId(input.malId) || (input.metadataState != null && !['pending','ready','failed'].includes(input.metadataState))) throw new Error('An Anime title, MAL ID and metadata state are required.');
    const row = normalizeTitle({...input,year:'',description:'',genre:'',poster:'',rating:null,note:''});
    return {title:row.title,type:row.type,category:row.category,mal_id:row.mal_id,mal_score:row.mal_score,watch_status:row.watch_status,mal_metadata_state:input.metadataState || null};
  });
  const {data,error} = await client.from('shows').upsert(values, {onConflict:'mal_id',defaultToNull:false}).select('id,mal_id');
  if (error) throw error;
  const returned = new Map((data || []).map(row=>[row.mal_id,row.id]));
  if (returned.size !== values.length || values.some(row=>!returned.get(row.mal_id))) throw new Error('Supabase did not confirm every title in this batch. Re-import safely to retry; saved MAL IDs will not be duplicated.');
  return data;
}
export async function saveMalBatch(inputs) {
  const {client} = await getServices();
  return upsertAnimeBatch(client, inputs);
}

// Phase two is UPDATE-only and touches metadata columns, never title, category,
// personal score, watch status or notes. A deleted title cannot be recreated.
export const MAL_METADATA_SAVE_TIMEOUT = 30000;
export async function updateAnimeMetadata(client, item, details, {timeout = MAL_METADATA_SAVE_TIMEOUT} = {}) {
  const hasMalId = validMalId(item?.malId);
  const titleOnly = (item?.malId == null || item.malId === '') && typeof item?.title === 'string' && Boolean(item.title.trim()) && item.title.length <= 200;
  if (item?.type !== 'Anime' || typeof item.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id) || (!hasMalId && !titleOnly)) throw new Error('Invalid saved anime.');
  // Title-based recovery never invents/changes a MAL ID. Guard both the UUID
  // and original title so a renamed or re-identified row cannot get stale art.
  const identify = request => {
    const row = request.eq('id',item.id).eq('type','Anime');
    return hasMalId ? row.eq('mal_id',Number(item.malId)) : row.is('mal_id',null).eq('title',item.title);
  };
  const matches = row => row?.id === item.id && row.type === 'Anime' && (hasMalId ? row.mal_id === Number(item.malId) : row.mal_id == null && row.title === item.title);
  let values = {mal_metadata_state:'failed'};
  if (details) {
    if (hasMalId && Number(details.malId) !== Number(item.malId)) throw new Error('AniList returned a different MAL ID.');
    // Metadata recovery must not depend on validating an old personal score,
    // category or note. Validate only the columns this UPDATE actually writes.
    values = {mal_metadata_state:'ready'};
    const poster = normalizePosterUrl(details.poster);
    if (!normalizePosterUrl(item.poster) && poster && poster.length <= 1000) values.poster_url = poster;
    for (const [field,column,max] of [['description','description',5000],['genre','genre',1000],['year','release_year',20]]) {
      if (!item[field] && typeof details[field] === 'string' && details[field].trim()) values[column] = details[field].trim().slice(0,max);
    }
    const rating = details.rating === '' || details.rating == null ? null : Number(details.rating);
    if ((item.rating == null || item.rating === '') && Number.isFinite(rating) && rating >= 0 && rating <= 10) values.mal_rating = rating;
  }
  const write = expectedPoster => {
    let request = identify(client.from('shows').update(values));
    // A second tab may have saved/customized artwork since this snapshot.
    // Compare the stored value atomically rather than replacing newer artwork.
    if (values.poster_url) request = request.eq('poster_url',expectedPoster);
    return request.select('*').abortSignal(AbortSignal.timeout(timeout)).maybeSingle();
  };
  let {data,error,status} = await write('');
  if (error) throw Object.assign(error,{status});
  if (!data && values.poster_url) {
    const current = await identify(client.from('shows').select('*')).abortSignal(AbortSignal.timeout(timeout)).maybeSingle();
    if (current.error) throw Object.assign(current.error,{status:current.status});
    if (matches(current.data)) {
      if (normalizePosterUrl(current.data.poster_url)) return fromShow(current.data);
      // Legacy malformed URLs normalize to an empty poster too. Replace one
      // only if its exact raw value still matches; never overwrite a new URL.
      if (typeof current.data.poster_url === 'string' && current.data.poster_url !== '') {
        ({data,error,status} = await write(current.data.poster_url));
        if (error) throw Object.assign(error,{status});
      }
    }
  }
  if (!matches(data)) throw new Error('This anime was not updated. It may have been deleted/renamed, or admin access may have changed.');
  if (values.poster_url && !normalizePosterUrl(data.poster_url)) throw new Error('Supabase did not confirm the poster URL was saved. Retry missing posters to check it.');
  return fromShow(data);
}
export async function enrichMalTitle(item, details) {
  const {client} = await getServices();
  return updateAnimeMetadata(client,item,details);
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

// Public collections poll while managed artwork is pending or a saved Anime
// poster is still missing, and only in visible tabs. Idle polls back off. Saved
// posters appear without a second hundreds-title AniList queue in the public grid.
export function observeShows(load,onData,onError,{pollForMetadata = false,pollInterval = 10000,maxPollInterval = 60000,schedule = setTimeout,cancel = clearTimeout,eventTarget = globalThis.window,isVisible = () => !globalThis.document?.hidden} = {}) {
  let active = true, loading = false, timer, pending = false, delay = pollInterval, signature;
  function arm() {
    if (timer != null) cancel(timer);
    if (active && pollForMetadata && pending) timer = schedule(() => { timer = null; if (isVisible()) refresh(); else arm(); },delay);
  }
  async function refresh() {
    if (!active || loading) return;
    if (timer != null) { cancel(timer); timer = null; }
    loading = true;
    try {
      const items = await load();
      if (active) {
        // Explicit retries also cover failed/ready records with no poster, so
        // don't stop watching just because their old marker isn't pending.
        pending = items.some(item=>needsAnimePoster(item) || (item.type === 'Anime' && item.metadataState === 'pending'));
        const next = JSON.stringify(items.filter(item=>item.type === 'Anime').map(item=>[item.id,item.poster,item.metadataState]));
        delay = next === signature ? Math.min(maxPollInterval,delay * 2) : pollInterval;
        signature = next;
        onData(items);
      }
    } catch (error) { delay = Math.min(maxPollInterval,delay * 2); if (active) onError(error); }
    finally { loading = false; arm(); }
  }
  refresh();
  const onFocus = () => {signature = undefined; delay = pollInterval; refresh();};
  eventTarget?.addEventListener('focus',onFocus);
  return () => { active = false; if (timer != null) cancel(timer); eventTarget?.removeEventListener('focus',onFocus); };
}
export function subscribeTitles(onData,onError,options) {
  return observeShows(async () => { const {client} = await getServices(); return listShows(client); },onData,onError,options);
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
