import {XMLParser, XMLValidator} from 'fast-xml-parser';
import {groupForMalEntry, groupForMalScore, needsAnimeMetadata, normalizeWatchStatus, validMalId} from './anime.js';
import {animeDetails} from './jikan.js';
import {saveMalBatch, enrichMalTitle} from './supabase.js';

export const MAX_MAL_FILE_SIZE = 10 * 1024 * 1024;
export const DEFAULT_MAL_IMPORT_SCOPE = 'started';
const MAX_ENTRIES = 10000;

// Parse locally. In particular, never resolve DTDs/custom entities or copy XML
// comments, tags, dates or account identifiers into the public collection.
export function parseMalXml(xml) {
  if (typeof xml !== 'string' || !xml.trim()) throw new Error('Choose a MyAnimeList anime XML export.');
  if (xml.length > MAX_MAL_FILE_SIZE) throw new Error('The XML file is too large (maximum 10 MB).');
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('XML with DTDs or custom entities is not supported. Use an unmodified MAL export.');
  if (XMLValidator.validate(xml) !== true) throw new Error('This is not valid XML. Unzip the MAL export first and choose the .xml file.');
  let root;
  try {
    const parser = new XMLParser({ignoreAttributes:true, parseTagValue:false, trimValues:true, processEntities:true, isArray:name => name === 'anime'});
    root = parser.parse(xml).myanimelist;
  } catch { throw new Error('Could not read this MAL export. Choose an unmodified anime XML export.'); }
  if (!root || typeof root !== 'object' || (root.myinfo?.user_export_type && root.myinfo.user_export_type !== '1') || root.manga) throw new Error('Choose an anime export from MyAnimeList, not a manga list or another XML file.');
  const rows = root.anime || [];
  if (!Array.isArray(rows) || rows.length > MAX_ENTRIES) throw new Error('Import at most 10,000 anime per export.');
  if (!rows.length && !root.myinfo) throw new Error('This XML does not contain a MAL anime list.');
  const entries = new Map();
  let invalid = 0, duplicates = 0;
  for (const row of rows) {
    const id = typeof row?.series_animedb_id === 'string' ? row.series_animedb_id.trim() : '';
    const title = typeof row?.series_title === 'string' ? row.series_title.trim() : '';
    const rawScore = row?.my_score;
    const score = rawScore === '' || rawScore == null ? 0 : /^\d{1,2}$/.test(rawScore) ? Number(rawScore) : NaN;
    const status = normalizeWatchStatus(row?.my_status);
    if (!validMalId(id) || !title || !Number.isInteger(score) || score < 0 || score > 10 || !status) { invalid++; continue; }
    const malId = Number(id);
    if (entries.has(malId)) duplicates++;
    entries.set(malId, {malId, title:title.slice(0, 200), malScore:score || null, watchStatus:status});
  }
  return {username:typeof root.myinfo?.user_name === 'string' ? root.myinfo.user_name.slice(0, 100) : '', entries:[...entries.values()], total:rows.length, invalid, duplicates};
}

export function planMalImport(parsed, scope = DEFAULT_MAL_IMPORT_SCOPE) {
  if (!['completed','started'].includes(scope)) throw new Error('Choose a valid MAL import scope.');
  const skipped = {status:0, invalid:parsed.invalid, duplicates:parsed.duplicates};
  const entries = [];
  for (const entry of parsed.entries) {
    if (entry.watchStatus === 'Plan to Watch' || (scope === 'completed' && entry.watchStatus !== 'Completed')) { skipped.status++; continue; }
    const group = groupForMalEntry(entry);
    if (!group) { skipped.invalid++; continue; }
    entries.push({...entry, group});
  }
  return {entries, skipped, unscored:entries.filter(entry => !groupForMalScore(entry.malScore)).length, groups:Object.fromEntries(['Favorites','Liked','Decent','Disliked'].map(group => [group, entries.filter(entry => entry.group === group).length]))};
}

export const MAL_SAVE_BATCH_SIZE = 100;
export const MAL_DETAILS_BATCH_SIZE = 5;
export const MAL_DETAILS_BATCH_DELAY = 1000;
const importFields = ['title','group','malScore','watchStatus','metadataState'];
const sameImport = (previous, next) => previous && importFields.every(key => String(previous[key] ?? '') === String(next[key] ?? ''));

