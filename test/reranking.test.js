import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {collection} from '../src/data.js';
import {myTakeOptions} from '../src/categories.js';
import {findBundledTitle, mergeCollection, matchesCategoryChange, applyCategoryChange} from '../src/collection.js';
import {categoryChange, categoryChangeEvent, categoryStorageKey, announceCategoryChange, observeLocalCategoryChanges} from '../src/categoryChanges.js';
import {updateShowCategory, upsertBundledCategory, listBundledCategories, observeCategoryChanges, observeShows, observeAdmin} from '../src/supabase.js';

const id = '10000000-0000-4000-8000-000000000001';
const otherId = '10000000-0000-4000-8000-000000000002';
const tick = () => new Promise(resolve=>setImmediate(resolve));
const record = {id,title:'A saved anime',type:'Anime',category:'Favorite',mal_id:1,mal_score:9,mal_rating:8.75,tmdb_rating:null,poster_url:'https://example.com/anime.jpg',watch_status:'Completed',note:'Keep my note',description:'Keep the details',release_year:'2024',genre:'Drama',mal_metadata_state:'ready'};
const allTitles = groups => Object.values(groups).flatMap(value=>Object.values(value).flat());
const bundled = allTitles(collection);

function writeClient(result,expected) {
  const chain = {
    eq(column,value) {assert.equal(column,'id');assert.equal(value,id);return chain;},
    select(fields) {assert.equal(fields,expected.table==='shows' ? '*' : 'type,title,category');return chain;},
    abortSignal(signal) {assert.ok(signal instanceof AbortSignal);assert.equal(signal.aborted,false);return chain;},
    async maybeSingle() {return result;},
  };
  return {from(table) {
    assert.equal(table,expected.table);
    return {
      update(values) {assert.equal(expected.method,'update');assert.deepEqual(values,expected.values);return chain;},
      upsert(values,options) {assert.equal(expected.method,'upsert');assert.deepEqual(values,expected.values);assert.deepEqual(options,{onConflict:'type,title'});return chain;},
    };
  }};
}

test('saved re-ranking writes only category by UUID, preserves all Anime/personal fields and maps Favorite correctly', async () => {
  for (const option of myTakeOptions) {
    const row = {...record,category:option.label};
    const client = writeClient({data:row,error:null},{table:'shows',method:'update',values:{category:option.label}});
    const saved = await updateShowCategory(client,id,option.value);
    assert.equal(saved.id,id);assert.equal(saved.group,option.value);
    assert.equal(saved.malScore,9);assert.equal(saved.rating,8.75);assert.equal(saved.watchStatus,'Completed');
    assert.equal(saved.poster,record.poster_url);assert.equal(saved.note,record.note);assert.equal(saved.malId,1);
    assert.equal(saved.metadataState,'ready');
  }
});

test('invalid IDs/categories never send category writes', async () => {
  const client = {from() {throw new Error('Unexpected database request');}};
  for (const badId of ['',null,'not-a-uuid','../shows']) await assert.rejects(()=>updateShowCategory(client,badId,'Liked'),/Invalid title id/);
  for (const group of ['',null,'Favorite','unknown','toString','__proto__']) await assert.rejects(()=>updateShowCategory(client,id,group),/Choose Favorite/);
});

test('denied, empty, mismatched and unconfirmed UPDATEs cannot report category-save success', async () => {
  const expected = {table:'shows',method:'update',values:{category:'Liked'}};
  for (const data of [null,{...record,id:otherId,category:'Liked'},record,{...record,type:'unknown',category:'Liked'}]) {
    await assert.rejects(()=>updateShowCategory(writeClient({data,error:null},expected),id,'Liked'),/not saved/);
  }
  await assert.rejects(()=>updateShowCategory(writeClient({data:null,error:{code:'42501',message:'denied'}},expected),id,'Liked'),error=>error.code==='42501');
  await assert.rejects(()=>updateShowCategory(writeClient({data:null,error:{name:'TimeoutError',message:'timed out'}},expected),id,'Liked'),error=>error.name==='TimeoutError');
});

test('all 94 bundled titles can be re-ranked without inserting a show or copying metadata', async () => {
  assert.equal(bundled.length,94);
  const dbType = {'TV Shows':'TV Show','K-Dramas':'K-Drama',Movies:'Movie',Anime:'Anime'};
  for (const item of bundled) {
    const values = {type:dbType[item.type],title:item.title,category:'Liked'};
    const client = writeClient({data:values,error:null},{table:'bundled_title_categories',method:'upsert',values});
    const saved = await upsertBundledCategory(client,item,'Liked');
    assert.deepEqual(saved,{...item,group:'Liked'});
    assert.equal(item.group,findBundledTitle(item.type,item.title).group,'the immutable bundled source must not be edited');
  }
});

