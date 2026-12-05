import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import {fromShow,normalizeTitle,upsertAnimeBatch,updateAnimeMetadata,listShows,MAL_METADATA_SAVE_TIMEOUT} from '../src/supabase.js';
import {normalizeAnimeDetails} from '../src/anilist.js';

const id='f7291722-ec40-4a49-8652-1c69e91edbec';
const input={id,title:'XML title',type:'Anime',group:'Favorites',malId:1,malScore:9,watchStatus:'Completed',poster:'',description:'',genre:'',year:'',rating:null,note:'My private curation is not an import field.',metadataState:'pending'};
const details={malId:1,title:'A different AniList alias',type:'Anime',poster:'https://cdn.myanimelist.net/images/anime/1.jpg',description:'A synopsis.',genre:'Action',year:'1998',rating:8.75};
const rowFor=item=>({id:item.id,...normalizeTitle(item),mal_metadata_state:item.metadataState});

// Exercise the real Supabase query builder, but intercept every HTTP request.
// These tests never connect to or write to the configured project.
function mockClient(handler) {
  const calls=[];
  const client=createClient('https://test-project.supabase.co','public-test-key',{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,options)=>{
      const request={url:new URL(url),method:options.method,headers:new Headers(options.headers),body:options.body ? JSON.parse(options.body) : null,signal:options.signal};
      calls.push(request);
      return handler(request);
    }},
  });
  return {client,calls};
}

test('bulk XML upserts make one confirmed request containing only list fields; metadata and notes are omitted', async () => {
  const list=[input,{...input,id:undefined,malId:5,title:'Unscored',malScore:null,group:'Decent',watchStatus:'On Hold'}];
  const {client,calls}=mockClient(request=>Response.json(request.body.map(item=>({id:`saved-${item.mal_id}`,mal_id:item.mal_id}))));
  const saved=await upsertAnimeBatch(client,list);
  assert.equal(saved.length,2);assert.equal(calls.length,1);
  const request=calls[0];
  assert.equal(request.method,'POST');assert.equal(request.url.pathname,'/rest/v1/shows');
  assert.equal(request.url.searchParams.get('on_conflict'),'mal_id');
  assert.equal(request.url.searchParams.get('select'),'id,mal_id');
  assert.match(request.headers.get('prefer'),/resolution=merge-duplicates/);
  assert.match(request.headers.get('prefer'),/missing=default/,'new rows use column defaults, not nulls for NOT NULL artwork/note columns');
  assert.match(request.headers.get('prefer'),/return=representation/);
  assert.deepEqual(request.body,[
    {title:'XML title',type:'Anime',category:'Favorite',mal_id:1,mal_score:9,watch_status:'Completed',mal_metadata_state:'pending'},
    {title:'Unscored',type:'Anime',category:'Decent',mal_id:5,mal_score:null,watch_status:'On Hold',mal_metadata_state:'pending'},
  ]);
  for(const item of request.body) for(const field of ['id','poster_url','description','genre','release_year','note','mal_rating','tmdb_rating','created_at']) assert.equal(Object.hasOwn(item,field),false,`${field} must not be replaced on a MAL-ID conflict`);
});

test('batch writes require every requested MAL ID in the returned database confirmation', async () => {
  for(const response of [[],[{id,mal_id:2}],[{mal_id:1}]]) {
    const {client}=mockClient(()=>Response.json(response));
    await assert.rejects(()=>upsertAnimeBatch(client,[input]),/did not confirm/);
  }
  const denied=mockClient(()=>Response.json({message:'Permission denied',code:'42501'},{status:403}));
  await assert.rejects(()=>upsertAnimeBatch(denied.client,[input]),error=>error.code==='42501');
});

test('invalid, oversized and normalized-duplicate save batches are rejected without HTTP requests', async () => {
  const {client,calls}=mockClient(()=>{throw new Error('No HTTP request expected');});
  for(const list of [[],[null],[{...input,type:'Movies'}],[{...input,metadataState:'working'}],[{...input,malId:0}],[input,{...input,malId:'1'}],Array.from({length:101},(_,i)=>({...input,malId:i+1}))]) await assert.rejects(()=>upsertAnimeBatch(client,list));
  assert.equal(calls.length,0);
});

test('enrichment uses an ID/MAL-ID/type-filtered UPDATE and never overwrites personal fields or XML title', async () => {
  let persisted={...rowFor(input),category:'Disliked',mal_score:3,watch_status:'Dropped',note:'A newer note.'};
  const {client,calls}=mockClient(request=>{persisted={...persisted,...request.body};return Response.json(persisted);});
  const saved=await updateAnimeMetadata(client,input,details);
  assert.equal(calls.length,1);assert.equal(calls[0].method,'PATCH');
  assert.equal(calls[0].url.searchParams.get('id'),`eq.${id}`);
  assert.equal(calls[0].url.searchParams.get('mal_id'),'eq.1');
  assert.equal(calls[0].url.searchParams.get('type'),'eq.Anime');
  assert.deepEqual(calls[0].body,{mal_metadata_state:'ready',poster_url:details.poster,description:details.description,genre:details.genre,release_year:details.year,mal_rating:8.75});
  assert.equal(saved.title,'XML title');assert.equal(saved.malScore,3);assert.equal(saved.watchStatus,'Dropped');assert.equal(saved.group,'Disliked');assert.equal(saved.note,'A newer note.');
  assert.equal(saved.rating,8.75);assert.equal(saved.metadataState,'ready');assert.equal(persisted.tmdb_rating,null);
});

