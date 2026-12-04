import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';

async function start(options = {}) {
  const server = createApp({ dbPath: ':memory:', adminPassword: 'a-long-password', tmdbKey: 'test-key', ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}
async function login(base) {
  const res = await fetch(`${base}/api/admin/login`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({password:'a-long-password'}) });
  assert.equal(res.status,200);
  return res.headers.get('set-cookie').split(';')[0];
}
const sample = {title:'Edited title',type:'TV Shows',group:'Liked',year:'2006',genre:'Comedy',description:'Edited description',poster:'https://example.com/poster.jpg',rating:8.4,note:'A note'};

test('authenticated TMDB lookup, editable save, and persistent public reads', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'watchlist-test-')); const dbPath = join(dir, 'db.sqlite');
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.pathname.endsWith('/search/tv')) return Response.json({results:[{id:9,name:'Psych',first_air_date:'2006-07-07',poster_path:'/poster.jpg'}]});
    return Response.json({name:'Psych',first_air_date:'2006-07-07',overview:'A description',genres:[{name:'Comedy'},{name:'Crime'}],poster_path:'/poster.jpg',vote_average:8.4,vote_count:10});
  };
  let {server,base} = await start({dbPath,fetchImpl:fakeFetch});
  try {
    assert.equal((await fetch(`${base}/api/admin/search?kind=tv&query=Psych`)).status,401);
    assert.equal((await fetch(`${base}/api/admin/entries`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(sample)})).status,401);
    const cookie = await login(base);
    const results = await (await fetch(`${base}/api/admin/search?kind=tv&query=Psych`,{headers:{cookie}})).json();
    assert.equal(results[0].title,'Psych'); assert.equal(calls[0].searchParams.get('api_key'),'test-key');
    const details = await (await fetch(`${base}/api/admin/details?kind=tv&id=9`,{headers:{cookie}})).json();
    assert.deepEqual(details,{title:'Psych',year:'2006',description:'A description',genre:'Comedy · Crime',poster:'https://image.tmdb.org/t/p/w500/poster.jpg',rating:8.4});
    const bad = await fetch(`${base}/api/admin/entries`,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({...sample,rating:11})});
    assert.equal(bad.status,400);
    const save = await fetch(`${base}/api/admin/entries`,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(sample)});
    assert.equal(save.status,201);
    const entries = await (await fetch(`${base}/api/entries`)).json();
    assert.equal(entries.length,1); for (const key of Object.keys(sample)) assert.equal(entries[0][key],sample[key]);
    const csrf = await fetch(`${base}/api/admin/entries`,{method:'POST',headers:{cookie,'content-type':'application/json',origin:'https://evil.example'},body:JSON.stringify(sample)});
    assert.equal(csrf.status,403);
    await new Promise(resolve=>server.close(resolve));
    ({server,base} = await start({dbPath,fetchImpl:fakeFetch}));
    assert.equal((await (await fetch(`${base}/api/entries`)).json())[0].title,'Edited title');
  } finally { await new Promise(resolve=>server.close(resolve)); rmSync(dir,{recursive:true,force:true}); }
});

test('missing configuration and upstream failures are reported without leaking credentials', async () => {
  const {server,base} = await start({tmdbKey:'',adminPassword:'a-long-password'});
  try {
    const cookie = await login(base);
    const response = await fetch(`${base}/api/admin/search?kind=movie&query=Film`,{headers:{cookie}});
    assert.equal(response.status,503); assert.match((await response.json()).error,/not configured/);
    assert.equal((await fetch(`${base}/api/admin/details?kind=tv&id=../../foo`,{headers:{cookie}})).status,400);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('public detail lookup is limited to bundled titles, checks the year, and caches TMDB metadata', async () => {
  const calls = [];
  const fakeFetch = async url => {
    calls.push(url);
    if (url.pathname === '/3/search/tv') return Response.json({results:[
      {id:1,name:'Psych',first_air_date:'1990-01-01'},
      {id:9,name:'Psych',first_air_date:'2006-07-07'},
    ]});
    return Response.json({overview:'A psychic detective.', genres:[{name:'Comedy'},{name:'Mystery'}], poster_path:'/poster.jpg', vote_average:8.4, vote_count:100});
  };
  const {server,base} = await start({fetchImpl:fakeFetch});
  try {
    const params = new URLSearchParams({type:'TV Shows',title:'Psych'});
    const first = await fetch(`${base}/api/bundled-metadata?${params}`);
    assert.equal(first.status,200);
    assert.deepEqual(await first.json(),{description:'A psychic detective.',genre:'Comedy · Mystery',poster:'https://image.tmdb.org/t/p/original/poster.jpg',rating:8.4});
    assert.equal(calls[1].pathname,'/3/tv/9');
    assert.equal((await fetch(`${base}/api/bundled-metadata?${params}`)).status,200);
    assert.equal(calls.length,2);
    assert.equal((await fetch(`${base}/api/bundled-metadata?type=Movies&title=Not%20in%20the%20collection`)).status,404);
    assert.equal(calls.length,2);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('public saved entry details return the edited values and not-found status', async () => {
  const {server,base} = await start();
  try {
    const cookie = await login(base);
    const response = await fetch(`${base}/api/admin/entries`,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(sample)});
    const {id} = await response.json();
    const detail = await (await fetch(`${base}/api/entry?id=${id}`)).json();
    for (const key of Object.keys(sample)) assert.equal(detail[key],sample[key]);
    assert.equal((await fetch(`${base}/api/entry?id=999`)).status,404);
    assert.equal((await fetch(`${base}/api/entry?id=abc`)).status,400);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('public metadata lookup does not return a different-year title', async () => {
  const {server,base} = await start({fetchImpl:async () => Response.json({results:[{id:2,name:'Psych',first_air_date:'2020-01-01'}]})});
  try {
    const response = await fetch(`${base}/api/bundled-metadata?type=TV%20Shows&title=Psych`);
    assert.equal(response.status,404);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('admin logout revokes the session and publishing stays protected', async () => {
  const {server,base} = await start();
  try {
    const badLogin = await fetch(`${base}/api/admin/login`, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'wrong'})});
    assert.equal(badLogin.status,401);
    const cookie = await login(base);
    assert.equal((await fetch(`${base}/api/admin/session`,{headers:{cookie}}).then(r=>r.json())).authenticated,true);
    const published = await fetch(`${base}/api/admin/entries`, {method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({...sample,type:'K-Dramas',group:'Favorites'})});
    assert.equal(published.status,201);
    const {id} = await published.json();
    const entry = await fetch(`${base}/api/entry?id=${id}`).then(r=>r.json());
    assert.equal(entry.type,'K-Dramas'); assert.equal(entry.group,'Favorites');
    assert.equal((await fetch(`${base}/api/admin/logout`,{method:'POST',headers:{cookie}})).status,200);
    assert.equal((await fetch(`${base}/api/admin/session`,{headers:{cookie}}).then(r=>r.json())).authenticated,false);
    assert.equal((await fetch(`${base}/api/admin/entries`,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(sample)})).status,401);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
