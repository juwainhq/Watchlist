import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectGenres,splitGenres,genreKey,matchesGenres,filterGenreGroups} from '../src/genres.js';
import {mergeCollection} from '../src/collection.js';

test('genres split provider/manual separators, deduplicate and preserve compound names',()=>{
  assert.deepEqual(splitGenres(' Comedy · Drama, Romance ; Action | Comedy\nSci-Fi & Fantasy\rDrama '),['Comedy','Drama','Romance','Action','Sci-Fi & Fantasy']);
  assert.deepEqual(splitGenres('comedy · COMEDY ·  comedy '),['comedy']);
  for(const value of [null,undefined,[],{},42,' · , ; '])assert.deepEqual(splitGenres(value),[]);
  assert.equal(genreKey('  SCI-Fi   & Fantasy  '),'sci-fi & fantasy');
  assert.equal(genreKey('Ｃｏｍｅｄｙ'),'comedy');
});

test('genre tags are alphabetic and drawn only from actual titles, not a predefined taxonomy',()=>{
  const options=collectGenres([{genre:'Solarpunk · Drama'},{genre:'Comedy, drama'},{genre:'Action | Solarpunk'},{genre:''},{}]);
  assert.deepEqual(options.map(option=>option.label),['Action','Comedy','Drama','Solarpunk']);
  assert.equal(options.filter(option=>option.key==='drama').length,1);
  assert.equal(options.some(option=>option.key==='romance'),false);
  assert.deepEqual(collectGenres([]),[]);
});

test('multiple genres match any selected exact genre, not every genre or a substring',()=>{
  const item={genre:'Comedy · Romance'};
  assert.equal(matchesGenres(item,['COMEDY','Action']),true);
  assert.equal(matchesGenres(item,['romance']),true);
  assert.equal(matchesGenres(item,['Drama','Action']),false);
  assert.equal(matchesGenres({genre:'Dark Comedy'},['Comedy']),false);
  assert.equal(matchesGenres({genre:'Sci-Fi & Fantasy'},['Sci-Fi & Fantasy']),true);
  assert.equal(matchesGenres({genre:'Sci-Fi & Fantasy'},['Fantasy']),false);
});

test('All includes missing genres; a selected genre does not pretend missing metadata matches',()=>{
  for(const genre of ['',null,undefined]){
    assert.equal(matchesGenres({genre},[]),true);
    assert.equal(matchesGenres({genre},['Drama']),false);
  }
});

test('genre and title filters compose across all categories without altering records or personal fields',()=>{
  const groups=Object.freeze({Favorites:Object.freeze([Object.freeze({id:'1',title:'A Comedy',genre:'Comedy',malScore:9,note:'Keep'})]),Liked:Object.freeze([Object.freeze({id:'2',title:'A Drama',genre:'Drama · Romance'})]),Decent:Object.freeze([{id:'3',title:'Other',genre:'Action'}]),Disliked:Object.freeze([])});
  const snapshot=JSON.stringify(groups),filtered=filterGenreGroups(groups,{query:' A ',genres:['Comedy','Romance']});
  assert.deepEqual(filtered.Favorites,[groups.Favorites[0]]);assert.deepEqual(filtered.Liked,[groups.Liked[0]]);assert.deepEqual(filtered.Decent,[]);
  assert.equal(filtered.Favorites[0],groups.Favorites[0]);assert.equal(filtered.Favorites[0].malScore,9);assert.equal(JSON.stringify(groups),snapshot);
  assert.equal(Object.values(filterGenreGroups(groups,{genres:[]})).flat().length,3);
  assert.deepEqual(filterGenreGroups({}),{});
});

test('genres search the full Anime dataset, including unmounted last entries',()=>{
  const items=Array.from({length:420},(_,index)=>({title:`Anime ${index+1}`,genre:index===419?'Hidden genre':'Adventure'}));
  const filtered=filterGenreGroups({Liked:items},{genres:['Hidden genre']});
  assert.deepEqual(filtered.Liked,[items[419]]);assert.equal(items.length,420);
});

test('each content tab has its own actual genres, while bundled originals remain filterable',()=>{
  const saved=[{id:'1',type:'Anime',group:'Liked',title:'Anime',genre:'Mecha'},{id:'2',type:'Movies',group:'Favorites',title:'A new movie',genre:'Solarpunk'}];
  const collection=mergeCollection(saved,[]);
  assert.deepEqual(collectGenres(Object.values(collection.Anime).flat()).map(option=>option.label),['Mecha']);
  assert.equal(collectGenres(Object.values(collection['TV Shows']).flat()).some(option=>option.label==='Mecha'),false);
  assert.equal(collectGenres(Object.values(collection.Movies).flat()).some(option=>option.label==='Solarpunk'),true);
  assert.ok(Object.values(filterGenreGroups(collection['TV Shows'],{genres:['Comedy']})).flat().some(item=>item.title==='Psych'));
});

test('unusual genre text is ordinary data and cannot collide with object prototypes',()=>{
  const options=collectGenres([{genre:'__proto__ · constructor · <script>'}]);
  assert.equal(options.length,3);assert.equal(matchesGenres({genre:'__proto__'},['__proto__']),true);
});
