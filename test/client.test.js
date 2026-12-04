import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasSupabaseConfig, loadSiteConfig} from '../src/config.js';
import {normalizeTitle, fromShow, listShows, insertShow} from '../src/supabase.js';
import {searchTitles, titleDetails, bundledDetails} from '../src/tmdb.js';

const title = {title:' Psych ', type:'TV Shows', group:'Favorites', year:'2006',genre:'Comedy',description:'A show',poster:'https://example.com/poster.jpg',rating:'8.4',note:''};
test('requires Supabase public configuration and validates publish fields', () => {
  assert.equal(hasSupabaseConfig({}),false);
  assert.equal(hasSupabaseConfig({supabaseUrl:'https://project.supabase.co',supabaseAnonKey:'public'}),true);
  assert.equal(hasSupabaseConfig({supabaseUrl:'http://project.example',supabaseAnonKey:'public'}),false);
  assert.equal(normalizeTitle(title).title,'Psych');
  assert.equal(normalizeTitle(title).tmdb_rating,8.4);
  assert.equal(normalizeTitle(title).type,'TV Show');
  assert.equal(normalizeTitle(title).category,'Favorite');
  assert.equal(normalizeTitle({...title,rating:''}).tmdb_rating,null);
  assert.deepEqual(fromShow({id:'abc',title:'Psych',type:'TV Show',category:'Favorite',poster_url:'p',description:'d',genre:'Comedy',tmdb_rating:8.4,release_year:'2006',note:''}), {id:'abc',title:'Psych',type:'TV Shows',group:'Favorites',poster:'p',description:'d',genre:'Comedy',rating:8.4,year:'2006',note:''});
  assert.throws(()=>normalizeTitle({...title,group:'unknown'}));
  assert.throws(()=>normalizeTitle({...title,rating:'11'}));
  assert.throws(()=>normalizeTitle({...title,poster:'javascript:alert(1)'}));
  assert.throws(()=>normalizeTitle({...title,title:'  '}));
});

test('the show repository reads public rows and inserts normalized admin edits', async () => {
  let saved;
  const record = {id:'f7291722-ec40-4a49-8652-1c69e91edbec', title:'Psych',type:'TV Show',category:'Favorite',poster_url:'',description:'A show',genre:'Comedy',tmdb_rating:8.4,release_year:'2006',note:''};
  const client = {from(table) {
    assert.equal(table,'shows');
    return {
      select(fields) { assert.equal(fields,'*'); return {order(column,options) { assert.equal(column,'created_at'); assert.equal(options.ascending,false); return {order(second) {assert.equal(second,'id'); return {range:async(start,end)=> {assert.equal(start,0); assert.equal(end,99); return {data:[record],error:null};}}; }}; }}; },
      insert(value) { saved=value; return {select(fields) { assert.equal(fields,'id'); return {single:async()=>({data:{id:record.id},error:null})}; }}; },
    };
  }};
  assert.equal((await listShows(client))[0].group,'Favorites');
  const result = await insertShow(client,title);
  assert.equal(result.id,record.id); assert.equal(saved.type,'TV Show'); assert.equal(saved.category,'Favorite'); assert.equal(saved.poster_url,title.poster);
  const denied = {from:()=>({insert:()=>({select:()=>({single:async()=>({data:null,error:{code:'42501'}})})})})};
  await assert.rejects(()=>insertShow(denied,title), error=>error.code === '42501');
});

test('configuration works for built and branch-source GitHub Pages sites', async () => {
  const config = {supabaseUrl:'https://project.supabase.co',supabaseAnonKey:'public',tmdbApiKey:'key'};
  const paths = [];
  const branchFetch = async url => {
    paths.push(url);
    return url.includes('/public/') ? Response.json(config) : new Response('not found',{status:404});
  };
  assert.deepEqual(await loadSiteConfig('/watchlist/',branchFetch),config);
  assert.deepEqual(paths,['/watchlist/watchlist-config.json','/watchlist/public/watchlist-config.json']);
  await assert.rejects(() => loadSiteConfig('/',async () => new Response('not found',{status:404})), /configuration could not be loaded/);
});
test('TMDB search and details run in the browser and match bundled titles by year', async () => {
  const oldFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(String(url));
    if (String(url).includes('watchlist-config.json')) return Response.json({tmdbApiKey:'browser-key'});
    const parsed = new URL(url);
    if (parsed.pathname.includes('/search/')) return Response.json({results:[{id:1,name:'Psych',first_air_date:'1990-01-01'},{id:9,name:'Psych',first_air_date:'2006-07-07',poster_path:'/p.jpg'}]});
    return Response.json({name:'Psych',first_air_date:'2006-07-07',overview:'A description',genres:[{name:'Comedy'}],poster_path:'/p.jpg',vote_average:8.4,vote_count:12});
  };
  try {
    const search = await searchTitles('Psych','TV Shows');
    assert.equal(search[1].poster,'https://image.tmdb.org/t/p/w92/p.jpg');
    const detail = await titleDetails(9,'TV Shows');
    assert.equal(detail.genre,'Comedy'); assert.equal(detail.rating,8.4);
    const match = await bundledDetails({title:'Psych',type:'TV Shows',year:'2006'});
    assert.equal(match.title,'Psych');
    assert.ok(urls.some(url => url.includes('/tv/9')));
    assert.ok(urls.some(url => url.includes('api_key=browser-key')));
    await assert.rejects(()=>bundledDetails({title:'Psych',type:'TV Shows',year:'2020'}),/No matching/);
    await assert.rejects(()=>titleDetails('../bad','TV Shows'),/Invalid/);
  } finally { globalThis.fetch = oldFetch; }
});
