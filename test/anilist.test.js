import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAniListClient,normalizeAnimeDetails,ANILIST_ENDPOINT,ANILIST_REQUEST_INTERVAL} from '../src/anilist.js';

const record = (id = 101, idMal = 1, extra = {}) => ({id,idMal,type:'ANIME',format:'TV',title:{english:'Cowboy Bebop',romaji:'Cowboy Bebop',native:'カウボーイビバップ'},synonyms:['Space bounty hunters'],startDate:{year:1998},seasonYear:1998,description:'Space bounty hunters.',genres:['Action','Sci-Fi'],coverImage:{large:`https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/${id}.jpg`},meanScore:88,...extra});
const mediaResponse = media => Response.json({data:{Media:media}});
const pageResponse = (media,hasNextPage = false) => Response.json({data:{Page:{pageInfo:{hasNextPage},media}}});
function clientFor(handler, settings = {}) {
  const calls = [],waits = [];
  let clock = 0,active = 0,peak = 0;
  const client = createAniListClient({now:()=>clock,sleep:async(ms,signal)=>{signal?.throwIfAborted();waits.push(ms);clock+=ms;},fetchImpl:async(url,options)=>{
    assert.equal(url,ANILIST_ENDPOINT);assert.equal(options.method,'POST');
    assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
    assert.deepEqual(options.headers,{accept:'application/json','content-type':'application/json'});
    const body = JSON.parse(options.body);
    assert.match(body.query,/type: ANIME/);assert.match(body.query,/coverImage\s*\{\s*large\s*\}/);
    assert.doesNotMatch(options.body,/api_key|access_token|malScore|watchStatus|personal note|mutation/i);
    calls.push({...body,url,options,at:clock});active++;peak=Math.max(peak,active);
    try {return await handler(body,options,calls.length);} finally {active--;}
  },...settings});
  return {...client,calls,waits,peak:()=>peak};
}

