import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeTitle} from '../src/supabase.js';
import {createAniListClient} from '../src/anilist.js';
import {groupForMalEntry, groupForMalScore, normalizeWatchStatus, needsAnimeMetadata, needsAnimePoster} from '../src/anime.js';
import {DEFAULT_MAL_IMPORT_SCOPE, MAX_MAL_FILE_SIZE, parseMalXml, planMalImport, importMalEntries, enrichMalEntries, waitForMalBatch, MAL_SAVE_BATCH_SIZE, MAL_DETAILS_BATCH_SIZE, MAL_DETAILS_BATCH_DELAY} from '../src/malImport.js';

const xml = readFileSync(new URL('./fixtures/mal-anime.xml', import.meta.url),'utf8');
const parsed = () => parseMalXml(xml);
// Keep the original scored-only regression cases as well as the mixed/unscored cases below.
const scoredEntries = () => planMalImport(parsed(), 'completed').entries.filter(entry => entry.malScore != null);
const metadata = id => ({malId:id,title:`AniList ${id}`,type:'Anime',year:'1998',description:'A synopsis.',genre:'Action',poster:`https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/${id}.jpg`,rating:8.75});
const saved = input => ({id:`saved-${input.malId}`, mal_id:input.malId});
const savedBatch = async inputs => inputs.map(saved);
const counts = ({items,...result}) => result;
const enrichmentCounts = ({posters,withoutPoster,pauseReason,...result}) => result;
const records = length => Array.from({length},(_,i)=>({malId:1000+i,title:`XML anime ${i+1}`,malScore:null,watchStatus:'Completed'}));
const missingDetails = length => records(length).map(entry=>({...entry,...saved(entry),group:'Liked',type:'Anime',poster:'',description:'',genre:'',year:'',rating:null,note:'Do not touch.',metadataState:'pending'}));
const updatedMetadata = async (item,details) => ({...item,...(details ? {poster:details.poster,description:details.description,genre:details.genre,year:details.year,rating:details.rating} : {}),metadataState:details ? 'ready' : 'failed'});
const existingTitles = list => list.map(entry => ({...metadata(entry.malId),...entry,id:`saved-${entry.malId}`,note:'Keep my hand-written note.',metadataState:null}));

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

test('the fast phase saves XML titles, scores and statuses without fetching any AniList metadata', async () => {
  const writes = [], progress = [];
  const result = await importMalEntries(scoredEntries(), {saveBatch:async batch=>{writes.push(...batch);return savedBatch(batch);},onProgress:value=>progress.push(value)});
  assert.deepEqual(writes.map(x=>x.malId), [1,5,21,19]);
  assert.deepEqual(writes.map(x=>x.title), scoredEntries().map(x=>x.title), 'keep XML titles, not AniList English aliases');
  assert.deepEqual(writes.map(x=>x.group), ['Favorites','Liked','Decent','Disliked']);
  assert.ok(writes.every(x=>x.type==='Anime' && x.watchStatus==='Completed' && !x.poster && x.rating===null && x.malScore && x.metadataState==='pending'));
  assert.deepEqual(counts(result), {added:4,updated:0,unchanged:0,failed:[],remaining:0,cancelled:false});
  assert.equal(result.items.length,4);
  assert.ok(result.items.every(x=>x.id && needsAnimeMetadata(x)));
  assert.deepEqual(progress.map(x=>x.completed), [0,4]);
  assert.ok(progress.every(x=>x.stage==='saving'));
});

test('re-import is idempotent, updates changed score/status/category, and reuses existing artwork', async () => {
  const list = scoredEntries(); const existing = existingTitles(list); const writes = [];
  const settings = {existing,saveBatch:async batch=>{writes.push(...batch);return savedBatch(batch);}};
  const repeat = await importMalEntries(list, settings);
  assert.equal(repeat.unchanged, 4); assert.equal(writes.length, 0);
  const updated = await importMalEntries([{...list[0],malScore:4,watchStatus:'Dropped'}, ...list.slice(1)], settings);
  assert.equal(updated.updated, 1); assert.equal(updated.added, 0); assert.equal(updated.unchanged, 3);
  assert.equal(writes[0].group, 'Disliked'); assert.equal(writes[0].malScore, 4); assert.equal(writes[0].watchStatus, 'Dropped');
  assert.equal(writes[0].poster, existing[0].poster);
  assert.equal(writes[0].metadataState,null);
  assert.equal(existing[0].note, 'Keep my hand-written note.');
});

