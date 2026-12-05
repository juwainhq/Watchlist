import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMetadataLoader} from '../src/titleMetadata.js';

const item = {title:'A story', type:'Movies', year:'2000'};
const metadata = (title = item.title) => ({title,type:'Movies',year:'2000',description:'The story.',genre:'Drama',poster:'https://image.tmdb.org/t/p/w500/artwork.jpg',rating:7.2});
function memoryStorage() {
  const values = new Map();
  return {getItem:key => values.get(key) || null, setItem:(key,value) => values.set(key,value), values};
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('grid and detail requests share a single lookup and cache public metadata across navigation', async () => {
  const store = memoryStorage();
  let calls = 0, release;
  const load = createMetadataLoader(async () => { calls++; await new Promise(resolve => {release = resolve;}); return metadata(); }, {storage:() => store});
  const grid = load(item);
  const detail = load({...item,poster:'/old.jpg',group:'Favorites'});
  await tick();
  assert.equal(calls, 1);
  release();
  assert.deepEqual(await grid, await detail);
  assert.deepEqual(await load(item), metadata());
  assert.equal(calls, 1);
  const nextPage = createMetadataLoader(async () => { throw new Error('The cached record must be reused.'); }, {storage:() => store});
  assert.deepEqual(await nextPage(item), metadata());
  assert.equal(store.values.size, 1);
});

test('grid lookups are concurrency-limited instead of flooding TMDB with requests', async () => {
  let active = 0, peak = 0;
  const releases = [];
  const load = createMetadataLoader(async input => {
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => releases.push(resolve));
    active--; return metadata(input.title);
  }, {storage:() => undefined});
  const requests = Array.from({length:11}, (_, index) => load({...item,title:`Story ${index}`}));
  await tick();
  assert.equal(active, 4);
  while (releases.length) { releases.splice(0).forEach(resolve => resolve()); await tick(); }
  assert.equal((await Promise.all(requests)).length, 11);
  assert.equal(peak, 4);
});

test('unmounting a card does not cancel shared details; aborted observers get no stale result', async () => {
  const controller = new AbortController();
  let finish, calls = 0;
  const load = createMetadataLoader(async () => { calls++; await new Promise(resolve => {finish = resolve;}); return metadata(); }, {storage:() => undefined});
  const grid = load(item, controller.signal);
  const detail = load(item);
  const aborted = assert.rejects(grid, {name:'AbortError'});
  controller.abort();
  await aborted;
  await tick();
  finish();
  assert.deepEqual(await detail, metadata());
  assert.equal(calls, 1);
  await assert.rejects(() => load({...item,title:'Never fetched'}, controller.signal), {name:'AbortError'});
  assert.equal(calls, 1);
});

test('broken artwork and expired records refresh, while network failures are not persisted', async () => {
  const store = memoryStorage();
  let calls = 0, clock = 1000;
  const load = createMetadataLoader(async () => { calls++; return metadata(); }, {storage:() => store, now:() => clock});
  await load(item);
  await load(item, undefined, {refresh:true});
  assert.equal(calls, 2, 'an image error must be able to bypass stale artwork');
  clock += 24 * 60 * 60 * 1000 + 1;
  await load(item);
  assert.equal(calls, 3);
  let fail = true;
  const recovery = createMetadataLoader(async () => { if (fail) throw new Error('Offline'); return metadata(); }, {storage:() => undefined});
  await assert.rejects(() => recovery(item), /Offline/);
  fail = false;
  assert.deepEqual(await recovery(item), metadata());
});

test('disabled/corrupt browser storage never prevents artwork from loading', async () => {
  const blocked = () => { throw new Error('Storage is disabled'); };
  assert.deepEqual(await createMetadataLoader(async () => metadata(), {storage:blocked})(item), metadata());
  const store = {getItem:() => '{invalid JSON', setItem:() => { throw new Error('Quota exceeded'); }};
  assert.deepEqual(await createMetadataLoader(async () => metadata(), {storage:() => store})(item), metadata());
});