// Phase 1 has NO metadata lookup or rate-limit delay. Only confirmed bulk
// writes advance the saved counter. Retrying uses the database's unique MAL ID.
export async function importMalEntries(entries, {existing = [], signal, onProgress = () => {}, saveBatch = saveMalBatch} = {}) {
  if (!Array.isArray(entries) || entries.length > MAX_ENTRIES || new Set(entries.map(entry=>Number(entry?.malId))).size !== entries.length || entries.some(entry => !entry || !validMalId(entry.malId) || (typeof entry.title !== 'string' || !entry.title.trim() || entry.title.trim().length > 200) || !groupForMalEntry(entry))) throw new Error('The import contains invalid entries. Choose the MAL export again.');
  const result = {added:0, updated:0, unchanged:0, failed:[], remaining:entries.length, cancelled:false, items:[]};
  if (signal?.aborted) { result.cancelled = true; return result; }
  const known = new Map(existing.filter(item => item.type === 'Anime' && validMalId(item.malId)).map(item => [Number(item.malId), item]));
  const changed = [];
  for (const entry of entries) {
    const previous = known.get(Number(entry.malId));
    const next = {
      ...previous, title:entry.title, type:'Anime', group:groupForMalEntry(entry), malId:Number(entry.malId),
      malScore:groupForMalScore(entry.malScore) ? Number(entry.malScore) : null, watchStatus:normalizeWatchStatus(entry.watchStatus),
      year:previous?.year || '', genre:previous?.genre || '', description:previous?.description || '', poster:previous?.poster || '', rating:previous?.rating ?? null, note:previous?.note || '',
      metadataState:!previous || needsAnimeMetadata(previous) ? 'pending' : previous.metadataState || null,
    };
    if (sameImport(previous, next)) { result.unchanged++; result.items.push(previous); }
    else changed.push(next);
  }
  const progress = title => onProgress({completed:result.added + result.updated + result.unchanged,total:entries.length,failed:result.failed.length,stage:'saving',title});
  progress('');
  for (let offset = 0; offset < changed.length; offset += MAL_SAVE_BATCH_SIZE) {
    if (signal?.aborted) { result.cancelled = true; break; }
    const batch = changed.slice(offset,offset + MAL_SAVE_BATCH_SIZE);
    try {
      // Do not abort an in-flight write: wait for its confirmation so stopping
      // cannot misreport a committed batch as rolled back.
      const saved = await saveBatch(batch);
      const ids = new Map((saved || []).map(row=>[Number(row.mal_id),row.id]));
      if (ids.size !== batch.length || batch.some(item=>!ids.get(item.malId))) throw new Error('The database did not confirm every title in this batch. Re-import safely to retry.');
      for (const item of batch) {
        result.items.push({...item,id:ids.get(item.malId)});
        if (known.has(item.malId)) result.updated++; else result.added++;
      }
    } catch (error) {
      result.failed.push(...batch.map(item=>({malId:item.malId,title:item.title,message:error.message || 'This batch could not be saved.'})));
      progress(batch[0].title);
      break;
    }
    progress(batch.at(-1).title);
  }
  result.remaining = entries.length - result.items.length - result.failed.length;
  result.cancelled ||= Boolean(signal?.aborted);
  return result;
}

export function waitForMalBatch(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort',abort); resolve(); },ms);
    signal?.addEventListener('abort',abort,{once:true});
  });
}

const accessError = error => ['42501','PGRST301'].includes(error?.code) || [401,403,429,503].includes(error?.status);

// Phase 2 runs independently AFTER title import resolves. At most five jobs
// are outstanding; Jikan's shared per-request limiter still protects 3/s and
// 60/min quotas inside each batch, followed by a 1s pause between batches.
export async function enrichMalEntries(items, {signal,onProgress = () => {},onBatch = () => {},lookup = animeDetails,update = enrichMalTitle,sleep = waitForMalBatch} = {}) {
  const queue = [...new Map(items.filter(needsAnimeMetadata).map(item=>[item.id,item])).values()];
  const result = {updated:0,failed:[],remaining:queue.length,cancelled:false,paused:false};
  const progress = (stage,title = '') => onProgress({completed:result.updated + result.failed.length,total:queue.length,updated:result.updated,failed:result.failed.length,stage,title});
  progress('details');
  for (let offset = 0; offset < queue.length; offset += MAL_DETAILS_BATCH_SIZE) {
    if (signal?.aborted) break;
    if (offset) {
      progress('waiting');
      try { await sleep(MAL_DETAILS_BATCH_DELAY,signal); }
      catch (error) { if (!signal?.aborted) throw error; break; }
    }
    if (signal?.aborted) break;
    const records = [];
    const outcomes = await Promise.all(queue.slice(offset,offset + MAL_DETAILS_BATCH_SIZE).map(async item => {
      let writing = false;
      try {
        signal?.throwIfAborted();
        const details = await lookup(item.malId,signal);
        signal?.throwIfAborted();
        writing = true;
        const saved = await update(item,details);
        if (!saved?.id || saved.id !== item.id) throw new Error('The database did not confirm this metadata update.');
        records.push(saved); result.updated++;
        progress('details',item.title);
        return {ok:true};
      } catch (error) {
        if (signal?.aborted && !writing) return {cancelled:true};
        let message = error.message || 'Details could not be loaded.';
        if (!writing) {
          try { const failed = await update(item,null); if (failed?.id === item.id) records.push(failed); }
          catch (writeError) { message += ` ${writeError.message || 'Could not record the metadata error.'}`; result.paused ||= accessError(writeError); }
        }
        result.failed.push({malId:item.malId,title:item.title,message});
        result.paused ||= accessError(error);
        progress('details',item.title);
        return {error};
      }
    }));
    if (records.length) onBatch(records);
    // Pause a service-wide outage rather than spend minutes retrying every ID.
    if (outcomes.every(outcome=>outcome.error && outcome.error.status !== 404)) result.paused = true;
    if (result.paused || signal?.aborted) break;
  }
  result.cancelled = Boolean(signal?.aborted);
  result.remaining = queue.length - result.updated - result.failed.length;
  progress('done');
  return result;
}
