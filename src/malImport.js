import {XMLParser, XMLValidator} from 'fast-xml-parser';
import {groupForMalEntry, groupForMalScore, normalizeWatchStatus, validMalId} from './anime.js';
import {animeDetails} from './jikan.js';
import {upsertMalTitle} from './supabase.js';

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

const importFields = ['title','year','description','genre','poster','rating','group','malScore','watchStatus'];
const sameImport = (previous, next) => previous && importFields.every(key => String(previous[key] ?? '') === String(next[key] ?? ''));

// Sequential, cancellable, and resumable by re-importing the file. The database
// unique MAL ID + upsert is the final duplicate guard, even across browser tabs.
// Writes in flight are allowed to finish so the result never claims rollback.
export async function importMalEntries(entries, {existing = [], signal, onProgress = () => {}, lookup = animeDetails, save = upsertMalTitle} = {}) {
  if (!Array.isArray(entries) || entries.length > MAX_ENTRIES || entries.some(entry => !validMalId(entry.malId) || !entry.title?.trim() || !groupForMalEntry(entry))) throw new Error('The import contains invalid entries. Choose the MAL export again.');
  const known = new Map(existing.filter(item => item.type === 'Anime' && validMalId(item.malId)).map(item => [Number(item.malId), item]));
  const result = {added:0, updated:0, unchanged:0, failed:[], remaining:entries.length, cancelled:false};
  let completed = 0;
  for (const entry of entries) {
    if (signal?.aborted) { result.cancelled = true; break; }
    const previous = known.get(entry.malId);
    let stage = 'details';
    onProgress({completed, total:entries.length, title:entry.title, stage});
    try {
      // Existing metadata and hand-written notes survive score/status updates.
      // Newly imported or poster-less records get Jikan details by exact MAL ID.
      const metadata = previous?.poster ? previous : await lookup(entry.malId, signal);
      signal?.throwIfAborted();
      const next = {
        title:entry.title, type:'Anime', group:groupForMalEntry(entry), malId:entry.malId,
        malScore:groupForMalScore(entry.malScore) ? Number(entry.malScore) : null, watchStatus:normalizeWatchStatus(entry.watchStatus),
        year:metadata.year || '', genre:metadata.genre || '', description:metadata.description || '', poster:metadata.poster || '', rating:metadata.rating ?? '', note:'',
      };
      if (sameImport(previous, next)) result.unchanged++;
      else {
        stage = 'saving';
        onProgress({completed, total:entries.length, title:entry.title, stage});
        const saved = await save(next);
        if (!saved?.id) throw new Error('The database did not confirm this title was saved.');
        known.set(entry.malId, {...next, id:saved.id});
        if (previous) result.updated++; else result.added++;
      }
      completed++;
    } catch (error) {
      if (signal?.aborted && stage !== 'saving') { result.cancelled = true; break; }
      result.failed.push({malId:entry.malId, title:entry.title, message:error.message || 'This title could not be imported.'});
      completed++;
      // A removed MAL ID need not block other titles. Stop on network/auth/write
      // errors rather than hammering a failed service with the rest of the list.
      if (stage !== 'details' || error.status !== 404) break;
    }
    onProgress({completed, total:entries.length, title:entry.title, stage:'done'});
  }
  result.remaining = entries.length - completed;
  result.cancelled ||= Boolean(signal?.aborted);
  return result;
}
