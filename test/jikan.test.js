import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createJikanClient, normalizeAnimeDetails} from '../src/jikan.js';

const record = (id = 1, extra = {}) => ({mal_id:id, title:'Cowboy Bebop', title_english:'Cowboy Bebop', titles:[{title:'カウボーイビバップ'}], year:1998, synopsis:'Space bounty hunters.', genres:[{name:'Action'},{name:'Sci-Fi'}], images:{jpg:{large_image_url:'https://cdn.myanimelist.net/images/anime/4/19644l.jpg'}}, score:8.75, ...extra});
function clientFor(handler, settings = {}) {
  const calls = [], waits = [];
  let clock = 0, active = 0, peak = 0;
  const client = createJikanClient({now:() => clock, sleep:async (ms, signal) => {signal?.throwIfAborted(); waits.push(ms); clock += ms;}, fetchImpl:async (url, options) => {
    assert.equal(url.origin, 'https://api.jikan.moe');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(options.headers, {accept:'application/json'});
    calls.push({url, options, at:clock}); active++; peak = Math.max(peak, active);
    try { return await handler(url, options, calls.length); } finally {active--;}
  }, ...settings});
  return {...client, calls, waits, peak:() => peak, advance:ms => {clock += ms;}};
}

test('anime search is key-free, preserves MAL identity and ranks a parenthesized year', async () => {
  const api = clientFor(url => {
    assert.equal(url.pathname, '/v4/anime'); assert.equal(url.searchParams.get('q'), 'Cowboy Bebop');
    assert.equal(url.searchParams.get('sfw'), 'true');
    assert.equal(url.searchParams.has('api_key'), false);
    return Response.json({data:[record(5,{year:2001}), record(), {mal_id:0,title:'Invalid'}]});
  });
  const results = await api.searchAnime('Cowboy Bebop (1998)');
  assert.deepEqual(results.map(x => x.id), [1,5]);
  assert.equal(results[0].kind, 'anime'); assert.equal(results[0].year, '1998');
  assert.equal(results[0].poster, record().images.jpg.large_image_url);
  assert.ok(results[0].titles.includes('カウボーイビバップ'));
  assert.deepEqual(await api.searchAnime('a'), []);
  assert.equal(api.calls.length, 1);
});

test('Jikan details normalize synopsis/artwork and keep MAL community scores distinct', async () => {
  const api = clientFor(url => {assert.equal(url.pathname, '/v4/anime/1'); return Response.json({data:record()});});
  assert.deepEqual(await api.animeDetails('1'), {title:'Cowboy Bebop', type:'Anime', malId:1, year:'1998', description:'Space bounty hunters.', genre:'Action · Sci-Fi', poster:record().images.jpg.large_image_url, rating:8.75});
  assert.equal(normalizeAnimeDetails(record(1,{score:null,images:{},year:null,aired:{prop:{from:{year:1998}}}})).rating, '');
  assert.equal(normalizeAnimeDetails(record(1,{score:0})).rating, '', 'no community votes must not render a zero rating');
  assert.equal(normalizeAnimeDetails(record(1,{synopsis:'a'.repeat(6000)})).description.length, 5000);
  for (const id of ['../1',0,-1,1.5,'1e2',2147483648]) await assert.rejects(() => api.animeDetails(id), /Invalid MAL/);
  assert.equal(api.calls.length, 1);
  const wrong = clientFor(() => Response.json({data:record(2)}));
  await assert.rejects(() => wrong.animeDetails(1), /different anime/);
});

test('metadata resolves by MAL ID, or a unique exact alias/year without guessing', async () => {
  const api = clientFor(url => Response.json(url.pathname === '/v4/anime' ? {data:[record(), record(2,{year:2020})]} : {data:record(Number(url.pathname.split('/').pop()))}));
  assert.equal((await api.animeMetadata({malId:1,title:'A renamed title'})).malId, 1);
  assert.equal(api.calls.length, 1, 'an exact ID must not cause a title search');
  assert.equal((await api.animeMetadata({title:'カウボーイビバップ',year:'1998'})).malId, 1);
  await assert.rejects(() => api.animeMetadata({title:'Cowboy Bebop'}), /No unique/);
  await assert.rejects(() => api.animeMetadata({title:'Unrelated',year:'1998'}), /No unique/);
});