test('existing artwork and metadata are omitted from enrichment patches, not rewritten from stale snapshots', async () => {
  const old={...input,...details,title:input.title,poster:'https://example.com/custom.jpg',metadataState:'pending'};
  const newer={...rowFor(old),poster_url:'https://example.com/newer-custom.jpg',description:'A newer synopsis.'};
  const {client,calls}=mockClient(request=>Response.json({...newer,...request.body}));
  const saved=await updateAnimeMetadata(client,old,details);
  assert.deepEqual(calls[0].body,{mal_metadata_state:'ready'});
  assert.equal(saved.poster,newer.poster_url);assert.equal(saved.description,newer.description);
});

test('a missing image/synopsis/rating response is still ready, while lookup failures change only the retry marker', async () => {
  const {client,calls}=mockClient(request=>Response.json({...rowFor(input),...request.body}));
  const ready=await updateAnimeMetadata(client,input,{...details,poster:'',description:'',genre:'',year:'',rating:''});
  assert.deepEqual(calls[0].body,{mal_metadata_state:'ready'});
  assert.equal(ready.metadataState,'ready');assert.equal(ready.poster,'');assert.equal(ready.rating,null);assert.equal(ready.malScore,9);
  const failed=await updateAnimeMetadata(client,input,null);
  assert.deepEqual(calls[1].body,{mal_metadata_state:'failed'});
  assert.equal(failed.note,input.note);assert.equal(failed.metadataState,'failed');
});

test('metadata cannot recreate deleted rows, report RLS-filtered writes as saved, or use the wrong MAL identity', async () => {
  const missing=mockClient(()=>Response.json([]));
  await assert.rejects(()=>updateAnimeMetadata(missing.client,input,details),/not updated|deleted/);
  assert.equal(missing.calls[0].method,'PATCH','there is no metadata upsert that could resurrect a deletion');
  const denied=mockClient(()=>Response.json({message:'Denied',code:'42501'},{status:403}));
  await assert.rejects(()=>updateAnimeMetadata(denied.client,input,details),error=>error.code==='42501');
  const invalid=mockClient(()=>{throw new Error('No request expected');});
  await assert.rejects(()=>updateAnimeMetadata(invalid.client,input,{...details,malId:2}),/different MAL ID/);
  for(const item of [{...input,id:'not-a-uuid'},{...input,malId:0},{...input,type:'Movies'}]) await assert.rejects(()=>updateAnimeMetadata(invalid.client,item,details),/Invalid saved anime/);
  assert.equal(invalid.calls.length,0);
});

test('saved metadata-state fields round-trip and resumable collections read beyond one database page', async () => {
  for(const metadataState of [null,'pending','ready','failed']) assert.equal(fromShow({...rowFor(input),mal_metadata_state:metadataState}).metadataState,metadataState);
  const rows=Array.from({length:1073},(_,i)=>({...rowFor(input),id:`saved-${i}`,mal_id:i+1}));
  const {client,calls}=mockClient(request=>Response.json(rows.slice(Number(request.url.searchParams.get('offset')),Number(request.url.searchParams.get('offset'))+Number(request.url.searchParams.get('limit')))));
  const saved=await listShows(client);
  assert.equal(saved.length,1073);assert.equal(calls.length,3);
  assert.equal(saved[1072].malId,1073);assert.ok(saved.every(item=>item.metadataState==='pending'));
});

test('the nullable metadata-state migration preserves legacy records, constraints, table grants and RLS', () => {
  const migration=readFileSync('supabase/migrations/20261204020000_track_anime_metadata.sql','utf8');
  assert.match(migration,/add column mal_metadata_state text/);
  assert.match(migration,/'pending', 'ready', 'failed'/);
  assert.match(migration,/mal_metadata_state is null or type = 'Anime'/);
  assert.doesNotMatch(migration,/set not null|default |disable row level security|drop policy|grant |delete from|update public\.|truncate|drop table/i);
});

test('poster writes validate metadata only, not stale personal fields, and require a returned saved URL', async () => {
  const {client,calls}=mockClient(request=>Response.json({...rowFor(input),...request.body}));
  await updateAnimeMetadata(client,{...input,group:'old-invalid-category',malScore:0,watchStatus:'unknown',note:undefined},details);
  assert.equal(calls[0].body.poster_url,details.poster);assert.equal(Object.hasOwn(calls[0].body,'mal_score'),false);
  assert.ok(calls[0].signal,'metadata writes have a bounded timeout rather than hanging the retry controller forever');
  const unconfirmed=mockClient(()=>Response.json(rowFor(input)));
  await assert.rejects(()=>updateAnimeMetadata(unconfirmed.client,input,details),/did not confirm the poster URL/);
});

