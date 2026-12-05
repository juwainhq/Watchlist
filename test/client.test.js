import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasSupabaseConfig, loadSiteConfig} from '../src/config.js';
import {normalizeTitle, fromShow, listShows, insertShow, deleteShow} from '../src/supabase.js';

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
  assert.deepEqual(fromShow({id:'abc',title:'Psych',type:'TV Show',category:'Favorite',poster_url:'/p.jpg',description:'d',genre:'Comedy',tmdb_rating:8.4,release_year:'2006',note:''}), {id:'abc',title:'Psych',type:'TV Shows',group:'Favorites',poster:'https://image.tmdb.org/t/p/w500/p.jpg',description:'d',genre:'Comedy',rating:8.4,year:'2006',note:''});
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
      select(fields) { assert.equal(fields,'*'); return {order(column,options) { assert.equal(column,'created_at'); assert.equal(options.ascending,false); return {order(second) {assert.equal(second,'id'); return {range:async(start,end)=> {assert.equal(start,0); assert.equal(end,499); return {data:[record],error:null};}}; }}; }}; },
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

test('deleting requires a valid UUID and an actual deleted row before reporting success', async () => {
  const id = 'f7291722-ec40-4a49-8652-1c69e91edbec';
  let calls = 0;
  const clientFor = result => ({from(table) {
    calls++;
    assert.equal(table, 'shows');
    return {delete() { return {eq(column, value) {
      assert.equal(column, 'id'); assert.equal(value, id);
      return {select(fields) { assert.equal(fields, 'id'); return {maybeSingle:async () => result}; }};
    }}; }};
  }});
  assert.deepEqual(await deleteShow(clientFor({data:{id}, error:null}), id), {id});
  assert.equal(calls, 1);
  for (const invalid of ['not-a-uuid', '', '../shows', null]) {
    await assert.rejects(() => deleteShow(clientFor({data:{id}, error:null}), invalid), /Invalid title id/);
  }
  assert.equal(calls, 1, 'invalid IDs must not send a delete');
  await assert.rejects(() => deleteShow(clientFor({data:null, error:{code:'42501', message:'permission denied'}}), id), error => error.code === '42501');
  await assert.rejects(() => deleteShow(clientFor({data:null, error:null}), id), /not deleted/, 'RLS filtering must not be reported as a successful delete');
});
