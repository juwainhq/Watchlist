import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indexAddedTitles,addedTitleGroups} from '../src/addedTitles.js';
import {fromShow} from '../src/supabase.js';

const saved=(overrides={})=>({id:'94000000-0000-4000-8000-000000000001',title:'Existing Story',type:'Movies',year:'2024',group:'Favorites',...overrides});
const result=(overrides={})=>({id:10,kind:'movie',title:'Existing Story',year:'2024',...overrides});
const find=(input,items=[saved()])=>addedTitleGroups(input,indexAddedTitles(items));

test('search badges use the existing Supabase category mapping and all four public labels',()=>{
  for(const [category,group] of [['Favorite','Favorites'],['Liked','Liked'],['Decent','Decent'],['Disliked','Disliked']]){
    const item=fromShow({id:saved().id,title:'Existing Story',type:'Movie',release_year:'2024',category});
    assert.deepEqual(find(result(),[item]),[group]);
  }
});

test('matching is exact but insensitive to casing, Unicode width, whitespace and punctuation',()=>{
  assert.deepEqual(find(result({title:'  EXISTING:   STORY!  '})),['Favorites']);
  assert.deepEqual(find(result({title:'Ｅｘｉｓｔｉｎｇ Story'})),['Favorites']);
  assert.deepEqual(find(result({title:'눈물의 여왕'}),[saved({title:' 눈물의   여왕 '})]),['Favorites']);
  for(const title of ['Existing','Story','Existing Story 2','The Existing Story','',null])assert.deepEqual(find(result({title})),[]);
});

test('movie, TV and anime identities stay separate; TV/K-drama share TMDB TV identity',()=>{
  for(const [type,kind] of [['Movies','movie'],['TV Shows','tv'],['K-Dramas','tv'],['Anime','anime']]){
    assert.deepEqual(find(result({kind}),[saved({type})]),['Favorites']);
    for(const other of ['movie','tv','anime'].filter(value=>value!==kind))assert.deepEqual(find(result({kind:other}),[saved({type})]),[]);
  }
  assert.deepEqual(find(result({kind:'tv',media:'K-drama'}),[saved({type:'TV Shows',group:'Liked'})]),['Liked']);
  assert.deepEqual(find(result({kind:'tv',media:'TV series'}),[saved({type:'K-Dramas',group:'Decent'})]),['Decent']);
  assert.deepEqual(find(result({kind:'person'})),[]);
});

test('known release years distinguish remakes while missing legacy years still support exact matches',()=>{
  assert.deepEqual(find(result({year:'1998'})),[]);
  assert.deepEqual(find(result({year:2024})),['Favorites']);
  assert.deepEqual(find(result(),[saved({year:'2024–2026'})]),['Favorites']);
  assert.deepEqual(find(result(),[saved({year:'20240'})]),['Favorites'],'unrecognized legacy year is unknown, not a different release');
  for(const year of ['',null,undefined]){
    assert.deepEqual(find(result({year})),['Favorites']);
    assert.deepEqual(find(result(),[saved({year})]),['Favorites']);
  }
});

test('provider original/alternate names recognize localized titles without fuzzy substring guesses',()=>{
  assert.deepEqual(find(result({title:'English title',titles:['English title','눈물의 여왕']}),[saved({title:'눈물의 여왕'})]),['Favorites']);
  assert.deepEqual(find(result({title:'English title',titles:['Another story']})),[]);
  assert.deepEqual(find(result({title:'English title',titles:'Existing Story'})),[]);
  assert.deepEqual(find(result({kind:'anime',title:'English title',titles:['Romaji title','日本語の題名']}),[saved({type:'Anime',title:'Romaji title',malId:null})]),['Favorites']);
});

test('stable MAL IDs recognize renamed XML imports, never confuse native AniList IDs with MAL IDs',()=>{
  const items=[saved({title:'XML romaji title',type:'Anime',malId:1,year:'',group:'Liked'})];
  assert.deepEqual(find(result({kind:'anime',title:'Translated English title',id:900,malId:'1'}),items),['Liked']);
  assert.deepEqual(find(result({kind:'anime',title:'Translated English title',id:1,malId:900}),items),[]);
  assert.deepEqual(find(result({kind:'anime',title:'Translated English title',id:1}),items),[]);
  assert.deepEqual(find(result({kind:'anime',title:'Different title',malId:1,year:'1998'}),[saved({type:'Anime',malId:1,year:'2024'})]),['Favorites'],'stable identity takes priority over old display metadata');
});

test('conflicting MAL identities never fall back to same-title/year anime; manual entries still match',()=>{
  assert.deepEqual(find(result({kind:'anime',malId:2}),[saved({type:'Anime',malId:1})]),[]);
  assert.deepEqual(find(result({kind:'anime',malId:2}),[saved({type:'Anime',malId:null})]),['Favorites']);
  assert.deepEqual(find(result({kind:'anime',malId:null}),[saved({type:'Anime',malId:1})]),['Favorites']);
});

test('existing duplicates report unique categories in section order without mutating/sorting any records',()=>{
  const items=Object.freeze(['Disliked','Liked','Favorites','Liked','Decent'].map((group,index)=>Object.freeze(saved({id:`94000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,group,note:'Keep this note.',poster:'https://example.com/original.jpg',createdAt:'2024-01-01T00:00:00Z'}))));
  const before=JSON.stringify(items),index=indexAddedTitles(items);
  assert.deepEqual(addedTitleGroups(result({titles:['Existing Story','Existing Story']}),index),['Favorites','Liked','Decent','Disliked']);
  assert.equal(JSON.stringify(items),before);assert.equal(items[0].group,'Disliked');
});

test('rebuilding from current rows reflects category changes, publications and deletions',()=>{
  assert.deepEqual(find(result(),[]),[]);
  assert.deepEqual(find(result(),[saved()]),['Favorites']);
  assert.deepEqual(find(result(),[saved({group:'Decent'})]),['Decent']);
  assert.deepEqual(find(result(),[]),[]);
});

test('only valid database records participate; unknown/loading/error snapshots cannot imply a match',()=>{
  for(const item of [saved({id:undefined}),saved({id:'seed-story'}),saved({type:'Unknown'}),saved({group:'Unknown'}),saved({title:''}),null])assert.deepEqual(find(result(),[item]),[]);
  assert.deepEqual(addedTitleGroups(result(),null),[]);
  assert.deepEqual(addedTitleGroups(null,indexAddedTitles([saved()])),[]);
  assert.deepEqual(find(result({title:'',titles:[null,1,'   ']})),[]);
});