test('bundled category writes validate the exact type/title and require confirmed matching rows', async () => {
  const item = findBundledTitle('TV Shows','Psych');
  const client = {from() {throw new Error('Unexpected database request');}};
  for (const bad of [null,{type:'TV Shows',title:'Not in the collection'},{type:'Movies',title:'Psych'},{...item,id}]) await assert.rejects(()=>upsertBundledCategory(client,bad,'Liked'),/Invalid bundled title/);
  await assert.rejects(()=>upsertBundledCategory(client,item,'Favorite'),/Choose Favorite/);
  const values = {type:'TV Show',title:'Psych',category:'Liked'},expected = {table:'bundled_title_categories',method:'upsert',values};
  for (const data of [null,{...values,title:'Chuck'},{...values,type:'Movie'},{...values,category:'Decent'}]) await assert.rejects(()=>upsertBundledCategory(writeClient({data,error:null},expected),item,'Liked'),/did not confirm/);
  await assert.rejects(()=>upsertBundledCategory(writeClient({data:null,error:{code:'42501'}},expected),item,'Liked'),error=>error.code==='42501');
});

test('public bundled categories map valid exact identities only and preserve loading failures', async () => {
  const rows = [{type:'TV Show',title:'Psych',category:'Favorite'},{type:'Movie',title:'Leap Year',category:'Disliked'},{type:'TV Show',title:'Not bundled',category:'Liked'},{type:'unknown',title:'Psych',category:'Liked'},{type:'TV Show',title:'Psych',category:'__proto__'}];
  const client = {from(table) {assert.equal(table,'bundled_title_categories');return {async select(fields) {assert.equal(fields,'type,title,category');return {data:rows,error:null};}};}};
  assert.deepEqual(await listBundledCategories(client),[{type:'TV Shows',title:'Psych',group:'Favorites'},{type:'Movies',title:'Leap Year',group:'Disliked'}]);
  await assert.rejects(()=>listBundledCategories({from:()=>({select:async()=>({error:{message:'offline'}})})}),error=>error.message==='offline');
});

test('homepage regrouping moves each bundled title exactly once without mutation or deleting its details', () => {
  const before = JSON.stringify(collection);
  const overrides = [{type:'TV Shows',title:'Psych',group:'Disliked'},{type:'Movies',title:'Leap Year',group:'Decent'}];
  const result = mergeCollection([],overrides),items = allTitles(result);
  assert.equal(items.length,94);
  assert.equal(items.filter(item=>item.title==='Psych'&&item.type==='TV Shows').length,1);
  assert.equal(result['TV Shows'].Favorites.some(item=>item.title==='Psych'),false);
  assert.deepEqual(result['TV Shows'].Disliked.find(item=>item.title==='Psych'),{...findBundledTitle('TV Shows','Psych'),group:'Disliked'});
  assert.equal(result.Movies.Decent.some(item=>item.title==='Leap Year'),true);
  assert.equal(JSON.stringify(collection),before);
  assert.deepEqual(mergeCollection([],[]),collection,'without overrides the public collection and ordering remain identical');
});

test('a saved UUID and bundled namesake stay distinct, and category events never recreate deleted saved rows', () => {
  const saved = {id,title:'Psych',type:'TV Shows',group:'Liked',note:'Separate saved row'};
  const result = mergeCollection([saved],[{type:'TV Shows',title:'Psych',group:'Decent'}]);
  assert.equal(result['TV Shows'].Liked.find(item=>item.id===id),saved);
  assert.equal(result['TV Shows'].Decent.find(item=>item.title==='Psych').id,undefined);
  assert.equal(allTitles(result).length,95);
  assert.deepEqual(applyCategoryChange([],{kind:'saved',id,group:'Disliked'}),[]);
  assert.equal(findBundledTitle('__proto__','Psych'),null);
});

