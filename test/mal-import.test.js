import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeTitle} from '../src/supabase.js';
import {groupForMalEntry, groupForMalScore, normalizeWatchStatus} from '../src/anime.js';
import {DEFAULT_MAL_IMPORT_SCOPE, MAX_MAL_FILE_SIZE, parseMalXml, planMalImport, importMalEntries} from '../src/malImport.js';

const xml = readFileSync(new URL('./fixtures/mal-anime.xml', import.meta.url),'utf8');
const parsed = () => parseMalXml(xml);
// Keep the original scored-only regression cases as well as the mixed/unscored cases below.
const scoredEntries = () => planMalImport(parsed(), 'completed').entries.filter(entry => entry.malScore != null);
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

test('import preview defaults to all watched anime, includes unscored titles and still excludes plan-to-watch', () => {
  assert.equal(DEFAULT_MAL_IMPORT_SCOPE, 'started');
  const plan = planMalImport(parsed());
  assert.equal(plan.entries.length, 8);
  assert.equal(plan.unscored, 1);
  assert.deepEqual(plan.groups, {Favorites:2,Liked:3,Decent:1,Disliked:2});
  assert.deepEqual(plan.skipped, {status:1,invalid:1,duplicates:1});
  assert.ok(!plan.entries.some(x=>x.watchStatus==='Plan to Watch'));
  assert.equal(plan.entries.find(x=>x.malId===20).group, 'Liked');
  assert.equal(plan.entries.find(x=>x.malId===20).malScore, null);
  const completed = planMalImport(parsed(),'completed');
  assert.equal(completed.entries.length, 5);
  assert.equal(completed.unscored, 1);
  assert.deepEqual(completed.groups, {Favorites:1,Liked:2,Decent:1,Disliked:1});
  assert.deepEqual(completed.skipped, {status:4,invalid:1,duplicates:1});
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

test('a scored import fetches by exact MAL IDs and writes mapped categories, scores and watch status', async () => {
  const lookups = [], writes = [], progress = [];
  const result = await importMalEntries(scoredEntries(), {lookup:async id=>{lookups.push(id);return metadata(id);},save:async input=>{writes.push(input);return saved(input);},onProgress:value=>progress.push(value)});
  assert.deepEqual(lookups, [1,5,21,19]);
  assert.deepEqual(writes.map(x=>x.group), ['Favorites','Liked','Decent','Disliked']);
  assert.ok(writes.every(x=>x.type==='Anime' && x.watchStatus==='Completed' && x.poster && x.malScore));
  assert.deepEqual(result, {added:4,updated:0,unchanged:0,failed:[],remaining:0,cancelled:false});
  assert.equal(progress.at(-1).completed, 4);
});

test('re-import is idempotent, updates changed score/status/category, and reuses existing artwork', async () => {
  const list = scoredEntries(); const existing = existingTitles(list); const writes = [];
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
  const list = scoredEntries().slice(0,2);
  const result = await importMalEntries(list, {lookup:async id=>{if(id===1) throw Object.assign(new Error('Not found'),{status:404});return metadata(id);},save:async input=>saved(input)});
  assert.equal(result.added, 1); assert.equal(result.failed.length, 1); assert.equal(result.failed[0].malId, 1); assert.equal(result.remaining, 0);
});

test('network/database failures stop safely, report partial progress and leave retries duplicate-safe', async () => {
  const writes = [];
  const result = await importMalEntries(scoredEntries(), {lookup:async id=>{if(id===5) throw new Error('Jikan unavailable'); return metadata(id);},save:async input=>{writes.push(input);return saved(input);}});
  assert.equal(result.added, 1); assert.equal(result.failed.length, 1); assert.equal(result.remaining, 2); assert.equal(writes.length, 1);
  const denied = await importMalEntries(scoredEntries(), {lookup:async id=>metadata(id),save:async()=>{throw Object.assign(new Error('Permission denied'),{code:'42501'});}});
  assert.equal(denied.added, 0); assert.equal(denied.updated, 0); assert.equal(denied.failed.length, 1); assert.equal(denied.remaining, 3);
  const unconfirmed = await importMalEntries(scoredEntries(), {lookup:async id=>metadata(id),save:async()=>null});
  assert.equal(unconfirmed.added, 0); assert.match(unconfirmed.failed[0].message, /did not confirm/);
});

test('cancellation skips queued metadata and never claims in-flight saved titles were rolled back', async () => {
  const controller = new AbortController(); controller.abort();
  const noWork = await importMalEntries(scoredEntries(), {signal:controller.signal,lookup:()=>{throw new Error('No request');},save:()=>{throw new Error('No write');}});
  assert.equal(noWork.cancelled, true); assert.equal(noWork.remaining, 4); assert.equal(noWork.added, 0);
  const stop = new AbortController(); let started, finish;
  const writing = new Promise(resolve=>{started=resolve;});
  const resultPromise = importMalEntries(scoredEntries(), {signal:stop.signal,lookup:async id=>metadata(id),save:async input=>{started();await new Promise(resolve=>{finish=resolve;});return saved(input);}});
  await writing; stop.abort(); finish();
  const result = await resultPromise;
  assert.equal(result.cancelled, true); assert.equal(result.added, 1); assert.equal(result.remaining, 3); assert.equal(result.failed.length, 0);
  const duringLookup = new AbortController();
  const cancelled = await importMalEntries(scoredEntries(), {signal:duringLookup.signal,lookup:async()=>{duringLookup.abort();duringLookup.signal.throwIfAborted();},save:()=>{throw new Error('No write');}});
  assert.equal(cancelled.added, 0); assert.equal(cancelled.remaining, 4); assert.equal(cancelled.failed.length, 0);
});


test('unscored entries use the requested watch-status categories, while every real score takes precedence', () => {
  for (const [watchStatus, group] of Object.entries({Completed:'Liked',Watching:'Liked','On Hold':'Decent',Dropped:'Disliked'})) {
    for (const malScore of [0,'0','', ' ',null,undefined]) {
      assert.equal(groupForMalEntry({malScore,watchStatus}), group, `${watchStatus}, score ${String(malScore)}`);
    }
    for (let malScore = 1; malScore <= 10; malScore++) {
      assert.equal(groupForMalEntry({malScore,watchStatus}), groupForMalScore(malScore));
    }
    for (const malScore of [-1,11,7.5,'not a score']) assert.equal(groupForMalEntry({malScore,watchStatus}), null, 'malformed scores are not treated as missing');
  }
  assert.equal(groupForMalEntry({watchStatus:'on_hold'}), 'Decent');
  assert.equal(groupForMalEntry({malScore:0,watchStatus:'4'}), 'Disliked');
  for (const watchStatus of ['Plan to Watch','6','Finished Airing','unknown']) {
    assert.equal(groupForMalEntry({malScore:0,watchStatus}), null);
    assert.equal(groupForMalEntry({malScore:9,watchStatus}), null);
  }
});

test('zero, blank and absent XML scores import for every watched status with null personal scores', async () => {
  const statuses = ['Completed','Watching','On Hold','Dropped'];
  const scoreTags = ['<my_score>0</my_score>', '<my_score/>', '', '<my_score> </my_score>'];
  const records = statuses.flatMap((status,i) => scoreTags.map((score,j) => `<anime><series_animedb_id>${100+i*4+j}</series_animedb_id><series_title>Unscored ${i}-${j}</series_title>${score}<my_status>${status}</my_status></anime>`));
  const plan = planMalImport(parseMalXml(`<myanimelist>${records.join('')}</myanimelist>`));
  assert.equal(plan.entries.length, 16);
  assert.equal(plan.unscored, 16);
  assert.deepEqual(plan.groups, {Favorites:0,Liked:8,Decent:4,Disliked:4});
  assert.deepEqual(plan.skipped, {status:0,invalid:0,duplicates:0});
  const writes = [];
  const result = await importMalEntries(plan.entries, {lookup:async id=>metadata(id),save:async input=>{
    const row = normalizeTitle(input);
    assert.equal(row.mal_score, null);
    assert.equal(row.tmdb_rating, null);
    assert.equal(row.mal_rating, 8.75, 'the community rating must not become a personal score');
    writes.push(row);return saved(input);
  }});
  assert.equal(result.added, 16);assert.equal(result.failed.length, 0);assert.equal(result.remaining, 0);
  assert.deepEqual(writes.map(row=>row.category), [...Array(8).fill('Liked'),...Array(4).fill('Decent'),...Array(4).fill('Disliked')]);
  // Runner validation also accepts raw 0/missing values, not just parser-normalized nulls.
  for (const malScore of [0,'0','',null,undefined]) {
    const direct = await importMalEntries([{malId:1,title:'Unscored',malScore,watchStatus:'Completed'}], {lookup:async id=>metadata(id),save:async input=>{assert.equal(input.malScore,null);return saved(input);}});
    assert.equal(direct.added, 1);
  }
});

test('473-title regression: all 466 previously skipped unscored anime import without duplicating the existing seven', async () => {
  const scores = [10,9,8,7,6,5,2];
  const records = Array.from({length:473}, (_,index) => {
    const score = index < 7 ? `<my_score>${scores[index]}</my_score>` : index % 3 === 0 ? '<my_score>0</my_score>' : index % 3 === 1 ? '<my_score/>' : '';
    return `<anime><series_animedb_id>${1000+index}</series_animedb_id><series_title>Regression anime ${index+1}</series_title>${score}<my_status>Completed</my_status></anime>`;
  });
  const plan = planMalImport(parseMalXml(`<myanimelist>${records.join('')}</myanimelist>`));
  assert.equal(plan.entries.length, 473);
  assert.equal(plan.unscored, 466);
  assert.deepEqual(plan.skipped, {status:0,invalid:0,duplicates:0});
  assert.deepEqual(plan.groups, {Favorites:2,Liked:468,Decent:2,Disliked:1});
  const stored = new Map(existingTitles(plan.entries.slice(0,7)).map(item=>[item.malId,item]));
  let lookups = 0, writes = 0;
  const settings = {existing:[...stored.values()],lookup:async id=>{lookups++;return metadata(id);},save:async input=>{
    writes++;
    assert.equal(normalizeTitle(input).mal_score,null);
    const result = saved(input);
    stored.set(input.malId,{...input,id:result.id});
    return result;
  }};
  const first = await importMalEntries(plan.entries, settings);
  assert.deepEqual(first, {added:466,updated:0,unchanged:7,failed:[],remaining:0,cancelled:false});
  assert.equal(stored.size, 473);assert.equal(lookups,466);assert.equal(writes,466);
  assert.ok([...stored.values()].slice(0,7).every(item=>item.note==='Keep my hand-written note.'));
  const again = await importMalEntries(plan.entries, {...settings,existing:[...stored.values()]});
  assert.deepEqual(again, {added:0,updated:0,unchanged:473,failed:[],remaining:0,cancelled:false});
  assert.equal(lookups,466);assert.equal(writes,466);
});

test('re-import updates categories when an unscored status changes or a personal score is added/removed', async () => {
  let previous = {...metadata(1),id:'saved-1',title:'A watched anime',group:'Liked',malScore:null,watchStatus:'Completed',note:'Keep this note.'};
  for (const [malScore,watchStatus,group] of [[0,'On Hold','Decent'],['','Dropped','Disliked'],[9,'Dropped','Favorites'],[null,'Dropped','Disliked'],[undefined,'Watching','Liked']]) {
    const result = await importMalEntries([{malId:1,title:previous.title,malScore,watchStatus}], {existing:[previous],lookup:async()=>{throw new Error('Keep existing artwork');},save:async input=>{
      assert.equal(input.group,group);
      assert.equal(input.malScore,malScore===9 ? 9 : null);
      assert.equal(normalizeTitle(input).mal_score,malScore===9 ? 9 : null);
      previous = {...previous,...input,note:previous.note};
      return saved(input);
    }});
    assert.equal(result.updated,1);assert.equal(result.added,0);assert.equal(result.failed.length,0);
    assert.equal(previous.note,'Keep this note.');
  }
});