test('an anime missing on AniList only fails background metadata; both XML entries are already saved', async () => {
  const initial = await importMalEntries(scoredEntries().slice(0,2), {saveBatch:savedBatch});
  assert.equal(initial.added,2); assert.equal(initial.failed.length,0);
  const writes = [];
  const background = await enrichMalEntries(initial.items,{lookup:async ({malId:id})=>{if(id===1) throw Object.assign(new Error('Not found'),{status:404});return metadata(id);},update:async(item,details)=>{const result=await updatedMetadata(item,details);writes.push(result);return result;}});
  assert.deepEqual(enrichmentCounts(background),{updated:1,failed:[{malId:1,title:initial.items[0].title,message:'AniList: Not found'}],remaining:0,cancelled:false,paused:false});
  assert.equal(writes.find(item=>item.malId===1).metadataState,'failed');
  assert.equal(writes.find(item=>item.malId===5).metadataState,'ready');
  assert.ok(writes.every(item=>item.malScore && item.watchStatus==='Completed' && item.title===initial.items.find(entry=>entry.malId===item.malId).title));
  assert.equal(initial.added,2,'metadata errors cannot roll back or recategorize XML saves');
});

test('bulk database failures report only confirmed saves and leave unattempted batches duplicate-safe to retry', async () => {
  const stored = new Map(), sizes = [], progress = [];
  const list = records(250);
  const result = await importMalEntries(list,{saveBatch:async batch=>{
    sizes.push(batch.length);
    if (sizes.length===2) throw new Error('Database unavailable');
    for (const item of batch) stored.set(item.malId,{...item,...saved(item)});
    return savedBatch(batch);
  },onProgress:value=>progress.push(value)});
  assert.deepEqual(sizes,[100,100]);
  assert.equal(result.added,100);assert.equal(result.failed.length,100);assert.equal(result.remaining,50);
  assert.equal(result.items.length,100);assert.deepEqual(progress.map(x=>x.completed),[0,100,100]);
  const retry = await importMalEntries(list,{existing:[...stored.values()],saveBatch:async batch=>{for(const item of batch) stored.set(item.malId,{...item,...saved(item)});return savedBatch(batch);}});
  assert.equal(retry.unchanged,100);assert.equal(retry.added,150);assert.equal(stored.size,250);
  assert.equal(retry.failed.length,0);assert.equal(retry.remaining,0);
  const denied = await importMalEntries(scoredEntries(),{saveBatch:async()=>{throw Object.assign(new Error('Permission denied'),{code:'42501'});}});
  assert.equal(denied.added,0);assert.equal(denied.failed.length,4);assert.equal(denied.remaining,0);
  for (const response of [null,[],[{id:'only-one',mal_id:1}]]) {
    const unconfirmed = await importMalEntries(scoredEntries(),{saveBatch:async()=>response});
    assert.equal(unconfirmed.added,0);assert.equal(unconfirmed.items.length,0);assert.match(unconfirmed.failed[0].message,/did not confirm/);
  }
});

test('cancellation never aborts or misreports an in-flight database save batch', async () => {
  const controller = new AbortController(); controller.abort();
  const noWork = await importMalEntries(scoredEntries(),{signal:controller.signal,saveBatch:()=>{throw new Error('No write');}});
  assert.equal(noWork.cancelled,true);assert.equal(noWork.remaining,4);assert.equal(noWork.added,0);
  const stop = new AbortController(); let started, finish;
  const writing = new Promise(resolve=>{started=resolve;});
  const resultPromise = importMalEntries(records(151),{signal:stop.signal,saveBatch:async batch=>{started();await new Promise(resolve=>{finish=resolve;});return savedBatch(batch);}});
  await writing;stop.abort();finish();
  const result = await resultPromise;
  assert.equal(result.cancelled,true);assert.equal(result.added,100);assert.equal(result.remaining,51);assert.equal(result.failed.length,0);
  assert.equal(result.items.length,100);
});