test('category patches touch category only, match identity and append a bundled override at most once', () => {
  const item = {id,title:'Keep title',group:'Favorites',malScore:9,poster:'new art',note:'new note'};
  const source = Object.freeze([Object.freeze(item)]);
  assert.deepEqual(applyCategoryChange(source,{kind:'saved',id,group:'Decent'}),[{...item,group:'Decent'}]);
  assert.equal(source[0].group,'Favorites');
  assert.equal(matchesCategoryChange(item,{kind:'saved',id:otherId}),false);
  assert.equal(matchesCategoryChange({...item,type:'TV Shows',title:'Psych'},{kind:'bundled',type:'TV Shows',title:'Psych'}),false);
  const change = {kind:'bundled',type:'TV Shows',title:'Psych',group:'Liked'};
  const added = applyCategoryChange([],change,{appendBundled:true});
  assert.deepEqual(added,[{type:'TV Shows',title:'Psych',group:'Liked'}]);
  assert.equal(applyCategoryChange(added,change,{appendBundled:true}),added);
  assert.equal(applyCategoryChange(added,{...change,group:'Disliked'},{appendBundled:true}).length,1);
});

test('same-page and cross-tab messages sanitize public fields, reject invalid data and clean up', () => {
  const events = new EventTarget(),updates=[],stored=[];
  const stop = observeLocalCategoryChanges(value=>updates.push(value),{eventTarget:events});
  const change = {kind:'saved',id,group:'Liked'};
  announceCategoryChange({...change,access_token:'must never be copied'},{eventTarget:events,storage:{setItem(key,value) {stored.push({key,value});}}});
  assert.deepEqual(updates,[change]);assert.equal(stored[0].key,categoryStorageKey);
  assert.equal(stored[0].value.includes('access_token'),false);assert.equal(stored[0].value.includes('must never be copied'),false);
  const remote = new Event('storage');Object.assign(remote,{key:categoryStorageKey,newValue:JSON.stringify({kind:'bundled',type:'Movies',title:'Leap Year',group:'Decent'})});events.dispatchEvent(remote);
  assert.equal(updates.length,2);
  for (const value of [null,{}, {...change,id:'nope'},{...change,group:'Favorite'},{kind:'bundled',type:'Unknown',title:'Psych',group:'Liked'}]) assert.equal(categoryChange(value),null);
  const malformed = new Event('storage');Object.assign(malformed,{key:categoryStorageKey,newValue:'{broken'});events.dispatchEvent(malformed);assert.equal(updates.length,2);
  stop();announceCategoryChange(change,{eventTarget:events,storage:{setItem() {throw new Error('blocked storage');}}});assert.equal(updates.length,2);
});

test('Realtime changes share the same normalized events and unsubscribe safely', async () => {
  const handlers=[],updates=[],events=new EventTarget();let status,removed=0;
  const channel = {on(kind,filter,handler) {assert.equal(kind,'postgres_changes');handlers.push({filter,handler});return channel;},subscribe(callback) {status=callback;return channel;}};
  const client = {channel(name) {assert.match(name,/watchlist-categories-/);return channel;},removeChannel(value) {assert.equal(value,channel);removed++;}};
  const stop = observeCategoryChanges(value=>updates.push(value),{services:async()=>({client}),eventTarget:events});
  await tick();status('SUBSCRIBED');assert.deepEqual(updates,[null]);
  handlers.find(item=>item.filter.table==='shows').handler({new:{...record,category:'Decent'}});
  assert.deepEqual(updates.at(-1),{kind:'saved',id,group:'Decent'});
  handlers.find(item=>item.filter.table==='bundled_title_categories').handler({new:{type:'TV Show',title:'Psych',category:'Disliked'}});
  assert.deepEqual(updates.at(-1),{kind:'bundled',type:'TV Shows',title:'Psych',group:'Disliked'});
  const length=updates.length;
  handlers[0].handler({new:{id:'not-an-id',category:'Liked'}});assert.equal(updates.length,length);
  stop();handlers[0].handler({new:{...record,category:'Liked'}});events.dispatchEvent(new CustomEvent(categoryChangeEvent,{detail:{kind:'saved',id,group:'Liked'}}));assert.equal(updates.length,length);assert.equal(removed,1);
});

test('closing before the Realtime client resolves cannot create a leaked subscription', async () => {
  let resolve,channels=0;
  const stop=observeCategoryChanges(()=>{throw new Error('Unexpected change');},{services:()=>new Promise(done=>{resolve=done;}),eventTarget:null});
  stop();resolve({client:{channel() {channels++;}}});await tick();assert.equal(channels,0);
});

