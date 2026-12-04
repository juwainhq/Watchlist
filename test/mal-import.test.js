import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {groupForMalScore, normalizeWatchStatus} from '../src/anime.js';
import {MAX_MAL_FILE_SIZE, parseMalXml, planMalImport, importMalEntries} from '../src/malImport.js';

const xml = readFileSync(new URL('./fixtures/mal-anime.xml', import.meta.url),'utf8');
const parsed = () => parseMalXml(xml);
const entries = () => planMalImport(parsed()).entries;
const metadata = id => ({malId:id,title:`Jikan ${id}`,type:'Anime',year:'1998',description:'A synopsis.',genre:'Action',poster:`https://cdn.myanimelist.net/images/anime/${id}.jpg`,rating:8.75});
const saved = input => ({id:`saved-${input.malId}`, mal_id:input.malId});
const existingTitles = list => list.map(entry => ({...metadata(entry.malId),...entry,id:`saved-${entry.malId}`,note:'Keep my hand-written note.'}));

test('all MAL personal-score boundaries map exactly; zero/blank are unscored, not Disliked', () => {
  assert.deepEqual(Array.from({length:10},(_,i)=>groupForMalScore(i+1)), ['Disliked','Disliked','Disliked','Disliked','Decent','Decent','Liked','Liked','Favorites','Favorites']);
  assert.equal(groupForMalScore('9'), 'Favorites');
  for (const score of [0,'0','',null,undefined,-1,11,8.5,'not a score']) assert.equal(groupForMalScore(score), null);
  assert.deepEqual(['1','2','3','4','6','on_hold','Plan-To-Watch'].map(normalizeWatchStatus), ['Watching','Completed','On Hold','Dropped','Plan to Watch','On Hold','Plan to Watch']);
});

test('MAL XML supports CDATA, Unicode, entities, numeric statuses and duplicate MAL IDs', () => {
  const data = parsed();
  assert.equal(data.username, 'sample-curator'); assert.equal(data.total, 11);
  assert.equal(data.entries.length, 9); assert.equal(data.invalid, 1); assert.equal(data.duplicates, 1);
  assert.equal(data.entries.find(x=>x.malId===5).title, 'Story & Sequel');
  assert.equal(data.entries.find(x=>x.malId===5).malScore, 7, 'last duplicate entry wins');
  assert.equal(data.entries.find(x=>x.malId===21).title, 'ワンピース');
  assert.equal(data.entries.find(x=>x.malId===20).malScore, null);
  assert.doesNotMatch(JSON.stringify(data), /private comment|private-tag|user_id|comments|tags/);
});

test('import preview defaults to completed/scored titles, with an explicit other-watched scope', () => {
  const plan = planMalImport(parsed());
  assert.equal(plan.entries.length, 4);
  assert.deepEqual(plan.groups, {Favorites:1,Liked:1,Decent:1,Disliked:1});
  assert.deepEqual(plan.skipped, {status:4,unscored:1,invalid:1,duplicates:1});
  const allWatched = planMalImport(parsed(),'started');
  assert.equal(allWatched.entries.length, 7);
  assert.ok(!allWatched.entries.some(x=>x.watchStatus==='Plan to Watch'));
  assert.ok(!allWatched.entries.some(x=>x.malScore==null));
  assert.throws(() => planMalImport(parsed(),'all'), /scope/);
});

test('malformed/foreign/oversized XML and DTD/entity declarations are rejected before any request', () => {
  for (const value of ['', '<myanimelist><anime></myanimelist>', '<html><p>No</p></html>', '<myanimelist><myinfo><user_export_type>2</user_export_type></myinfo><manga/></myanimelist>', '<!DOCTYPE myanimelist SYSTEM "https://example.com/private"><myanimelist/>', '<!ENTITY secret "do not resolve"><myanimelist/>']) assert.throws(() => parseMalXml(value), /XML|export|anime/i);
  assert.throws(() => parseMalXml('x'.repeat(MAX_MAL_FILE_SIZE + 1)), /too large/);
  assert.throws(() => parseMalXml(`<myanimelist>${'<anime/>'.repeat(10001)}</myanimelist>`), /10,000/);
  assert.equal(planMalImport(parseMalXml('<myanimelist><myinfo><user_export_type>1</user_export_type></myinfo></myanimelist>')).entries.length, 0);
  const invalid = parseMalXml('<myanimelist><anime><series_animedb_id>1</series_animedb_id><series_title>A</series_title><my_score>7.5</my_score><my_status>Completed</my_status></anime></myanimelist>');
  assert.equal(invalid.invalid, 1);
});

