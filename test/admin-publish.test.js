import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newTitleDraft} from '../src/adminDraft.js';
import {insertShow,normalizeTitle} from '../src/supabase.js';
import {publicationMessage} from '../src/categories.js';
import {contentTypes} from '../src/contentTypes.js';

const defaults={title:'',type:'TV Shows',group:'Favorites',year:'',genre:'',description:'',poster:'',rating:'',note:'',malId:'',malScore:'',watchStatus:''};
const firstId='80000000-0000-4000-8000-000000000001',secondId='80000000-0000-4000-8000-000000000002';

test('a new publication draft clears every field and restores the original type/category defaults',()=>{
  assert.deepEqual(newTitleDraft(),defaults);
  assert.equal(normalizeTitle({...newTitleDraft(),title:'Next story'}).type,'TV Show');
  assert.equal(normalizeTitle({...newTitleDraft(),title:'Next story'}).category,'Favorite');
});

test('each reset is a fresh object without the previous saved/provider identity or personal fields',()=>{
  const previous=newTitleDraft();
  Object.assign(previous,{id:firstId,title:'Previous anime',type:'Anime',group:'Disliked',year:'2006',description:'Previous synopsis',genre:'Drama',poster:'https://example.com/old.jpg',rating:8.2,note:'Old note',malId:405,malScore:6,watchStatus:'Completed',tmdbId:101,metadataState:'ready'});
  const next=newTitleDraft();
  assert.notEqual(previous,next);assert.deepEqual(next,defaults);
  for(const field of ['id','tmdbId','metadataState'])assert.equal(Object.hasOwn(next,field),false);
  next.title='The next story';assert.equal(previous.title,'Previous anime');assert.equal(newTitleDraft().title,'');
});

test('a new entry after any content type has no old metadata, score, status or poster in its insert payload',()=>{
  for(const type of contentTypes){
    const previous={...newTitleDraft(),title:'Previous',type,group:'Liked',rating:9,malId:405,malScore:8,watchStatus:'Completed'};
    assert.equal(normalizeTitle(previous).title,'Previous');
    const payload=normalizeTitle({...newTitleDraft(),title:'New title',type});
    for(const field of ['poster_url','description','genre','release_year','note'])assert.equal(payload[field],'');
    assert.equal(payload.tmdb_rating,null);
    if(type==='Anime')for(const field of ['mal_rating','mal_id','mal_score','watch_status'])assert.equal(payload[field],null);
    else for(const field of ['mal_id','mal_score','watch_status'])assert.equal(Object.hasOwn(payload,field),false);
  }
});

test('consecutive manual publications insert distinct UUIDs, never update/upsert or reuse a submitted identity',async()=>{
  const writes=[],ids=[firstId,secondId];
  const client={from(table){
    assert.equal(table,'shows');
    return {insert(values){
      const id=ids[writes.length];writes.push(structuredClone(values));
      return {select(fields){assert.equal(fields,'id');return {single:async()=>({data:{id},error:null})};}};
    }};
  }};
  const first={...newTitleDraft(),title:'First anime',type:'Anime',group:'Liked',malId:405,malScore:8,watchStatus:'Completed',note:'Keep this note.'};
  const savedFirst=await insertShow(client,first),firstPayload=structuredClone(writes[0]);
  const second={...newTitleDraft(),title:'Second story',id:firstId,tmdbId:101};
  const savedSecond=await insertShow(client,second);
  assert.deepEqual(savedFirst,{id:firstId});assert.deepEqual(savedSecond,{id:secondId});
  assert.deepEqual(writes[0],firstPayload);assert.equal(writes[1].title,'Second story');
  for(const payload of writes)for(const field of ['id','tmdbId'])assert.equal(Object.hasOwn(payload,field),false);
  for(const field of ['mal_id','mal_score','watch_status'])assert.equal(Object.hasOwn(writes[1],field),false);
  assert.equal(writes[1].note,'');
});

test('an empty or malformed insert confirmation is not success and must not authorize discarding the draft',async()=>{
  for(const data of [null,undefined,{},[],{id:''},{id:'old-provider-id'},{id:101}]){
    const client={from:()=>({insert:()=>({select:()=>({single:async()=>({data,error:null})})})})};
    await assert.rejects(()=>insertShow(client,{...newTitleDraft(),title:'Keep this draft'}),/did not confirm.*Check your published titles before retrying/);
  }
});

test('a saved-title confirmation is independent of the cleared and subsequently edited draft',()=>{
  let draft={...newTitleDraft(),title:'  Just saved  ',type:'Movies',group:'Decent'};
  const submitted={...draft,title:draft.title.trim()},published={id:firstId,title:submitted.title,type:submitted.type,group:submitted.group};
  draft=newTitleDraft();draft.title='Next unsaved title';draft.group='Liked';
  assert.equal(publicationMessage(published),'Just saved has been added to Movies → Decent.');
  assert.equal(published.id,firstId);
});
