import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contentTypes, ratingSource} from '../src/contentTypes.js';
import {collection, sections} from '../src/data.js';
import {fromShow, normalizeTitle, upsertAnimeShow} from '../src/supabase.js';

const input = {title:'Cowboy Bebop',type:'Anime',group:'Favorites',year:'1998',genre:'Action · Sci-Fi',description:'Space bounty hunters.',poster:'https://cdn.myanimelist.net/images/anime/4/19644l.jpg',rating:'8.75',malId:'1',malScore:'9',watchStatus:'Completed',note:'A personal note.'};

test('Anime is a fourth collection with the same four sections and no invented personal favorites', () => {
  assert.deepEqual(contentTypes, ['TV Shows','K-Dramas','Movies','Anime']);
  assert.deepEqual(Object.keys(collection.Anime), sections);
  assert.equal(Object.values(collection.Anime).flat().length, 0);
  assert.equal(Object.values(collection).flatMap(groups=>Object.values(groups).flat()).length, 94, 'the original collection must be preserved');
  assert.equal(ratingSource({type:'Anime'}), 'MAL'); assert.equal(ratingSource({type:'Movies'}), 'TMDB');
});

test('Anime fields round-trip without mixing MAL community, personal or TMDB scores', () => {
  const values = normalizeTitle(input);
  assert.equal(values.type, 'Anime'); assert.equal(values.tmdb_rating, null);
  assert.equal(values.mal_rating, 8.75); assert.equal(values.mal_score, 9); assert.equal(values.mal_id, 1); assert.equal(values.watch_status, 'Completed');
  assert.equal(values.category, 'Favorite'); assert.equal(values.poster_url, input.poster);
  const result = fromShow({id:'saved',...values});
  assert.equal(result.rating, 8.75); assert.equal(result.malScore, 9); assert.equal(result.malId, 1); assert.equal(result.watchStatus, 'Completed');
  assert.equal(result.type, 'Anime'); assert.equal(result.group, 'Favorites');
  assert.equal(normalizeTitle({...input,malId:'',malScore:'',watchStatus:'',rating:''}).mal_score, null);
  assert.equal(normalizeTitle({...input,type:'Movies'}).tmdb_rating, 8.75, 'non-anime ratings continue to use TMDB');
  assert.equal(Object.hasOwn(normalizeTitle({...input,type:'Movies'}), 'mal_score'), false);
  for (const malId of [0,-1,1.5,'1e2','../1',2147483648]) assert.throws(()=>normalizeTitle({...input,malId}), /MAL anime ID/);
  for (const malScore of [0,-1,11,9.5,'bad']) assert.throws(()=>normalizeTitle({...input,malScore}), /MAL score/);
  assert.throws(()=>normalizeTitle({...input,watchStatus:'Finished Airing'}), /watch status/, 'personal status is not the airing status');
});

test('MAL upserts are keyed by MAL ID, retain existing notes and require returned write confirmation', async () => {
  let payload, options;
  const clientFor = result => ({from(table) {
    assert.equal(table,'shows');
    return {upsert(values, settings) {
      payload = values; options = settings;
      return {select(fields) { assert.equal(fields, 'id,mal_id'); return {single:async()=>result}; }};
    }};
  }});
  assert.deepEqual(await upsertAnimeShow(clientFor({data:{id:'saved',mal_id:1},error:null}),input), {id:'saved',mal_id:1});
  assert.deepEqual(options,{onConflict:'mal_id'});
  assert.equal(payload.mal_id, 1); assert.equal(Object.hasOwn(payload,'note'), false, 'a missing note column is not included in the conflict update');
  assert.equal(payload.tmdb_rating, null);
  await assert.rejects(()=>upsertAnimeShow(clientFor({data:null,error:{code:'42501'}}), input), error=>error.code==='42501');
  await assert.rejects(()=>upsertAnimeShow(clientFor({data:null,error:null}),input), /did not confirm/);
  await assert.rejects(()=>upsertAnimeShow(clientFor({data:{id:'saved',mal_id:2},error:null}),input), /did not confirm/);
  await assert.rejects(()=>upsertAnimeShow(clientFor({}), {...input,type:'Movies'}), /Anime title/);
});

test('the additive migration adds constrained unique MAL fields without weakening RLS or changing existing data', () => {
  const migration = readFileSync('supabase/migrations/20261204010000_add_anime_and_mal.sql','utf8');
  assert.match(migration, /'TV Show', 'K-Drama', 'Movie', 'Anime'/);
  assert.match(migration, /mal_id integer unique check \(mal_id > 0\)/);
  assert.match(migration, /mal_score smallint check \(mal_score >= 1 and mal_score <= 10\)/);
  assert.match(migration, /type = 'Anime' and tmdb_rating is null/);
  assert.doesNotMatch(migration, /disable row level security|drop policy|grant |delete from|update public\.|truncate|drop table/i);
});
