import {test} from 'node:test';
import assert from 'node:assert/strict';
import {myTakeOptions, publicationMessage, sectionAnchor} from '../src/categories.js';
import {sections} from '../src/seed.js';
import {contentTypes} from '../src/contentTypes.js';
import {fromShow, normalizeTitle} from '../src/supabase.js';

test('My Take has the exact requested labels and keeps the existing public categories', () => {
  assert.deepEqual(myTakeOptions.map(option => option.label), ['Favorite','Liked','Decent','Disliked']);
  assert.deepEqual(myTakeOptions.map(option => option.value), sections);
  assert.deepEqual(sections.map(sectionAnchor), ['section-favorites','section-liked','section-decent','section-disliked']);
  assert.equal(sectionAnchor(undefined), 'collection');
  assert.equal(sectionAnchor('unknown'), 'collection');
});

test('every personal rating round-trips to the destination named in the publish confirmation', () => {
  for (const type of contentTypes) for (const option of myTakeOptions) {
    const form = {title:'Psych',type,group:option.value,year:'2006',description:'',genre:'',poster:'',rating:'8.4',note:''};
    const saved = normalizeTitle(form);
    assert.equal(saved.category, option.label, 'Favorite in the editor maps to the Favorite database category');
    assert.equal(type === 'Anime' ? saved.mal_rating : saved.tmdb_rating, 8.4, 'community scores must remain separate from My Take');
    const record = fromShow({id:'saved',...saved});
    assert.equal(record.type, type);
    assert.equal(record.group, option.value);
    assert.equal(publicationMessage(record), `Psych has been added to ${type} → ${option.value}.`);
  }
});

test('confirmation uses the submitted title and destination rather than reset form defaults', () => {
  const submitted = {title:'  Queen of Tears  ',type:'K-Dramas',group:'Liked'};
  const published = {...submitted,id:'saved'};
  submitted.title = ''; submitted.type = 'TV Shows'; submitted.group = 'Favorites';
  assert.equal(publicationMessage(published), 'Queen of Tears has been added to K-Dramas → Liked.');
});