test('a stalled Supabase poster write times out, reports unconfirmed data and permits a later retry', async () => {
  assert.equal(MAL_METADATA_SAVE_TIMEOUT,30000);
  const {client}=mockClient(request=>new Promise((_resolve,reject)=>request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true})));
  // Keep the test event loop alive; AbortSignal.timeout itself uses an unref'ed timer.
  const keepAlive=setTimeout(()=>{},1000);
  try {await assert.rejects(()=>updateAnimeMetadata(client,input,details,{timeout:10}),error=>/Timeout|aborted/i.test(error.message));}
  finally {clearTimeout(keepAlive);}
});

test('a concurrent poster save is preserved atomically instead of overwritten by a stale retry snapshot', async () => {
  const current={...rowFor(input),poster_url:'https://example.com/new-custom.jpg',mal_metadata_state:'ready'};
  const {client,calls}=mockClient(request=>{
    if(request.method==='PATCH') {
      assert.equal(request.url.searchParams.get('poster_url'),'eq.','only write artwork if the database column is still empty');
      return Response.json([]);
    }
    assert.equal(request.method,'GET');return Response.json([current]);
  });
  const result=await updateAnimeMetadata(client,input,details);
  assert.equal(result.poster,current.poster_url);assert.equal(calls.length,2);
});


test('legacy malformed poster URLs are recoverable without overwriting concurrent valid artwork', async () => {
  const legacy={...rowFor(input),poster_url:'https://',mal_metadata_state:'ready'};
  const item=fromShow(legacy);
  assert.equal(item.poster,'','invalid stored artwork is eligible for recovery');
  for (const concurrent of [false,true]) {
    let patches=0;
    const {client,calls}=mockClient(request=>{
      if(request.method==='GET') return Response.json([legacy]);
      patches++;
      assert.equal(request.url.searchParams.get('poster_url'),patches===1 ? 'eq.' : `eq.${legacy.poster_url}`);
      if(patches===1 || concurrent) return Response.json([]);
      return Response.json({...legacy,...request.body});
    });
    if(concurrent) await assert.rejects(()=>updateAnimeMetadata(client,item,details),/not updated/);
    else assert.equal((await updateAnimeMetadata(client,item,details)).poster,details.poster);
    assert.deepEqual(calls.map(request=>request.method),['PATCH','GET','PATCH']);
  }
});


test('AniList coverImage.large is saved immediately without touching existing MAL ratings or personal fields', async () => {
  const source={id:101,idMal:1,type:'ANIME',title:{romaji:'Cowboy Bebop'},description:'AniList synopsis',coverImage:{large:'https://s4.anilist.co/large/101.jpg'},meanScore:92};
  const metadata=normalizeAnimeDetails(source),existing={...input,rating:8.75};
  const {client,calls}=mockClient(request=>Response.json({...rowFor(existing),...request.body}));
  const result=await updateAnimeMetadata(client,existing,metadata);
  assert.equal(calls[0].method,'PATCH');assert.equal(calls[0].body.poster_url,source.coverImage.large);
  for(const column of ['title','category','mal_id','mal_score','mal_rating','tmdb_rating','watch_status','note']) assert.equal(Object.hasOwn(calls[0].body,column),false,`${column} must be preserved`);
  assert.equal(result.rating,8.75);assert.equal(result.malScore,9);assert.equal(result.poster,source.coverImage.large);
});

test('title-only poster updates are UUID/type/null-MAL/title guarded and do not invent a MAL ID', async () => {
  const manual={...input,malId:null,title:'Manual anime, part 2'};
  const metadata=normalizeAnimeDetails({id:987,idMal:100,type:'ANIME',title:{romaji:manual.title},coverImage:{large:'https://s4.anilist.co/large/987.jpg'}});
  const {client,calls}=mockClient(request=>Response.json({...rowFor(manual),...request.body}));
  const result=await updateAnimeMetadata(client,manual,metadata);
  assert.equal(calls.length,1);assert.equal(calls[0].method,'PATCH');
  assert.equal(calls[0].url.searchParams.get('id'),`eq.${manual.id}`);assert.equal(calls[0].url.searchParams.get('type'),'eq.Anime');
  assert.equal(calls[0].url.searchParams.get('mal_id'),'is.null');assert.equal(calls[0].url.searchParams.get('title'),`eq.${manual.title}`);
  assert.equal(Object.hasOwn(calls[0].body,'mal_id'),false);assert.equal(result.malId,null);assert.equal(result.title,manual.title);
  const renamed=mockClient(()=>Response.json([]));
  await assert.rejects(()=>updateAnimeMetadata(renamed.client,manual,metadata),/not updated/);
});