test('all Jikan request types share a serialized queue below both public rate limits', async () => {
  const api = clientFor(async url => Response.json(url.pathname === '/v4/anime' ? {data:[]} : {data:record(Number(url.pathname.split('/').pop()))}));
  await Promise.all([api.animeDetails(1),api.searchAnime('a story'),api.animeDetails(2),api.animeDetails(3)]);
  assert.deepEqual(api.calls.map(x => x.at), [0,2000,4000,6000]);
  assert.equal(api.peak(), 1);
});

test('429/503 responses retry with Retry-After/backoff and a bounded number of attempts', async () => {
  const api = clientFor((_url, _options, call) => call === 1 ? new Response('',{status:429,headers:{'Retry-After':'2'}}) : call === 2 ? new Response('',{status:503}) : Response.json({data:record()}));
  await api.animeDetails(1);
  assert.deepEqual(api.calls.map(x => x.at), [0,2000,6000]);
  const limited = clientFor(() => new Response('',{status:429}));
  await assert.rejects(() => limited.animeDetails(1), error => error.status === 429 && /rate limiting/.test(error.message));
  assert.equal(limited.calls.length, 3);
  const longWait = clientFor(() => new Response('',{status:429,headers:{'Retry-After':'600'}}));
  await assert.rejects(() => longWait.animeDetails(1), /HTTP 429|cooldown/);
  await assert.rejects(() => longWait.animeDetails(1), /HTTP 429|cooldown/);
  assert.equal(longWait.calls.length, 1, 'a long server cooldown must not be bypassed by retrying');
});

test('aborted queued searches do not make requests or block subsequent lookups', async () => {
  let release;
  const gate = new Promise(resolve => {release = resolve;});
  const api = clientFor(async (url, _options, call) => {if (call === 1) await gate; return Response.json({data:record(Number(url.pathname.split('/').pop()))});});
  const first = api.animeDetails(1);
  await new Promise(resolve => setImmediate(resolve));
  const controller = new AbortController();
  const queued = api.searchAnime('Never requested', controller.signal);
  controller.abort();
  await assert.rejects(queued, {name:'AbortError'});
  assert.equal(api.calls.length, 1);
  release(); await first;
  await api.animeDetails(2);
  assert.equal(api.calls.length, 2);
  assert.equal(api.calls[1].url.pathname, '/v4/anime/2');
});

test('timeouts, unavailable services and malformed data produce recoverable errors', async () => {
  const timeout = clientFor((_url, options) => new Promise((_resolve,reject) => options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true})), {timeout:10});
  await assert.rejects(() => timeout.animeDetails(1), /too long/);
  for (const [response, message] of [[new Response('',{status:404}), /not found/], [new Response('',{status:500}), /HTTP 500/], [new Response('not json'), /unreadable/], [Response.json({data:{}}), /incomplete/]]) {
    const api = clientFor(() => response);
    await assert.rejects(() => api.animeDetails(1), message);
    assert.equal(api.calls.length, response.status === 500 ? 3 : 1);
  }
  const offline = clientFor(() => {throw new TypeError('Failed to fetch');});
  await assert.rejects(() => offline.searchAnime('A story'), /Could not reach Jikan/);
});

test('rate-limit cooldowns longer than thirty seconds are awaited with visible status, not silently abandoned', async () => {
  const api=clientFor((_url,_options,call)=>call===1 ? new Response('',{status:429,headers:{'Retry-After':'45'}}) : Response.json({data:record()}));
  const statuses=[];
  const saved=await api.animeDetails(1,undefined,{onStatus:value=>statuses.push(value)});
  assert.equal(saved.malId,1);assert.deepEqual(api.calls.map(call=>call.at),[0,45000]);
  assert.ok(statuses.some(value=>value.stage==='retrying' && value.status===429 && value.retryAt===45000));
});

test('transient network/timeouts retry the same MAL ID and then free the shared queue', async () => {
  const api=clientFor((_url,_options,call)=>{if(call===1) throw new TypeError('Network hiccup');return Response.json({data:record()});});
  const status=[];
  await api.animeDetails(1,undefined,{onStatus:value=>status.push(value)});
  assert.deepEqual(api.calls.map(call=>call.at),[0,2000]);
  assert.ok(status.some(value=>value.stage==='retrying' && /Could not reach Jikan/.test(value.message)));
  assert.ok(api.calls.every(call=>call.options.cache==='no-store'));
});

test('invalid preferred artwork does not hide a valid JPG fallback', () => {
  const data=record();data.images.webp={large_image_url:'javascript:invalid'};
  assert.equal(normalizeAnimeDetails(data).poster,record().images.jpg.large_image_url);
});
