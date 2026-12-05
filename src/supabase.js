import {getSiteConfig, hasSupabaseConfig} from './config.js';
import {normalizePosterUrl} from './posterUrl.js';
import {validMalId, watchStatuses, needsAnimePoster} from './anime.js';
import {findBundledTitle, applyCategoryChange, matchesCategoryChange} from './collection.js';
import {announceCategoryChange, observeLocalCategoryChanges, isTitleId} from './categoryChanges.js';
import {publicDataCache} from './publicDataCache.js';
import {creationTime} from './titleDates.js';

const toDbType = {'TV Shows':'TV Show', 'K-Dramas':'K-Drama', Movies:'Movie', Anime:'Anime'};
const fromDbType = Object.fromEntries(Object.entries(toDbType).map(([ui,db])=>[db,ui]));
const toDbCategory = {Favorites:'Favorite', Liked:'Liked', Decent:'Decent', Disliked:'Disliked'};
const fromDbCategory = Object.fromEntries(Object.entries(toDbCategory).map(([ui,db])=>[db,ui]));
let servicesPromise;
export function getServices() {
  if (!servicesPromise) servicesPromise = getSiteConfig().then(async config => {
    if (!hasSupabaseConfig(config)) throw new Error('Supabase is not configured. Set its public project URL and anon key in watchlist-config.json.');
    const {createClient} = await import('@supabase/supabase-js');
    return {client:createClient(config.supabaseUrl,config.supabaseAnonKey),config};
  }).catch(error => {servicesPromise = undefined; throw error;});
  return servicesPromise;
}
export function fromShow(row) {
  const anime = row.type === 'Anime';
  const rating = anime ? row.mal_rating : row.tmdb_rating;
  return {...(creationTime(row.created_at)!==null?{createdAt:row.created_at}:{}),id:row.id,title:row.title,type:fromDbType[row.type],group:fromDbCategory[row.category],poster:normalizePosterUrl(row.poster_url),description:row.description || '',genre:row.genre || '',rating:rating == null ? null : Number(rating),year:row.release_year || '',note:row.note || '',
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
export const SHOWS_PAGE_SIZE = 500;
async function showRows(client,fields = '*') {
  const rows = [];
  const pageSize = SHOWS_PAGE_SIZE;
  for (let offset = 0; ; offset += pageSize) {
    const {data,error} = await client.from('shows').select(fields).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}
export async function listShows(client) {
  return (await showRows(client)).map(fromShow).filter(item => item.type && item.group);
}

// Warm visits validate a small index, not hundreds of full synopses/notes.
// New/changed records alone are fetched in full; category-only moves are patched.
const showIndexFields = 'id,title,type,category,poster_url,release_year,genre,mal_id,mal_score,watch_status,mal_metadata_state';
const indexSignature = item=>JSON.stringify([item.title,item.type,item.poster,item.year,item.genre,item.malId,item.malScore,item.watchStatus,item.metadataState]);
export async function reconcileCachedShows(client,cached) {
  const index=(await showRows(client,showIndexFields)).map(fromShow).filter(item=>item.type&&item.group);
  const byId=new Map(cached.map(item=>[item.id,item]));
  const changed=index.filter(item=>!byId.has(item.id)||indexSignature(item)!==indexSignature(byId.get(item.id)));
  for(let offset=0;offset<changed.length;offset+=100){
    const ids=changed.slice(offset,offset+100).map(item=>item.id);
    const {data,error}=await client.from('shows').select('*').in('id',ids);
    if(error)throw error;
    for(const id of ids)byId.delete(id);
    for(const row of data || []){const item=fromShow(row);if(item.type&&item.group)byId.set(item.id,item);}
  }
  return index.flatMap(row=>{const item=byId.get(row.id);return item?[item.group===row.group?item:{...item,group:row.group}]:[];});
}
function replaceCachedShow(items,saved) {
  return items.some(item=>item.id===saved.id) ? items.map(item=>item.id===saved.id?saved:item) : items;
}
function patchCachedCategory(project,change) {
  if(!project || !change)return;
  if(change.kind==='saved'){
    publicDataCache.patch(project,'shows',items=>applyCategoryChange(items,change));
    publicDataCache.patch(project,`title:${change.id}`,items=>applyCategoryChange(items,change));
  }else{
    publicDataCache.patch(project,'bundled',items=>applyCategoryChange(items,change,{appendBundled:true}));
    publicDataCache.patch(project,`seed:${JSON.stringify([change.type,change.title])}`,items=>applyCategoryChange(items,change));
  }
}
function serviceSubscription(setup,onError) {
  let active=true,stop;
  getServices().then(services=>{if(active)stop=setup(services);}).catch(error=>{if(active)onError(error);});
  return ()=>{active=false;stop?.();};
}
export async function insertShow(client,input) {
  const values = normalizeTitle(input);
  const {data,error} = await client.from('shows').insert(values).select('id').single();
  if (error) {
    if (error.code === '23505' && values.mal_id) throw new Error('This MAL anime is already published. Re-import its MAL export to update its score and status, or delete it before adding it again.');
    throw error;
  }
  if (!isTitleId(data?.id)) throw new Error('Supabase did not confirm the new title was saved. Check your published titles before retrying.');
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
  const saved=await upsertAnimeShow(client,input);
  const {config}=await getServices();publicDataCache.invalidate(config.supabaseUrl,'shows');
  return saved;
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
  const saved=await upsertAnimeBatch(client,inputs);
  const {config}=await getServices();publicDataCache.invalidate(config.supabaseUrl,'shows');
  return saved;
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
  const saved=await updateAnimeMetadata(client,item,details);
  const {config}=await getServices();
  publicDataCache.patch(config.supabaseUrl,'shows',items=>replaceCachedShow(items,saved));
  publicDataCache.patch(config.supabaseUrl,`title:${item.id}`,()=>[saved]);
  return saved;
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
  const result=await deleteShow(client,id);
  const {config}=await getServices();
  publicDataCache.patch(config.supabaseUrl,'shows',items=>items.filter(item=>item.id!==id));
  publicDataCache.invalidate(config.supabaseUrl,`title:${id}`);
  return result;
}

// Public collections poll while managed artwork is pending or a saved Anime
// poster is still missing. Confirmed category events patch just the category
// immediately, then revalidate; a pre-event GET must not revert a newer rank.
export function observeShows(load,onData,onError,{pollForMetadata = false,pollInterval = 10000,maxPollInterval = 60000,schedule = setTimeout,cancel = clearTimeout,eventTarget = globalThis.window,isVisible = () => !globalThis.document?.hidden,watchChanges,applyChange = applyCategoryChange,initialData} = {}) {
  let active = true, loading = false, timer, pending = false, delay = pollInterval, signature;
  let current = initialData ?? null, revision = 0, queued = false;
  if(current){pending=current.some(item=>needsAnimePoster(item)||(item.type==='Anime'&&item.metadataState==='pending'));onData(current,{cached:true});}
  function arm() {
    if (timer != null) cancel(timer);
    if (active && pollForMetadata && pending) timer = schedule(() => { timer = null; if (isVisible()) refresh(); else arm(); },delay);
  }
  async function refresh(urgent = false) {
    if (!active) return;
    if (loading) { if (urgent) queued = true; return; }
    if (timer != null) { cancel(timer); timer = null; }
    loading = true;
    const started = revision;
    try {
      const items = await load();
      if (active && started === revision) {
        pending = items.some(item=>needsAnimePoster(item) || (item.type === 'Anime' && item.metadataState === 'pending'));
        const next = JSON.stringify(items.filter(item=>item.type === 'Anime').map(item=>[item.id,item.poster,item.metadataState]));
        delay = next === signature ? Math.min(maxPollInterval,delay * 2) : pollInterval;
        signature = next;
        current = items;
        onData(items);
      } else if (active) queued = true;
    } catch (error) { delay = Math.min(maxPollInterval,delay * 2); if (active && started === revision) onError(error); }
    finally {
      loading = false;
      if (active && queued) { queued = false; refresh(); } else arm();
    }
  }
  const changed = change => {
    if (!active) return;
    // Metadata-only UPDATEs carry the current category too. Ignore those so
    // AniList recovery doesn't trigger a full collection fetch per poster.
    if (change && current?.some(item=>matchesCategoryChange(item,change) && item.group === change.group)) return;
    revision++;
    if (current && change) {
      const next = applyChange(current,change);
      if (next !== current) { current = next; onData(next,{change:true}); }
    }
    signature = undefined; delay = pollInterval;
    refresh(true);
  };
  const stopChanges = watchChanges?.(changed);
  refresh();
  const onFocus = () => {signature = undefined; delay = pollInterval; refresh();};
  eventTarget?.addEventListener('focus',onFocus);
  eventTarget?.addEventListener('pageshow',onFocus);
  return () => {
    active = false;
    if (timer != null) cancel(timer);
    stopChanges?.();
    eventTarget?.removeEventListener('focus',onFocus);
    eventTarget?.removeEventListener('pageshow',onFocus);
  };
}

let categoryChannel = 0;
export function observeCategoryChanges(onChange,{services = getServices,eventTarget = globalThis.window} = {}) {
  let active = true, client, channel, project;
  const notify = change => { if (active) {patchCachedCategory(project,change);onChange(change);} };
  const stopLocal = observeLocalCategoryChanges(notify,{eventTarget});
  services().then(result => {
    if (!active) return;
    client = result.client; project = result.config?.supabaseUrl;
    channel = client.channel(`watchlist-categories-${++categoryChannel}`)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'shows'},payload => {
        const row = payload.new;
        if (isTitleId(row?.id) && Object.hasOwn(fromDbCategory,row.category)) notify({kind:'saved',id:row.id,group:fromDbCategory[row.category]});
      })
      .on('postgres_changes',{event:'*',schema:'public',table:'bundled_title_categories'},payload => {
        const change = fromBundledCategory(payload.new);
        if (change) notify({kind:'bundled',...change});
        else if (payload.eventType === 'DELETE') notify(null);
      })
      .subscribe(status => { if (status === 'SUBSCRIBED') notify(null); });
  }).catch(()=>{}); // Existing loaders report connection/config errors; focus refresh remains available.
  return () => {
    active = false; stopLocal();
    if (channel) Promise.resolve(client.removeChannel(channel)).catch(()=>{});
  };
}

export function subscribeTitles(onData,onError,{cache = true,...options} = {}) {
  return serviceSubscription(({client,config})=>{
    const project=config.supabaseUrl,cached=cache?publicDataCache.read(project,'shows'):null;
    const load=()=>cache?publicDataCache.request(project,'shows',async snapshot=>({
      value:snapshot?.fresh?await reconcileCachedShows(client,snapshot.value):await listShows(client),
      at:snapshot?.fresh?snapshot.at:Date.now(),
    })):listShows(client);
    return observeShows(load,(items,info)=>{
      if(!cache && !info?.cached && !info?.change)publicDataCache.write(project,'shows',items);
      onData(items,info);
    },onError,{
      ...options,initialData:cached?.value,
      watchChanges:notify=>observeCategoryChanges(change=>{if (!change || change.kind === 'saved') notify(change);}),
    });
  },onError);
}

function fromBundledCategory(row) {
  if (!row || !Object.hasOwn(fromDbType,row.type) || !Object.hasOwn(fromDbCategory,row.category)) return null;
  const type = fromDbType[row.type], group = fromDbCategory[row.category];
  return findBundledTitle(type,row.title) ? {type,title:row.title,group} : null;
}
export async function listBundledCategories(client) {
  const {data,error} = await client.from('bundled_title_categories').select('type,title,category');
  if (error) throw error;
  return (data || []).map(fromBundledCategory).filter(Boolean);
}
export function subscribeBundledCategories(onData,onError) {
  return serviceSubscription(({client,config})=>observeShows(
    ()=>publicDataCache.request(config.supabaseUrl,'bundled',async()=>({value:await listBundledCategories(client),at:Date.now()})),onData,onError,{
      initialData:publicDataCache.read(config.supabaseUrl,'bundled')?.value,
      watchChanges:notify=>observeCategoryChanges(change=>{if (!change || change.kind === 'bundled') notify(change);}),
      applyChange:(items,change)=>applyCategoryChange(items,change,{appendBundled:true}),
    }),onError);
}

export async function getBundledTitle(type,title) {
  const item = findBundledTitle(type,title);
  if (!item) return null;
  const {client,config} = await getServices();
  const key=`seed:${JSON.stringify([type,title])}`,version=publicDataCache.version(config.supabaseUrl,key);
  const {data,error} = await client.from('bundled_title_categories').select('type,title,category').eq('type',toDbType[type]).eq('title',title).maybeSingle();
  if (error) throw error;
  const saved=data?fromBundledCategory(data):null;
  if(data&&(!saved||saved.type!==type||saved.title!==title))throw new Error('Could not load the saved category.');
  const result=saved?{...item,group:saved.group}:item;
  publicDataCache.write(config.supabaseUrl,key,[result],{expectedVersion:version});
  return result;
}
export function subscribeTitle(target,onData,onError) {
  return serviceSubscription(({config})=>{
    const project=config.supabaseUrl,key=target.id!=null?`title:${target.id}`:`seed:${JSON.stringify([target.type,target.title])}`;
    let initialData=publicDataCache.read(project,key)?.value;
    if(!initialData&&target.id){const item=publicDataCache.read(project,'shows')?.value.find(item=>item.id===target.id);if(item)initialData=[item];}
    return observeShows(async () => {
      const item = target.id != null ? await getTitle(target.id) : await getBundledTitle(target.type,target.title);
      return item ? [item] : [];
    },(items,info)=>onData(items[0] || null,info),onError,{
      initialData,pollForMetadata:true,
      watchChanges:notify=>observeCategoryChanges(change=>{if (!change || matchesCategoryChange(target,change)) notify(change);}),
    });
  },onError);
}

export const CATEGORY_SAVE_TIMEOUT = 15000;
export async function updateShowCategory(client,id,group) {
  if (!isTitleId(id)) throw new Error('Invalid title id.');
  if (!Object.hasOwn(toDbCategory,group)) throw new Error('Choose Favorite, Liked, Decent or Disliked.');
  const category = toDbCategory[group];
  const {data,error} = await client.from('shows').update({category}).eq('id',id).select('*').abortSignal(AbortSignal.timeout(CATEGORY_SAVE_TIMEOUT)).maybeSingle();
  if (error) throw error;
  if (data?.id !== id || data.category !== category || !Object.hasOwn(fromDbType,data.type)) throw new Error('The category was not saved. The title may have been removed, or admin access may have changed.');
  return fromShow(data);
}
export async function upsertBundledCategory(client,item,group) {
  if (item?.id != null || !findBundledTitle(item?.type,item?.title)) throw new Error('Invalid bundled title.');
  if (!Object.hasOwn(toDbCategory,group)) throw new Error('Choose Favorite, Liked, Decent or Disliked.');
  const values = {type:toDbType[item.type],title:item.title,category:toDbCategory[group]};
  const {data,error} = await client.from('bundled_title_categories').upsert(values,{onConflict:'type,title'}).select('type,title,category').abortSignal(AbortSignal.timeout(CATEGORY_SAVE_TIMEOUT)).maybeSingle();
  if (error) throw error;
  if (data?.type !== values.type || data.title !== values.title || data.category !== values.category) throw new Error('Supabase did not confirm the category was saved. Check admin access and try again.');
  return {...item,group};
}
export async function saveTitleCategory(item,group) {
  if (!Object.hasOwn(toDbCategory,group)) throw new Error('Choose Favorite, Liked, Decent or Disliked.');
  if (item?.id != null ? !isTitleId(item.id) : !findBundledTitle(item?.type,item?.title)) throw new Error('Invalid title.');
  const {client} = await getServices();
  const saved = item.id != null ? await updateShowCategory(client,item.id,group) : await upsertBundledCategory(client,item,group);
  const change=item.id != null ? {kind:'saved',id:item.id,group:saved.group} : {kind:'bundled',type:item.type,title:item.title,group:saved.group};
  const {config}=await getServices();patchCachedCategory(config.supabaseUrl,change);
  announceCategoryChange(change);
  return saved;
}
export async function getTitle(id) {
  if (!isTitleId(id)) return null;
  const {client,config} = await getServices();
  const project=config.supabaseUrl,key=`title:${id}`,version=publicDataCache.version(project,key);
  const {data,error} = await client.from('shows').select('*').eq('id',id).maybeSingle();
  if (error) throw error;
  const item=data?fromShow(data):null;
  if(item)publicDataCache.write(project,key,[item],{expectedVersion:version});
  else publicDataCache.invalidate(project,key);
  return item;
}

export function observeAdmin(onState,{onChecking,services = getServices} = {}) {
  let active = true, subscription, revision = 0;
  services().then(({client,config}) => {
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
    const result = client.auth.onAuthStateChange((_event,session) => { if (!active) return; const current = ++revision; onChecking?.(); setTimeout(()=>{if (active && current === revision) verify(session,current);},0); });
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
  const result=await insertShow(client,input);
  const {config}=await getServices();publicDataCache.invalidate(config.supabaseUrl,'shows');
  return result;
}
