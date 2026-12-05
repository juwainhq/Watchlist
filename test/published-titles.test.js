import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectPublishedTitles} from '../src/publishedTitles.js';
import {contentTypes} from '../src/contentTypes.js';
import {myTakeOptions} from '../src/categories.js';

const titles = [
  {id:'z',title:'Zebra Story',type:'Movies',group:'Disliked'},
  {id:'b',title:'beta Story 10',type:'Anime',group:'Liked'},
  {id:'a',title:'Alpha Story',type:'TV Shows',group:'Favorites'},
  {id:'c',title:'Café Story',type:'K-Dramas',group:'Decent'},
  {id:'d',title:'Beta Story 2',type:'Anime',group:'Liked'},
];

test('published titles default to a case-insensitive natural A–Z order', () => {
  assert.deepEqual(selectPublishedTitles(titles).map(item=>item.title), ['Alpha Story','Beta Story 2','beta Story 10','Café Story','Zebra Story']);
});

test('title search is a trimmed, case/accent-insensitive substring match', () => {
  assert.deepEqual(selectPublishedTitles(titles,{query:'   CAFÉ   '}).map(item=>item.id), ['c']);
  assert.deepEqual(selectPublishedTitles(titles,{query:'cafe'}).map(item=>item.id), ['c']);
  assert.deepEqual(selectPublishedTitles(titles,{query:'STORY'}).length, 5);
  assert.deepEqual(selectPublishedTitles(titles,{query:'  \t  '}).length, 5);
  assert.deepEqual(selectPublishedTitles([{id:'u',title:'A  Quiet\tStory',type:'Movies',group:'Liked'}],{query:'quiet story'}).map(item=>item.id), ['u']);
});

test('each of the four content types and four public categories can filter independently or together', () => {
  const matrix = contentTypes.flatMap(type=>myTakeOptions.map(({value:group},index)=>({id:`${type}-${index}`,title:`A ${type} story`,type,group})));
  for (const type of contentTypes) {
    assert.equal(selectPublishedTitles(matrix,{type}).length, 4);
    for (const {value:category} of myTakeOptions) {
      const result = selectPublishedTitles(matrix,{query:'STORY',type,category});
      assert.equal(result.length, 1);
      assert.equal(result[0].type, type);
      assert.equal(result[0].group, category);
    }
  }
  for (const {value:category} of myTakeOptions) assert.equal(selectPublishedTitles(matrix,{category}).length, 4);
  assert.equal(selectPublishedTitles(matrix,{type:'All',category:'All'}).length, 16);
});

test('search, type and category combine with AND, and unmatched filters return no titles', () => {
  assert.deepEqual(selectPublishedTitles(titles,{query:'beta',type:'Anime',category:'Liked'}).map(item=>item.id), ['d','b']);
  assert.deepEqual(selectPublishedTitles(titles,{query:'beta',type:'Movies'}), []);
  assert.deepEqual(selectPublishedTitles(titles,{type:'Anime',category:'Favorites'}), []);
  assert.deepEqual(selectPublishedTitles(titles,{query:'not published'}), []);
  assert.deepEqual(selectPublishedTitles([]), []);
});

test('sorting never mutates the source array or records and preserves deletion UUIDs', () => {
  const original = titles.map(item=>({...item}));
  const frozen = Object.freeze(original.map(item=>Object.freeze(item)));
  const selected = selectPublishedTitles(frozen,{type:'Anime'});
  assert.deepEqual(frozen, titles);
  assert.equal(selected[0], frozen[4]);
  assert.equal(selected[1], frozen[1]);
  assert.equal(selected[0].id, 'd');
});

test('identical titles retain a deterministic UUID tie-breaker and are still independently filterable', () => {
  const duplicates = [
    {id:'2',title:'Same title',type:'Movies',group:'Favorites'},
    {id:'1',title:'Same title',type:'Anime',group:'Disliked'},
  ];
  assert.deepEqual(selectPublishedTitles(duplicates).map(item=>item.id), ['1','2']);
  assert.deepEqual(selectPublishedTitles(duplicates,{category:'Favorites'}).map(item=>item.id), ['2']);
  assert.deepEqual(selectPublishedTitles(duplicates.filter(item=>item.id !== '2'),{query:'same'}).map(item=>item.id), ['1']);
});