test('a stalled lookup times out and frees the queue for the next title', async () => {
  const load = createMetadataLoader(async (input, signal) => {
    if (input.title !== 'Stalled') return metadata(input.title);
    await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true}));
  }, {concurrency:1, timeout:10, storage:() => undefined});
  const stalled = load({...item,title:'Stalled'});
  const next = load({...item,title:'Next story'});
  await assert.rejects(stalled, {name:'AbortError'});
  assert.equal((await next).title, 'Next story');
});

test('cache keys distinguish remakes/media and remember genuinely missing artwork', async () => {
  let calls = 0;
  const load = createMetadataLoader(async () => { calls++; return {...metadata(),poster:''}; }, {storage:() => undefined});
  assert.equal((await load(item)).poster, '');
  assert.equal((await load(item)).poster, '');
  assert.equal(calls, 1);
  await load({...item,year:'2025'});
  await load({...item,type:'TV Shows'});
  assert.equal(calls, 3);
});

test('Anime metadata keeps exact MAL IDs through the queue and cache, but no personal list fields', async () => {
  const store = memoryStorage();
  const inputs = [];
  const load = createMetadataLoader(async input => {
    inputs.push(input);
    assert.equal(Object.hasOwn(input, 'malScore'), false);
    assert.equal(Object.hasOwn(input, 'watchStatus'), false);
    assert.equal(Object.hasOwn(input, 'note'), false);
    return {...metadata(input.title),type:'Anime',malId:Number(input.malId),poster:`https://cdn.myanimelist.net/images/anime/${input.malId}.jpg`};
  }, {storage:() => store});
  const first = {title:'Same anime title',type:'Anime',year:'1998',malId:1,malScore:9,watchStatus:'Completed',note:'Personal'};
  assert.equal((await load(first)).malId, 1);
  assert.equal((await load({...first,title:'Renamed title',year:''})).malId, 1);
  assert.equal(inputs.length, 1, 'the MAL ID, not a translated title, identifies the anime');
  assert.equal((await load({...first,malId:2})).malId, 2);
  assert.equal(inputs.length, 2, 'same-title anime with different MAL IDs must never collide');
  const anotherPage = createMetadataLoader(async()=>{throw new Error('Use persisted anime metadata');}, {storage:()=>store});
  assert.equal((await anotherPage(first)).malId, 1);
  assert.doesNotMatch([...store.values.values()].join(''), /malScore|watchStatus|Personal/);
});


test('AniList Anime cache keys bypass stale empty Jikan results without discarding the TMDB cache', async () => {
  const store=memoryStorage(),expires=1000+24*60*60*1000;
  const anime={title:'Cowboy Bebop',type:'Anime',year:'1998',malId:1};
  store.setItem('watchlist:title-metadata:v2',JSON.stringify([
    [JSON.stringify(['Anime','mal',1]),{expires,data:{...metadata(anime.title),type:'Anime',malId:1,poster:''}}],
    [JSON.stringify([item.type,item.title,item.year]),{expires,data:metadata()}],
  ]));
  let calls=0;
  const load=createMetadataLoader(async input=>{calls++;return {...metadata(input.title),type:'Anime',malId:input.malId,poster:'https://s4.anilist.co/large/101.jpg',rating:''};},{storage:()=>store,now:()=>1000});
  assert.equal((await load(anime)).poster,'https://s4.anilist.co/large/101.jpg');assert.equal(calls,1,'the old missing cover is not reused');
  assert.deepEqual(await load(item),metadata());assert.equal(calls,1,'the pre-existing TMDB cache is retained');
});

test('Anime title-only metadata without a MAL mapping can be cached safely across navigation', async () => {
  const store=memoryStorage(),manual={title:'Manual anime',type:'Anime',year:'1998'};
  let calls=0;
  const load=createMetadataLoader(async input=>{calls++;return {...metadata(input.title),type:'Anime',malId:null,rating:'',poster:'https://s4.anilist.co/large/manual.jpg'};},{storage:()=>store});
  await load(manual);await load(manual);assert.equal(calls,1);
  const nextPage=createMetadataLoader(()=>{throw new Error('Use the cached AniList result');},{storage:()=>store});
  assert.equal((await nextPage(manual)).malId,null);
});