test('AniList title search is key-free, ranks the release year and keeps AniList IDs distinct from MAL IDs', async()=>{
  const api=clientFor(({query,variables})=>{
    assert.match(query,/Page\(/);assert.deepEqual(variables,{search:'Cowboy Bebop'});
    return pageResponse([record(105,5,{startDate:{year:2001}}),record(),record(109,null),record(0,0),record(110,10,{type:'MANGA'})]);
  });
  const results=await api.searchAnime('Cowboy Bebop (1998)');
  assert.deepEqual(results.map(item=>item.id),[101,109,105]);
  assert.equal(results[0].malId,1);assert.equal(results[1].malId,null);
  assert.equal(results[0].kind,'anime');assert.equal(results[0].year,'1998');
  assert.equal(results[0].poster,record().coverImage.large);assert.ok(results[0].titles.includes('カウボーイビバップ'));
  assert.deepEqual(await api.searchAnime('a'),[]);assert.equal(api.calls.length,1);
});

test('selected search results resolve by native AniList ID and use coverImage.large, not a MAL-ID endpoint', async()=>{
  const api=clientFor(({query,variables})=>{assert.match(query,/Media\(id: \$id, idMal: \$idMal/);assert.deepEqual(variables,{id:101});return mediaResponse(record());});
  assert.deepEqual(await api.animeDetails('101'),{title:'Cowboy Bebop',type:'Anime',malId:1,year:'1998',description:'Space bounty hunters.',genre:'Action · Sci-Fi',poster:record().coverImage.large,rating:''});
  assert.equal(normalizeAnimeDetails(record(109,null)).malId,null,'titles without a MAL mapping remain supported');
  assert.equal(normalizeAnimeDetails(record(101,1,{meanScore:99})).rating,'','AniList scores must never be stored/labeled as MAL ratings');
  for (const id of ['../1',0,-1,1.5,'1e2',2147483648]) await assert.rejects(()=>api.animeDetails(id),/Invalid AniList/);
  assert.equal(api.calls.length,1);
  const wrong=clientFor(()=>mediaResponse(record(102,1)));
  await assert.rejects(()=>wrong.animeDetails(101),/different anime/);
});

test('saved imports query AniList by idMal, not by AniList id or an ambiguous title', async()=>{
  const api=clientFor(({variables})=>{assert.deepEqual(variables,{idMal:1});return mediaResponse(record(101,1));});
  const details=await api.animeMetadata({malId:1,title:'A renamed XML title',malScore:9,watchStatus:'Completed',note:'personal note'});
  assert.equal(details.malId,1);assert.equal(api.calls.length,1);
  const wrong=clientFor(()=>mediaResponse(record(101,2)));
  await assert.rejects(()=>wrong.animeMetadata({malId:1,title:'Cowboy Bebop'}),/different anime/);
  for(const malId of [0,-1,'../1','1e2']) await assert.rejects(()=>api.animeMetadata({malId,title:'Cowboy Bebop'}),/Invalid MAL/);
});

test('title-only recovery matches a unique exact title/alias and release year without guessing remakes', async()=>{
  const api=clientFor(({variables})=>{assert.equal(typeof variables.search,'string');return pageResponse([record(),record(102,2,{startDate:{year:2020}})]);});
  const details=await api.animeMetadata({title:'カウボーイビバップ',year:'1998'});
  assert.equal(details.poster,record().coverImage.large);assert.equal(api.calls.length,1,'the title query already contains the cover and details');
  assert.equal((await api.animeMetadata({title:'Space bounty hunters (1998)'})).malId,1);
  await assert.rejects(()=>api.animeMetadata({title:'Cowboy Bebop'}),/No unique/);
  await assert.rejects(()=>api.animeMetadata({title:'Unrelated',year:'1998'}),/No unique/);
  const truncated=clientFor(()=>pageResponse([record()],true));
  await assert.rejects(()=>truncated.animeMetadata({title:'Cowboy Bebop',year:'1998'}),/No unique/);
  const noMapping=clientFor(()=>pageResponse([record(105,null)]));
  assert.equal((await noMapping.animeMetadata({title:'Cowboy Bebop'})).malId,null);
  await assert.rejects(()=>noMapping.animeMetadata({title:''}),/title or MAL ID/);
});

test('descriptions are plain bounded text, large covers are normalized and incomplete/non-anime records fail visibly',()=>{
  const details=normalizeAnimeDetails(record(101,1,{description:'<i>Space</i><br>Tom &amp; Jerry &#x2605;<script>bad()</script>',coverImage:{large:'http://example.com/large.jpg',extraLarge:'https://example.com/not-the-requested-size.jpg'}}));
  assert.equal(details.description,'Space\nTom & Jerry ★');assert.equal(details.poster,'https://example.com/large.jpg');
  assert.equal(normalizeAnimeDetails(record(101,1,{description:'a'.repeat(6000)})).description.length,5000);
  assert.equal(normalizeAnimeDetails(record(101,1,{coverImage:{large:'javascript:invalid'}})).poster,'');
  assert.equal(normalizeAnimeDetails(record(101,1,{coverImage:null,description:null,startDate:null,seasonYear:null})).poster,'');
  for(const media of [null,{},record(0),record(101,1,{type:'MANGA'}),record(101,1,{title:{},synonyms:[]})]) assert.throws(()=>normalizeAnimeDetails(media),/incomplete/);
});

test('all AniList request types share a serialized queue and retain two-second pacing', async()=>{
  assert.equal(ANILIST_REQUEST_INTERVAL,2000);
  const api=clientFor(({variables})=>variables.search ? pageResponse([]) : mediaResponse(record(variables.id || 101,variables.idMal || 1)));
  await Promise.all([api.animeDetails(101),api.searchAnime('a story'),api.animeMetadata({malId:2}),api.animeDetails(103)]);
  assert.deepEqual(api.calls.map(call=>call.at),[0,2000,4000,6000]);assert.equal(api.peak(),1);
});

test('429/5xx responses retry with Retry-After/backoff and a bounded number of attempts', async()=>{
  const api=clientFor((_body,_options,call)=>call===1 ? new Response('',{status:429,headers:{'Retry-After':'2'}}) : call===2 ? new Response('',{status:503}) : mediaResponse(record()));
  await api.animeDetails(101);assert.deepEqual(api.calls.map(call=>call.at),[0,2000,6000]);
  const limited=clientFor(()=>new Response('',{status:429}));
  await assert.rejects(()=>limited.animeDetails(101),error=>error.status===429 && /rate limiting/.test(error.message));assert.equal(limited.calls.length,3);
  const extended=clientFor(()=>new Response('',{status:429,headers:{'Retry-After':'600'}}));
  await assert.rejects(()=>extended.animeDetails(101),error=>error.pauseQueue && error.retryAt===600000);
  await assert.rejects(()=>extended.animeDetails(101),/cooldown/);assert.equal(extended.calls.length,1);
});

test('GraphQL errors in HTTP 200 responses are errors, not successful empty metadata', async()=>{
  for(const [body,status,message] of [[{data:{Media:record()},errors:[{message:'Unavailable field',status:400}]},400,/GraphQL error.*Unavailable field/],[{data:null,errors:[{message:'Not Found',status:404}]},404,/not found/]]) {
    const api=clientFor(()=>Response.json(body));
    await assert.rejects(()=>api.animeDetails(101),error=>error.status===status && message.test(error.message));assert.equal(api.calls.length,1);
  }
  const missing=clientFor(()=>mediaResponse(null));
  await assert.rejects(()=>missing.animeDetails(101),error=>error.status===404);
});

test('GraphQL rate limits and reset headers are honored even on HTTP 200, with visible countdown status', async()=>{
  const api=clientFor((_body,_options,call)=>call===1 ? Response.json({data:null,errors:[{message:'Too Many Requests',status:429}]},{headers:{'Retry-After':'45','X-RateLimit-Remaining':'0','X-RateLimit-Reset':'50'}}) : mediaResponse(record()));
  const statuses=[];
  await api.animeDetails(101,undefined,{onStatus:value=>statuses.push(value)});
  assert.deepEqual(api.calls.map(call=>call.at),[0,50000]);
  assert.ok(statuses.some(status=>status.stage==='retrying' && status.status===429 && status.retryAt===50000));
  const viaExtension=clientFor((_body,_options,call)=>call===1 ? Response.json({errors:[{message:'Rate limit',extensions:{code:'RATE_LIMITED'}}]}) : mediaResponse(record()));
  await viaExtension.animeDetails(101);assert.equal(viaExtension.calls.length,2);
});

test('a successful response that exhausts a rate window delays the next request until reset', async()=>{
  const api=clientFor(({variables},_options,call)=>Response.json({data:{Media:record(variables.id)}},{headers:call===1 ? {'X-RateLimit-Remaining':'0','X-RateLimit-Reset':'60'} : {}}));
  await api.animeDetails(101);const statuses=[];
  await api.animeDetails(102,undefined,{onStatus:value=>statuses.push(value)});
  assert.deepEqual(api.calls.map(call=>call.at),[0,60000]);assert.ok(statuses.some(status=>status.stage==='cooldown' && status.retryAt===60000));
});

test('aborted queued searches make no requests and do not block subsequent AniList lookups', async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const api=clientFor(async({variables},_options,call)=>{if(call===1) await gate;return mediaResponse(record(variables.id));});
  const first=api.animeDetails(101);await new Promise(resolve=>setImmediate(resolve));
  const controller=new AbortController(),queued=api.searchAnime('Never requested',controller.signal);controller.abort();
  await assert.rejects(queued,{name:'AbortError'});assert.equal(api.calls.length,1);
  release();await first;await api.animeDetails(102);
  assert.equal(api.calls.length,2);assert.equal(api.calls[1].variables.id,102);
});

test('timeouts/network failures retry; malformed responses and permanent HTTP failures remain recoverable', async()=>{
  const timeout=clientFor((_body,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true})),{timeout:10});
  await assert.rejects(()=>timeout.animeDetails(101),/too long/);assert.equal(timeout.calls.length,3);
  for(const [response,message,count] of [[()=>new Response('',{status:404}),/not found/,1],[()=>new Response('',{status:500}),/HTTP 500/,3],[()=>new Response('not json'),/unreadable/,1],[()=>Response.json({data:{}}),/incomplete/,1]]) {
    const api=clientFor(response);await assert.rejects(()=>api.animeDetails(101),message);assert.equal(api.calls.length,count);
  }
  const offline=clientFor(()=>{throw new TypeError('Failed to fetch');});
  await assert.rejects(()=>offline.searchAnime('A story'),/Could not reach AniList/);assert.equal(offline.calls.length,3);
  const transient=clientFor((_body,_options,call)=>{if(call===1) throw new TypeError('Network hiccup');return mediaResponse(record());});
  const statuses=[];await transient.animeDetails(101,undefined,{onStatus:value=>statuses.push(value)});
  assert.deepEqual(transient.calls.map(call=>call.at),[0,2000]);assert.ok(statuses.some(status=>status.stage==='retrying' && /Could not reach AniList/.test(status.message)));
});