test('invalid/direct duplicate entries reject before any database request', async () => {
  let writes=0;
  const settings={saveBatch:async()=>{writes++;return [];}};
  for(const list of [[{...records(1)[0],watchStatus:'Plan to Watch'}],[{...records(1)[0],malScore:11}],[{...records(1)[0],title:3}],[null],[records(1)[0],{...records(1)[0],malId:'1000'}]]) await assert.rejects(()=>importMalEntries(list,settings),/invalid entries/);
  assert.equal(writes,0);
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
  const result = await importMalEntries(plan.entries, {saveBatch:async batch=>{
    for (const input of batch) {
    const row = normalizeTitle(input);
    assert.equal(row.mal_score, null);
    assert.equal(row.tmdb_rating, null);
    assert.equal(row.mal_rating, null, 'community metadata is not fetched in the database phase');
    writes.push(row);
    }
    return savedBatch(batch);
  }});
  assert.equal(result.added, 16);assert.equal(result.failed.length, 0);assert.equal(result.remaining, 0);
  assert.deepEqual(writes.map(row=>row.category), [...Array(8).fill('Liked'),...Array(4).fill('Decent'),...Array(4).fill('Disliked')]);
  // Runner validation also accepts raw 0/missing values, not just parser-normalized nulls.
  for (const malScore of [0,'0','',null,undefined]) {
    const direct = await importMalEntries([{malId:1,title:'Unscored',malScore,watchStatus:'Completed'}], {saveBatch:async batch=>{assert.equal(batch[0].malScore,null);return savedBatch(batch);}});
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
  let writes = 0; const sizes = [], progress = [];
  const settings = {existing:[...stored.values()],onProgress:value=>progress.push(value),saveBatch:async batch=>{
    sizes.push(batch.length);
    for(const input of batch) {
    writes++;
    assert.equal(normalizeTitle(input).mal_score,null);
    const result = saved(input);
    stored.set(input.malId,{...input,id:result.id});
    }
    return savedBatch(batch);
  }};
  const first = await importMalEntries(plan.entries, settings);
  assert.deepEqual(counts(first), {added:466,updated:0,unchanged:7,failed:[],remaining:0,cancelled:false});
  assert.equal(stored.size,473);assert.equal(writes,466);
  assert.deepEqual(sizes,[100,100,100,100,66]);
  assert.deepEqual(progress.map(x=>x.completed),[7,107,207,307,407,473]);
  assert.ok([...stored.values()].slice(7).every(item=>item.metadataState==='pending' && !item.poster));
  assert.ok([...stored.values()].slice(0,7).every(item=>item.note==='Keep my hand-written note.'));
  const again = await importMalEntries(plan.entries, {...settings,existing:[...stored.values()]});
  assert.deepEqual(counts(again), {added:0,updated:0,unchanged:473,failed:[],remaining:0,cancelled:false});
  assert.equal(writes,466);assert.equal(sizes.length,5);
});

test('re-import updates categories when an unscored status changes or a personal score is added/removed', async () => {
  let previous = {...metadata(1),id:'saved-1',title:'A watched anime',group:'Liked',malScore:null,watchStatus:'Completed',note:'Keep this note.'};
  for (const [malScore,watchStatus,group] of [[0,'On Hold','Decent'],['','Dropped','Disliked'],[9,'Dropped','Favorites'],[null,'Dropped','Disliked'],[undefined,'Watching','Liked']]) {
    const result = await importMalEntries([{malId:1,title:previous.title,malScore,watchStatus}], {existing:[previous],saveBatch:async batch=>{
      const [input] = batch;
      assert.equal(input.group,group);
      assert.equal(input.malScore,malScore===9 ? 9 : null);
      assert.equal(normalizeTitle(input).mal_score,malScore===9 ? 9 : null);
      previous = {...previous,...input,note:previous.note};
      return savedBatch(batch);
    }});
    assert.equal(result.updated,1);assert.equal(result.added,0);assert.equal(result.failed.length,0);
    assert.equal(previous.note,'Keep this note.');
  }
});

test('background enrichment runs at most three jobs per batch and saves each result before advancing', async () => {
  assert.equal(MAL_SAVE_BATCH_SIZE,100);
  assert.equal(MAL_DETAILS_BATCH_SIZE,3);
  assert.equal(MAL_DETAILS_BATCH_DELAY,2000);
  const list = missingDetails(11), lookups = [], waits = [], batches = [], progress = [];
  let active = 0, peak = 0, written = 0;
  const result = await enrichMalEntries(list,{
    lookup:async ({malId:id})=>{lookups.push(id);active++;peak=Math.max(peak,active);await Promise.resolve();active--;return metadata(id);},
    update:async(item,details)=>{written++;return updatedMetadata(item,details);},
    sleep:async ms=>{waits.push({ms,written,lookups:lookups.length});},
    onBatch:items=>batches.push(items),onProgress:value=>progress.push(value),
  });
  assert.equal(peak,3);
  assert.deepEqual(lookups,list.map(item=>item.malId));
  assert.deepEqual(waits,[{ms:2000,written:3,lookups:3},{ms:2000,written:6,lookups:6},{ms:2000,written:9,lookups:9}]);
  assert.deepEqual(batches.map(items=>items.length),[3,3,3,2]);
  assert.deepEqual(enrichmentCounts(result),{updated:11,failed:[],remaining:0,cancelled:false,paused:false});
  assert.equal(progress.at(-1).completed,11);assert.equal(progress.at(-1).stage,'done');
  assert.ok(batches.flat().every(item=>item.note==='Do not touch.' && item.group==='Liked' && item.malScore===null && item.title.startsWith('XML anime')));
});

test('pending/failed and legacy missing details resume from saved rows without XML; ready/no-art records do not loop', async () => {
  const [pending,failed,ready,legacy] = missingDetails(4);
  failed.metadataState='failed';ready.metadataState='ready';legacy.metadataState=null;
  const lookups=[];
  const list=[pending,failed,ready,legacy,{...pending,id:null},{...pending,type:'Movies',id:'movie'}];
  assert.equal(needsAnimeMetadata(ready),false,'AniList can legitimately have no poster or synopsis');
  const result=await enrichMalEntries(list,{lookup:async ({malId:id})=>{lookups.push(id);return metadata(id);},update:updatedMetadata});
  assert.equal(result.updated,3);
  assert.deepEqual(lookups,[pending.malId,failed.malId,legacy.malId]);
  const noArt=await enrichMalEntries([pending],{lookup:async ({malId:id})=>({...metadata(id),poster:'',description:'',rating:''}),update:updatedMetadata,onBatch:rows=>{assert.equal(needsAnimeMetadata(rows[0]),false);}});
  assert.equal(noArt.updated,1);
});

test('a failed AniList batch does not abandon the rest of the list or alter saved XML data', async () => {
  const list=missingDetails(12), stored=new Map(list.map(item=>[item.id,item]));
  const original=structuredClone(list),lookups=[];
  const result=await enrichMalEntries(list,{lookup:async ({malId:id})=>{lookups.push(id);throw new Error('AniList offline');},update:async(item,details)=>{const row=await updatedMetadata(item,details);stored.set(row.id,row);return row;},sleep:async ms=>assert.equal(ms,2000)});
  assert.equal(result.paused,false);assert.equal(result.failed.length,12);assert.equal(result.remaining,0);assert.equal(result.updated,0);
  assert.equal(lookups.length,12);assert.equal(stored.size,12);
  assert.deepEqual(list,original,'the runner does not mutate the saved source collection');
  for(const row of stored.values()) {assert.equal(row.malScore,null);assert.equal(row.watchStatus,'Completed');assert.equal(row.group,'Liked');assert.equal(row.note,'Do not touch.');}
  assert.equal([...stored.values()].filter(item=>item.metadataState==='failed').length,12);
  const resumed=await enrichMalEntries([...stored.values()],{lookup:async ({malId:id})=>metadata(id),update:updatedMetadata,sleep:async()=>{}});
  assert.equal(resumed.updated,12);assert.equal(resumed.failed.length,0);
});

test('404s stay individual, while Supabase write failures visibly pause further background batches', async () => {
  const list=missingDetails(6);
  const missing=await enrichMalEntries(list,{lookup:async()=>{throw Object.assign(new Error('Not found'),{status:404});},update:updatedMetadata,sleep:async ms=>assert.equal(ms,2000)});
  assert.equal(missing.failed.length,6);assert.equal(missing.remaining,0);assert.equal(missing.paused,false);
  for(const error of [{status:429},{status:503},{code:'42501'},{code:'PGRST301'}]) {
    let calls=0;
    const result=await enrichMalEntries(list,{lookup:async ({malId:id})=>{calls++;return metadata(id);},update:async()=>{throw Object.assign(new Error('Denied or busy'),error);},sleep:()=>{throw new Error('Must not start another batch');}});
    assert.equal(result.paused,true);assert.equal(calls,3);assert.equal(result.remaining,3);assert.equal(result.updated,0);assert.equal(result.failed.length,3);assert.match(result.pauseReason,/Supabase/);
  }
});

test('pausing aborts queued/in-flight metadata lookups without reporting them as failed or attempting writes', async () => {
  const controller=new AbortController();let started;
  const ready=new Promise(resolve=>{started=resolve;});let calls=0,writes=0;
  const promise=enrichMalEntries(missingDetails(11),{signal:controller.signal,lookup:(_id,signal)=>new Promise((_resolve,reject)=>{
    if(++calls===3) started();
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }),update:async()=>{writes++;},sleep:()=>{throw new Error('No next batch');}});
  await ready;controller.abort();
  const result=await promise;
  assert.equal(calls,3);assert.equal(writes,0);
  assert.deepEqual(enrichmentCounts(result),{updated:0,failed:[],remaining:11,cancelled:true,paused:false});
});

test('pausing waits for in-flight metadata writes and counts their confirmed results honestly', async () => {
  const controller=new AbortController();let started,release;
  const ready=new Promise(resolve=>{started=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  let writes=0;const batches=[];
  const promise=enrichMalEntries(missingDetails(11),{signal:controller.signal,lookup:async ({malId:id})=>metadata(id),update:async(item,details)=>{
    if(++writes===3) started();
    await gate;return updatedMetadata(item,details);
  },onBatch:rows=>batches.push(rows),sleep:()=>{throw new Error('No next batch');}});
  await ready;controller.abort();release();
  const result=await promise;
  assert.equal(writes,3);assert.equal(batches[0].length,3);
  assert.deepEqual(enrichmentCounts(result),{updated:3,failed:[],remaining:8,cancelled:true,paused:false});
});

test('cancellation during the inter-batch pause prevents the next three lookups', async () => {
  const controller=new AbortController();let calls=0;
  const result=await enrichMalEntries(missingDetails(11),{signal:controller.signal,lookup:async ({malId:id})=>{calls++;return metadata(id);},update:updatedMetadata,sleep:async(ms,signal)=>{assert.equal(ms,2000);controller.abort();signal.throwIfAborted();}});
  assert.equal(calls,3);assert.equal(result.updated,3);assert.equal(result.remaining,8);assert.equal(result.cancelled,true);
  const stopped=new AbortController();stopped.abort();
  assert.throws(()=>waitForMalBatch(1000,stopped.signal),{name:'AbortError'});
  const waiting=new AbortController(),pause=waitForMalBatch(1000,waiting.signal);waiting.abort();
  await assert.rejects(pause,{name:'AbortError'});
});


test('three-entry enrichment batches space every AniList request at least two seconds apart', async () => {
  let clock=0;const starts=[],batchWaits=[];
  const api=createAniListClient({now:()=>clock,sleep:async ms=>{clock+=ms;},fetchImpl:async (_url,options)=>{
    const {variables}=JSON.parse(options.body),id=variables.idMal;starts.push(clock);
    return Response.json({data:{Media:{id:id+10000,idMal:id,type:'ANIME',title:{romaji:`Anime ${id}`},coverImage:{large:metadata(id).poster}}}});
  }});
  const result=await enrichMalEntries(missingDetails(11),{lookup:api.animeMetadata,update:updatedMetadata,sleep:async ms=>{batchWaits.push(ms);clock+=ms;}});
  assert.equal(result.updated,11);
  assert.deepEqual(batchWaits,[2000,2000,2000]);
  assert.deepEqual(starts,Array.from({length:11},(_,i)=>i*2000),'each individual request must have a two-second gap, not just each batch');
});

test('Retry missing posters includes failed, pending, ready-without-art and legacy entries, but skips existing artwork', async () => {
  const list=missingDetails(5),lookups=[];
  [list[0].metadataState,list[1].metadataState,list[2].metadataState,list[3].metadataState]=['failed','pending','ready',null];
  list[4].poster=metadata(list[4].malId).poster;
  assert.equal(needsAnimeMetadata(list[2]),false,'a manual poster retry must not rely on the old ready marker');
  assert.equal(needsAnimePoster(list[2]),true);
  const result=await enrichMalEntries([...list,{...list[0],id:'no-identity',malId:null,title:''},{...list[0],id:null},{...list[0],id:'movie',type:'Movies'}],{
    postersOnly:true,lookup:async ({malId:id})=>{lookups.push(id);return metadata(id);},update:updatedMetadata,sleep:async ms=>assert.equal(ms,2000),
  });
  assert.deepEqual(lookups,list.slice(0,4).map(item=>item.malId));
  assert.equal(result.posters,4);assert.equal(result.updated,4);assert.equal(result.failed.length,0);
});

test('each fetched poster is written and emitted immediately even when the other two jobs are stalled', async () => {
  const list=missingDetails(3),pending=new Map(),writes=[],emitted=[],batches=[];
  let emittedFirst,firstBatchReady;
  const firstSaved=new Promise(resolve=>{emittedFirst=resolve;}),ready=new Promise(resolve=>{firstBatchReady=resolve;});
  const task=enrichMalEntries(list,{postersOnly:true,lookup:({malId:id})=>new Promise(resolve=>{pending.set(id,resolve);if(pending.size===3) firstBatchReady();}),
    update:async(item,details)=>{writes.push(item.malId);return updatedMetadata(item,details);},
    onItem:item=>{emitted.push(item);emittedFirst();},onBatch:rows=>batches.push(rows),
  });
  await ready;pending.get(list[0].malId)(metadata(list[0].malId));await firstSaved;
  assert.deepEqual(writes,[list[0].malId]);assert.equal(emitted.length,1);assert.equal(emitted[0].poster,metadata(list[0].malId).poster);
  assert.equal(batches.length,0,'displaying/persisting a poster must not wait for the other two batch members');
  for(const item of list.slice(1)) pending.get(item.malId)(metadata(item.malId));
  const result=await task;assert.equal(result.posters,3);assert.equal(batches.length,1);
});

test('a complete batch of exhausted AniList rate-limit failures does not stop later poster batches', async () => {
  const list=missingDetails(6),progress=[];
  const result=await enrichMalEntries(list,{postersOnly:true,lookup:async ({malId:id})=>{
    if(id<1003) throw Object.assign(new Error('HTTP 429 after retries'),{status:429});
    return metadata(id);
  },update:updatedMetadata,onProgress:value=>progress.push(value),sleep:async()=>{}});
  assert.equal(result.posters,3);assert.equal(result.failed.length,3);assert.equal(result.updated,3);assert.equal(result.remaining,0);assert.equal(result.paused,false);
  assert.ok(progress.some(value=>value.stage==='error' && /AniList: HTTP 429/.test(value.lastFailure.message)));
});

test('413-poster recovery regression re-fetches exact IDs, retries 429s, saves one by one and does not depend on XML', async () => {
  const list=missingDetails(413),original=structuredClone(list),stored=new Map(list.map(item=>[item.id,item]));
  for(const item of list.slice(0,5)) item.metadataState='failed';
  let clock=0;const attempts=new Map(),starts=[],committed=[];
  const api=createAniListClient({now:()=>clock,sleep:async ms=>{clock+=ms;},fetchImpl:async(url,options)=>{
    assert.equal(String(url),'https://graphql.anilist.co');assert.equal(options.cache,'no-store');
    const id=JSON.parse(options.body).variables.idMal,attempt=(attempts.get(id)||0)+1;attempts.set(id,attempt);starts.push(clock);
    if(id<1005 && attempt===1) return new Response('',{status:429,headers:{'Retry-After':'3'}});
    return Response.json({data:{Media:{id:id+10000,idMal:id,type:'ANIME',title:{romaji:`Anime ${id}`},coverImage:{large:metadata(id).poster}}}});
  }});
  const result=await enrichMalEntries(list,{postersOnly:true,lookup:api.animeMetadata,update:async(item,details)=>{
    const saved=await updatedMetadata(item,details);stored.set(item.id,saved);return saved;
  },onItem:item=>{assert.ok(stored.get(item.id).poster,'the UI callback follows a confirmed save');committed.push(item.malId);},sleep:async ms=>{assert.equal(ms,2000);clock+=ms;}});
  assert.equal(result.posters,413);assert.equal(result.failed.length,0);assert.equal(result.remaining,0);assert.equal(committed.length,413);
  assert.equal(attempts.size,413);assert.equal(starts.length,418);
  assert.ok(starts.slice(1).every((start,i)=>start-starts[i]>=2000),'also space retries at least two seconds apart');
  assert.ok([...stored.values()].every(item=>item.poster && item.metadataState==='ready'));
  assert.deepEqual(list.map(item=>[item.malScore,item.watchStatus,item.note,item.title]),original.map(item=>[item.malScore,item.watchStatus,item.note,item.title]),'poster recovery never changes personal XML fields');
});

test('an AniList response with no poster is reported honestly and remains eligible for a later explicit retry', async () => {
  const [item]=missingDetails(1);let saved;
  const first=await enrichMalEntries([item],{postersOnly:true,lookup:async ({malId:id})=>({...metadata(id),poster:''}),update:updatedMetadata,onItem:row=>{saved=row;}});
  assert.equal(first.updated,1);assert.equal(first.posters,0);assert.equal(first.withoutPoster.length,1);assert.equal(needsAnimePoster(saved),true);
  assert.equal(saved.metadataState,'ready');
  const second=await enrichMalEntries([saved],{postersOnly:true,lookup:async ({malId:id})=>metadata(id),update:updatedMetadata});
  assert.equal(second.posters,1);assert.equal(second.withoutPoster.length,0);
});


test('poster recovery also resolves saved manual anime by title when no MAL ID exists', async () => {
  const item={...missingDetails(1)[0],malId:null,title:'Manual anime',metadataState:'ready'};
  assert.equal(needsAnimePoster(item),true);
  const api=createAniListClient({fetchImpl:async(url,options)=>{
    assert.equal(String(url),'https://graphql.anilist.co');
    const {variables}=JSON.parse(options.body);assert.deepEqual(variables,{search:item.title});
    return Response.json({data:{Page:{pageInfo:{hasNextPage:false},media:[{id:987,idMal:null,type:'ANIME',title:{romaji:item.title},coverImage:{large:'https://s4.anilist.co/large/manual.jpg'}}]}}});
  }});
  const saved=[];
  const result=await enrichMalEntries([item],{postersOnly:true,lookup:api.animeMetadata,update:async(original,details)=>{
    assert.equal(original.malId,null);assert.equal(details.malId,null);return updatedMetadata(original,details);
  },onItem:entry=>saved.push(entry)});
  assert.equal(result.posters,1);assert.equal(result.failed.length,0);assert.equal(saved[0].poster,'https://s4.anilist.co/large/manual.jpg');
  assert.equal(saved[0].malId,null);assert.equal(saved[0].note,item.note);
});
