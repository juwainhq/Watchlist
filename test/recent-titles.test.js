import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectRecentTitles,RECENT_TITLES_LIMIT} from '../src/publishedTitles.js';
import {creationTime} from '../src/titleDates.js';
import {fromShow,normalizeTitle,reconcileCachedShows} from '../src/supabase.js';
import {createPublicDataCache} from '../src/publicDataCache.js';

const id=index=>`90000000-0000-4000-8000-${String(index).padStart(12,'0')}`;
const record=(index,changes={})=>({id:id(index),title:`Story ${index}`,type:'TV Show',category:'Liked',created_at:new Date(Date.UTC(2026,11,1,0,index)).toISOString(),poster_url:'https://example.com/art.jpg',genre:'Comedy',...changes});

test('recent additions sort by real creation timestamps across time zones, never release year or title',()=>{
  const items=[{id:'a',title:'Alpha',year:'2099',createdAt:'2026-12-04T11:00:00+06:00'},{id:'b',title:'Zulu',year:'1990',createdAt:'2026-12-04T06:00:00Z'},{id:'c',title:'Middle',createdAt:'2026-12-04T04:00:00Z'}];
  assert.deepEqual(selectRecentTitles(items).map(item=>item.id),['b','a','c']);
  assert.equal(creationTime('1970-01-01T00:00:00Z'),0);
  for(const value of [null,undefined,{},42,'today','2026-12-04','2026-12-04T99:00:00Z'])assert.equal(creationTime(value),null);
});

test('Recently Added is capped at ten, immutable, and includes every content type/category',()=>{
  const types=['TV Shows','K-Dramas','Movies','Anime'],groups=['Favorites','Liked','Decent','Disliked'];
  const items=Object.freeze(Array.from({length:16},(_,index)=>Object.freeze({...fromShow(record(index+1)),type:types[index%4],group:groups[index%4]})));
  const recent=selectRecentTitles(items);
  assert.equal(RECENT_TITLES_LIMIT,10);assert.equal(recent.length,10);assert.equal(recent[0],items[15]);assert.equal(recent[9],items[6]);
  assert.deepEqual(new Set(recent.map(item=>item.type)),new Set(types));assert.deepEqual(new Set(recent.map(item=>item.group)),new Set(groups));
  assert.equal(items[0].id,id(1));assert.deepEqual(selectRecentTitles([]),[]);assert.equal(selectRecentTitles(items.slice(0,3)).length,3);
});

test('missing dates sort last without inventing recency and equal timestamps use stable UUIDs',()=>{
  const createdAt='2026-12-04T00:00:00Z';
  const items=[{id:'1',createdAt},{id:'4',createdAt:'invalid'},{id:'3'},{id:'2',createdAt}];
  assert.deepEqual(selectRecentTitles(items).map(item=>item.id),['2','1','4','3']);
});

test('re-ranking or metadata recovery cannot promote an old title; publishing/deleting fills the real newest ten',()=>{
  const items=Array.from({length:12},(_,index)=>fromShow(record(index+1)));
  const old={...items[0],group:'Favorites',poster:'https://example.com/new.jpg',updatedAt:'2099-01-01T00:00:00Z'};
  assert.equal(selectRecentTitles([old,...items.slice(1)]).some(item=>item.id===old.id),false);
  const afterDelete=selectRecentTitles(items.filter(item=>item.id!==id(12)));
  assert.equal(afterDelete[0].id,id(11));assert.equal(afterDelete.at(-1).id,id(2));
  const added=fromShow(record(13));assert.equal(selectRecentTitles([...items,added])[0].id,added.id);
});

test('database creation dates survive mapping/cache while manual payloads never rewrite created_at',()=>{
  const saved=fromShow(record(1));assert.equal(saved.createdAt,record(1).created_at);
  const cache=createPublicDataCache({storage:()=>null});assert.equal(cache.write('project','shows',[saved]),true);assert.equal(cache.read('project','shows').value[0].createdAt,saved.createdAt);
  for(const createdAt of [{},42,'not a timestamp'])assert.equal(cache.write('project','shows',[{...saved,createdAt}]),false);
  assert.equal(Object.hasOwn(fromShow(record(1,{created_at:'invalid'})),'createdAt'),false);
  const values=normalizeTitle({...saved,year:'',description:'',note:'',rating:'',created_at:'2099-01-01T00:00:00Z'});
  assert.equal(Object.hasOwn(values,'created_at'),false);assert.equal(Object.hasOwn(values,'createdAt'),false);
});

test('warm genre changes revalidate only the changed row rather than serving stale genre tags',async()=>{
  const original=record(1),changed={...original,genre:'Solarpunk'},requests=[];
  const client={from:()=>({select(fields){requests.push(fields);const chain={order(){return chain;},range:async()=>({data:[changed],error:null}),in:async(_column,ids)=>{assert.deepEqual(ids,[original.id]);return {data:[changed],error:null};}};return chain;}})};
  const result=await reconcileCachedShows(client,[fromShow(original)]);
  assert.equal(requests.length,2);assert.ok(requests[0].split(',').includes('genre'));assert.equal(requests[1],'*');assert.equal(result[0].genre,'Solarpunk');assert.equal(result[0].createdAt,original.created_at);
});
