import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPublicDataCache} from '../src/publicDataCache.js';
import {initialAnimeBatches,growAnimeBatch,ANIME_BATCH_SIZE} from '../src/animeBatches.js';
import {observeVisible} from '../src/visibility.js';
import {reconcileCachedShows,fromShow,observeShows} from '../src/supabase.js';
import {sections} from '../src/seed.js';

const id=index=>`30000000-0000-4000-8000-${String(index).padStart(12,'0')}`;
const row=(index,changes={})=>({id:id(index),title:`Anime ${index}`,type:'Anime',category:'Liked',poster_url:'https://example.com/art.jpg',release_year:'2024',description:'Keep synopsis',genre:'Adventure',note:'Keep note',mal_id:index,mal_score:9,watch_status:'Completed',mal_metadata_state:'ready',mal_rating:8.5,...changes});
const values=[fromShow(row(1)),fromShow(row(2))];
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixtureCache(){let now=1000;const data=new Map();return {data,advance:ms=>{now+=ms;},cache:createPublicDataCache({storage:()=>({getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)}),now:()=>now,ttl:100,maxAge:1000})};}

test('Anime initially renders 30 total, keeps full group counts and grows only the requested batch',()=>{
  const groups=Object.fromEntries(sections.map(section=>[section,Array.from({length:105},(_,i)=>({title:`${section} ${i}`}))]));
  const counts=initialAnimeBatches(groups);assert.equal(ANIME_BATCH_SIZE,30);assert.equal(Object.values(counts).reduce((sum,n)=>sum+n,0),30);
  assert.equal(counts.Favorites,30);assert.equal(groups.Favorites.length,105);
  const next=growAnimeBatch(counts,'Favorites',105);assert.equal(next.Favorites,60);assert.equal(counts.Favorites,30);
  assert.equal(growAnimeBatch({...counts,Favorites:100},'Favorites',105).Favorites,105);
});

test('deep category links start with that category without rendering hundreds above it',()=>{
  const groups=Object.fromEntries(sections.map(section=>[section,Array(105).fill({})]));
  for(const preferred of sections){const counts=initialAnimeBatches(groups,preferred);assert.equal(counts[preferred],30);assert.equal(Object.values(counts).reduce((sum,n)=>sum+n,0),30);}
  assert.deepEqual(initialAnimeBatches({Favorites:[1],Liked:[1,2],Decent:[1],Disliked:[]}),{Favorites:1,Liked:2,Decent:1,Disliked:0});
  assert.deepEqual(initialAnimeBatches({}),{Favorites:0,Liked:0,Decent:0,Disliked:0});
});

test('poster observation defers activation until intersection and disconnects after the first view',()=>{
  let handler,observed,disconnected=0,loads=0;const element={};
  class Observer{constructor(callback,options){handler=callback;assert.deepEqual(options,{rootMargin:'0px',threshold:0});}observe(value){observed=value;}disconnect(){disconnected++;}}
  const stop=observeVisible(element,()=>loads++,{Observer});assert.equal(observed,element);assert.equal(loads,0);
  handler([{isIntersecting:false}]);assert.equal(loads,0);handler([{isIntersecting:true}]);assert.equal(loads,1);handler([{isIntersecting:true}]);assert.equal(loads,1);stop();assert.ok(disconnected>=1);
});

test('unmounted posters do not start delayed requests and no-observer browsers still work',()=>{
  let handler,loads=0;class Observer{constructor(callback){handler=callback;}observe(){}disconnect(){}}
  const stop=observeVisible({},()=>loads++,{Observer});stop();handler([{isIntersecting:true}]);assert.equal(loads,0);
  observeVisible({},()=>loads++,{Observer:null});assert.equal(loads,1);
});

test('public data cache is project/version scoped and full-snapshot freshness expires',()=>{
  const {cache,advance}=fixtureCache();assert.equal(cache.read('project-a','shows'),null);
  cache.write('project-a','shows',values);assert.deepEqual(cache.read('project-a','shows').value,values);assert.equal(cache.read('project-a','shows').fresh,true);
  assert.equal(cache.read('project-b','shows'),null);advance(101);assert.equal(cache.read('project-a','shows').fresh,false);advance(1000);assert.equal(cache.read('project-a','shows'),null);
});

test('cached rank patches preserve snapshot age, private fields are rejected, and invalidation removes data',()=>{
  const {cache,advance,data}=fixtureCache();cache.write('project','shows',values);advance(80);
  cache.patch('project','shows',items=>items.map(item=>({...item,group:'Decent'})));advance(21);
  assert.equal(cache.read('project','shows').fresh,false);assert.equal(cache.read('project','shows').value[0].group,'Decent');
  assert.equal(cache.write('project','auth',[{...values[0],access_token:'do not store'}]),false);assert.equal([...data.values()].some(value=>value.includes('access_token')),false);
  cache.invalidate('project','shows');assert.equal(cache.read('project','shows'),null);assert.equal(data.size,0);
});