test('confirmed category events update open grids immediately and cannot be reverted by an older in-flight GET', async () => {
  const events = new EventTarget(),updates=[],pending=[];let changed,unsubscribed=0,loads=0;
  const original = {id,type:'Anime',group:'Favorites',malScore:9,metadataState:'ready',poster:'https://example.com/saved.jpg'};
  const stop=observeShows(()=>{loads++;return new Promise(resolve=>pending.push(resolve));},items=>updates.push(items),error=>{throw error;},{eventTarget:events,watchChanges(callback) {changed=callback;return ()=>unsubscribed++;}});
  pending.shift()([original]);await tick();
  events.dispatchEvent(new Event('focus'));assert.equal(loads,2);
  changed({kind:'saved',id,group:'Decent'});
  assert.equal(updates.at(-1)[0].group,'Decent','the patch must happen before a refetch resolves');
  assert.equal(updates.at(-1)[0].malScore,9);
  pending.shift()([original]);await tick();assert.equal(loads,3);
  assert.equal(updates.at(-1)[0].group,'Decent','the old GET must not flash the old group back');
  pending.shift()([{...original,group:'Decent'}]);await tick();assert.equal(updates.at(-1)[0].group,'Decent');
  const before=loads;changed({kind:'saved',id,group:'Decent'});assert.equal(loads,before,'metadata-only UPDATEs should not refetch the collection');
  events.dispatchEvent(new Event('pageshow'));assert.equal(loads,before+1,'back/forward-cache navigation must revalidate');
  stop();pending.shift()([original]);await tick();changed({kind:'saved',id,group:'Liked'});events.dispatchEvent(new Event('pageshow'));
  assert.equal(updates.at(-1)[0].group,'Decent');assert.equal(unsubscribed,1);
});

test('new bundled events immediately insert an override into an already-open homepage', async () => {
  const updates=[];let changed;
  const stop=observeShows(async()=>[],items=>updates.push(items),error=>{throw error;},{eventTarget:null,watchChanges(callback) {changed=callback;},applyChange:(items,change)=>applyCategoryChange(items,change,{appendBundled:true})});
  await tick();changed({kind:'bundled',type:'TV Shows',title:'Psych',group:'Disliked'});
  assert.equal(updates.at(-1)[0].group,'Disliked');stop();
});

test('admin controls are hidden while sessions are verified, including account changes and sign-out', async () => {
  let authChanged,release,stopped=0;
  const states=[],checks=[];
  const client = {
    auth:{onAuthStateChange(callback) {authChanged=callback;return {data:{subscription:{unsubscribe() {stopped++;}}}};}},
    from(table) {assert.equal(table,'watchlist_admins');return {select:()=>({eq:()=>({maybeSingle:()=>new Promise(resolve=>{release=resolve;})})})};},
  };
  const stop=observeAdmin(state=>states.push(state.status),{onChecking:()=>checks.push('checking'),services:async()=>({client,config:{}})});
  await tick();authChanged('INITIAL_SESSION',{user:{id}});assert.deepEqual(checks,['checking']);assert.deepEqual(states,[]);
  await new Promise(resolve=>setTimeout(resolve,5));release({data:{user_id:id},error:null});await tick();assert.deepEqual(states,['signed-in']);
  authChanged('SIGNED_IN',{user:{id:otherId}});assert.equal(checks.length,2);
  await new Promise(resolve=>setTimeout(resolve,5));release({data:null,error:null});await tick();assert.deepEqual(states,['signed-in','unauthorized']);
  authChanged('SIGNED_OUT',null);assert.equal(checks.length,3);await new Promise(resolve=>setTimeout(resolve,5));assert.equal(states.at(-1),'signed-out');
  stop();assert.equal(stopped,1);
});

test('inline ranking migration is additive, admin-write-only and publishes under existing public-read RLS', () => {
  const sql=readFileSync('supabase/migrations/20261204030000_add_inline_ranking.sql','utf8');
  assert.match(sql,/primary key \(type, title\)/);
  assert.match(sql,/enable row level security/i);
  assert.match(sql,/grant select on public\.bundled_title_categories to anon, authenticated/);
  assert.match(sql,/grant insert, update on public\.bundled_title_categories to authenticated/);
  assert.match(sql,/from public\.watchlist_admins where user_id = \(select auth\.uid\(\)\)/);
  assert.match(sql,/alter publication supabase_realtime add table public\.shows/);
  assert.match(sql,/alter publication supabase_realtime add table public\.bundled_title_categories/);
  assert.doesNotMatch(sql,/drop |disable row level security|security definer|grant (?:all|insert|update).*to anon|update public\.shows|delete from|auth\.users/i);
});
