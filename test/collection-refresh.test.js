import {test} from 'node:test';
import assert from 'node:assert/strict';
import {observeShows} from '../src/supabase.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function timers() {
  let sequence=0;
  const pending=new Map(),delays=[];
  return {
    pending,delays,
    schedule(fn,ms) {delays.push(ms);pending.set(++sequence,fn);return sequence;},
    cancel(id) {pending.delete(id);},
    async fire() {assert.equal(pending.size,1);const [id,fn]=pending.entries().next().value;pending.delete(id);fn();await tick();},
  };
}
const pendingAnime={id:'saved-anime',type:'Anime',metadataState:'pending',poster:''};

test('public collections refresh persisted artwork while pending and stop polling once metadata is ready/failed', async () => {
  const clock=timers(),events=new EventTarget(),updates=[];
  let loads=0,items=[pendingAnime];
  const stop=observeShows(async()=>{loads++;return items;},data=>updates.push(data),error=>{throw error;},{...clock,pollForMetadata:true,eventTarget:events});
  await tick();assert.equal(loads,1);assert.equal(clock.pending.size,1);
  items=[{...pendingAnime,poster:'https://example.com/now-saved.jpg'}];
  await clock.fire();assert.equal(loads,2);assert.equal(updates.at(-1)[0].poster,items[0].poster);
  items=[{...pendingAnime,metadataState:'ready'},{...pendingAnime,id:'failed',metadataState:'failed'}];
  await clock.fire();assert.equal(loads,3);assert.equal(clock.pending.size,0);
  events.dispatchEvent(new Event('focus'));await tick();assert.equal(loads,4,'the existing focus refresh remains available');
  stop();events.dispatchEvent(new Event('focus'));await tick();assert.equal(loads,4);
});

test('hidden tabs skip metadata polling, and unsubscribing clears the next refresh', async () => {
  const clock=timers();let visible=false,loads=0;
  const stop=observeShows(async()=>{loads++;return [pendingAnime];},()=>{},error=>{throw error;},{...clock,pollForMetadata:true,isVisible:()=>visible,eventTarget:null});
  await tick();await clock.fire();assert.equal(loads,1);assert.equal(clock.pending.size,1);
  visible=true;await clock.fire();assert.equal(loads,2);
  stop();assert.equal(clock.pending.size,0);
});

test('background refreshes never overlap and ignore in-flight results after unmount', async () => {
  const clock=timers(),events=new EventTarget();let release,loads=0,updates=0;
  const stop=observeShows(()=>{loads++;return new Promise(resolve=>{release=resolve;});},()=>{updates++;},error=>{throw error;},{...clock,pollForMetadata:true,eventTarget:events});
  events.dispatchEvent(new Event('focus'));events.dispatchEvent(new Event('focus'));
  assert.equal(loads,1);stop();release([pendingAnime]);await tick();
  assert.equal(updates,0);assert.equal(clock.pending.size,0);
});

test('normal admin subscriptions do not start an extra public polling loop', async () => {
  const clock=timers();let updates=0;
  const stop=observeShows(async()=>[pendingAnime],()=>{updates++;},error=>{throw error;},{...clock,eventTarget:null});
  await tick();assert.equal(updates,1);assert.equal(clock.pending.size,0);stop();
});

test('failed/ready records with no poster keep refreshing during explicit recovery, with idle backoff', async () => {
  const clock=timers();let items=[{...pendingAnime,malId:1,metadataState:'failed'}];
  const stop=observeShows(async()=>items,()=>{},error=>{throw error;},{...clock,pollForMetadata:true,eventTarget:null});
  await tick();assert.deepEqual(clock.delays,[10000]);
  await clock.fire();await clock.fire();await clock.fire();await clock.fire();
  assert.deepEqual(clock.delays,[10000,20000,40000,60000,60000]);
  items=[{...items[0],metadataState:'ready'}];await clock.fire();
  assert.equal(clock.delays.at(-1),10000,'new progress resets idle backoff even if an earlier response was marked ready');
  items=[{...items[0],poster:'https://example.com/recovered.jpg'}];await clock.fire();
  assert.equal(clock.pending.size,0);stop();
});


test('a manual title-only Anime poster is watched while AniList recovery saves it', async () => {
  const clock=timers();let items=[{...pendingAnime,title:'Manual anime',malId:null,metadataState:'ready'}];
  const stop=observeShows(async()=>items,()=>{},error=>{throw error;},{...clock,pollForMetadata:true,eventTarget:null});
  await tick();assert.equal(clock.pending.size,1);
  items=[{...items[0],poster:'https://s4.anilist.co/large/manual.jpg'}];await clock.fire();
  assert.equal(clock.pending.size,0);stop();
});