test('blocked, corrupt and full storage never prevent public data from loading',()=>{
  for(const storage of [()=>{throw new Error('blocked');},()=>({getItem:()=>'{broken',setItem(){throw new Error('quota');},removeItem(){}})]){
    const cache=createPublicDataCache({storage});cache.write('project','shows',values);assert.deepEqual(cache.read('project','shows').value,values);cache.invalidate('project','shows');assert.equal(cache.read('project','shows'),null);
  }
});

test('quota failures cannot let an older persistent snapshot override a newer in-memory save',()=>{
  let saved,full=false;
  const cache=createPublicDataCache({storage:()=>({getItem:()=>saved,setItem(_key,value){if(full)throw new Error('quota');saved=value;},removeItem(){saved=null;}})});
  cache.write('project','shows',values);full=true;
  cache.patch('project','shows',items=>items.map(item=>({...item,group:'Decent'})));
  assert.equal(cache.read('project','shows').value[0].group,'Decent');
});

test('malformed cached field types are rejected rather than crashing the collection',()=>{
  const {cache}=fixtureCache();
  for(const changes of [{note:{}},{description:[]},{poster:{}},{malScore:0},{rating:'8.5'},{metadataState:'unknown'}])assert.equal(cache.write('project','shows',[{...values[0],...changes}]),false);
});

test('uncacheable live results remain visible rather than falling back to an older snapshot',async()=>{
  const {cache}=fixtureCache();cache.write('project','shows',values);
  const larger=Array(10001).fill(values[0]);
  assert.equal((await cache.request('project','shows',async()=>({value:larger,at:1000}))).length,10001);
});

test('concurrent cache loads share a request, and an older response cannot overwrite a confirmed re-rank',async()=>{
  const {cache}=fixtureCache();cache.write('project','shows',values);let resolve,loads=0;
  const load=()=>{loads++;return new Promise(done=>{resolve=done;});};
  const first=cache.request('project','shows',load),second=cache.request('project','shows',load);await tick();assert.equal(loads,1);assert.equal(first,second);
  cache.patch('project','shows',items=>items.map(item=>({...item,group:'Disliked'})));resolve({value:values,at:1000});
  const result=await first;assert.equal(result[0].group,'Disliked');assert.equal(cache.read('project','shows').value[0].group,'Disliked');
});

test('failed requests do not poison the cache or permanently block retries',async()=>{
  const {cache}=fixtureCache();cache.write('project','shows',values);
  await assert.rejects(cache.request('project','shows',async()=>{throw new Error('offline');}),/offline/);assert.deepEqual(cache.read('project','shows').value,values);
  assert.deepEqual(await cache.request('project','shows',async()=>({value:values,at:1000})),values);
});

function indexClient(rows,{fullRows=rows}={}){
  const requests=[];
  const client={from(table){assert.equal(table,'shows');return {select(fields){requests.push(fields);const chain={order(){return chain;},async range(start,end){assert.equal(start,0);assert.equal(end,499);return {data:rows,error:null};},async in(column,ids){assert.equal(column,'id');return {data:fullRows.filter(row=>ids.includes(row.id)),error:null};}};return chain;}};}};
  return {client,requests};
}

test('warm visits fetch a light index only; category-only changes preserve full cached metadata',async()=>{
  const {client,requests}=indexClient([row(1,{category:'Disliked'}),row(2)]);
  const result=await reconcileCachedShows(client,values);assert.equal(requests.length,1);assert.ok(!requests[0].includes('description'));assert.ok(!requests[0].includes('note'));
  assert.equal(result[0].group,'Disliked');assert.equal(result[0].description,'Keep synopsis');assert.equal(result[0].malScore,9);assert.equal(result[0].rating,8.5);
});

test('index validation fetches only added/changed rows and removes deleted rows',async()=>{
  const changed=row(1,{poster_url:'https://example.com/new.jpg'}),added=row(3),{client,requests}=indexClient([changed,added]);
  const result=await reconcileCachedShows(client,values);assert.deepEqual(requests.length,2);assert.equal(requests[1],'*');
  assert.deepEqual(result.map(item=>item.id),[id(1),id(3)]);assert.equal(result[0].poster,changed.poster_url);assert.equal(result[1].description,added.description);
});

test('cached first paint is immediate but marked unverified until the live read finishes',async()=>{
  const updates=[];let resolve;
  const stop=observeShows(()=>new Promise(done=>{resolve=done;}),(items,info)=>updates.push({items,info}),error=>{throw error;},{eventTarget:null,initialData:values});
  assert.equal(updates.length,1);assert.equal(updates[0].info.cached,true);assert.deepEqual(updates[0].items,values);
  resolve(values);await tick();assert.equal(updates.length,2);assert.equal(updates[1].info?.cached,undefined);stop();
});