test('a full import fetches by exact MAL IDs and writes mapped categories, scores and watch status', async () => {
  const lookups = [], writes = [], progress = [];
  const result = await importMalEntries(entries(), {lookup:async id=>{lookups.push(id);return metadata(id);},save:async input=>{writes.push(input);return saved(input);},onProgress:value=>progress.push(value)});
  assert.deepEqual(lookups, [1,5,21,19]);
  assert.deepEqual(writes.map(x=>x.group), ['Favorites','Liked','Decent','Disliked']);
  assert.ok(writes.every(x=>x.type==='Anime' && x.watchStatus==='Completed' && x.poster && x.malScore));
  assert.deepEqual(result, {added:4,updated:0,unchanged:0,failed:[],remaining:0,cancelled:false});
  assert.equal(progress.at(-1).completed, 4);
});

test('re-import is idempotent, updates changed score/status/category, and reuses existing artwork', async () => {
  const list = entries(); const existing = existingTitles(list); const writes = [];
  const settings = {existing,lookup:async()=>{throw new Error('Existing artwork must be retained');},save:async input=>{writes.push(input);return saved(input);}};
  const repeat = await importMalEntries(list, settings);
  assert.equal(repeat.unchanged, 4); assert.equal(writes.length, 0);
  const updated = await importMalEntries([{...list[0],malScore:4,watchStatus:'Dropped'}, ...list.slice(1)], settings);
  assert.equal(updated.updated, 1); assert.equal(updated.added, 0); assert.equal(updated.unchanged, 3);
  assert.equal(writes[0].group, 'Disliked'); assert.equal(writes[0].malScore, 4); assert.equal(writes[0].watchStatus, 'Dropped');
  assert.equal(writes[0].poster, existing[0].poster);
  assert.equal(existing[0].note, 'Keep my hand-written note.');
});

test('missing Jikan IDs are reported but do not prevent other anime from being imported', async () => {
  const list = entries().slice(0,2);
  const result = await importMalEntries(list, {lookup:async id=>{if(id===1) throw Object.assign(new Error('Not found'),{status:404});return metadata(id);},save:async input=>saved(input)});
  assert.equal(result.added, 1); assert.equal(result.failed.length, 1); assert.equal(result.failed[0].malId, 1); assert.equal(result.remaining, 0);
});

test('network/database failures stop safely, report partial progress and leave retries duplicate-safe', async () => {
  const writes = [];
  const result = await importMalEntries(entries(), {lookup:async id=>{if(id===5) throw new Error('Jikan unavailable'); return metadata(id);},save:async input=>{writes.push(input);return saved(input);}});
  assert.equal(result.added, 1); assert.equal(result.failed.length, 1); assert.equal(result.remaining, 2); assert.equal(writes.length, 1);
  const denied = await importMalEntries(entries(), {lookup:async id=>metadata(id),save:async()=>{throw Object.assign(new Error('Permission denied'),{code:'42501'});}});
  assert.equal(denied.added, 0); assert.equal(denied.updated, 0); assert.equal(denied.failed.length, 1); assert.equal(denied.remaining, 3);
  const unconfirmed = await importMalEntries(entries(), {lookup:async id=>metadata(id),save:async()=>null});
  assert.equal(unconfirmed.added, 0); assert.match(unconfirmed.failed[0].message, /did not confirm/);
});

test('cancellation skips queued metadata and never claims in-flight saved titles were rolled back', async () => {
  const controller = new AbortController(); controller.abort();
  const noWork = await importMalEntries(entries(), {signal:controller.signal,lookup:()=>{throw new Error('No request');},save:()=>{throw new Error('No write');}});
  assert.equal(noWork.cancelled, true); assert.equal(noWork.remaining, 4); assert.equal(noWork.added, 0);
  const stop = new AbortController(); let started, finish;
  const writing = new Promise(resolve=>{started=resolve;});
  const resultPromise = importMalEntries(entries(), {signal:stop.signal,lookup:async id=>metadata(id),save:async input=>{started();await new Promise(resolve=>{finish=resolve;});return saved(input);}});
  await writing; stop.abort(); finish();
  const result = await resultPromise;
  assert.equal(result.cancelled, true); assert.equal(result.added, 1); assert.equal(result.remaining, 3); assert.equal(result.failed.length, 0);
  const duringLookup = new AbortController();
  const cancelled = await importMalEntries(entries(), {signal:duringLookup.signal,lookup:async()=>{duringLookup.abort();duringLookup.signal.throwIfAborted();},save:()=>{throw new Error('No write');}});
  assert.equal(cancelled.added, 0); assert.equal(cancelled.remaining, 4); assert.equal(cancelled.failed.length, 0);
});
