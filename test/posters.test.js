import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizePosterUrl} from '../src/posterUrl.js';
import {collection} from '../src/data.js';
import {fromShow, normalizeTitle} from '../src/supabase.js';

const canonical = 'https://image.tmdb.org/t/p/w500/artwork.jpg';
test('TMDB paths and old image sizes always become absolute HTTPS w500 URLs', () => {
  for (const source of [
    '/artwork.jpg', 'artwork.jpg', ' /artwork.jpg ',
    '/t/p/w185/artwork.jpg', 't/p/original/artwork.jpg',
    'https://image.tmdb.org/t/p/w92/artwork.jpg',
    'https://image.tmdb.org/t/p/w500/artwork.jpg',
    'https://image.tmdb.org/t/p/original/artwork.jpg?old=1#poster',
    'http://image.tmdb.org/t/p/w342/artwork.jpg',
    '//image.tmdb.org/t/p/w780/artwork.jpg',
    'https://media.themoviedb.org/t/p/w600_and_h900_bestv2/artwork.jpg',
    'https://www.themoviedb.org/t/p/original/artwork.jpg',
  ]) assert.equal(normalizePosterUrl(source), canonical, source);
  assert.equal(normalizePosterUrl('/some-poster_123.webp'), 'https://image.tmdb.org/t/p/w500/some-poster_123.webp');
});

test('missing or unsafe image URLs stay empty and custom HTTPS artwork is preserved', () => {
  for (const source of [null, undefined, '', ' ', 'null', 'undefined', '/null', '/undefined', '//', '/../../poster.jpg', 'not an image', 'javascript:alert(1)', 'data:image/svg+xml,hello', 'file:///poster.jpg', 'https://image.tmdb.org/t/p/w500/', 'https://image.tmdb.org/t/p/w500/null', 'https://user:password@example.com/poster.jpg']) {
    assert.equal(normalizePosterUrl(source), '', String(source));
  }
  assert.equal(normalizePosterUrl('https://example.com/custom/poster.jpg?version=2'), 'https://example.com/custom/poster.jpg?version=2');
  assert.equal(normalizePosterUrl('http://example.com/custom/poster.jpg'), 'https://example.com/custom/poster.jpg');
});

test('bundled artwork uses TMDB instead of third-party hotlinks; missing artwork can be resolved at runtime', () => {
  const titles = Object.values(collection).flatMap(groups => Object.values(groups).flat());
  assert.ok(titles.length > 0);
  for (const title of titles) {
    assert.equal(typeof title.poster, 'string');
    if (title.poster) assert.match(title.poster, /^https:\/\/image\.tmdb\.org\/t\/p\/w500\/[\w-]+\.(jpg|png|webp)$/i, title.title);
  }
  const movie = collection.Movies.Favorites.find(item => item.title === 'Sweet Home Alabama');
  assert.ok(movie.poster, 'use the existing TMDB movie artwork instead of the old third-party override');
  assert.equal(collection['K-Dramas'].Favorites.find(item => item.title === 'Queen of Tears').poster, '', 'missing posters use the shared lookup, not an embed-blocking third-party URL');
});

test('saved records and new publications use the same normalized poster URLs as the grid and details', () => {
  const row = {id:'saved',title:'A story',type:'Movie',category:'Liked',poster_url:'/artwork.jpg'};
  assert.equal(fromShow(row).poster, canonical);
  assert.equal(fromShow({...row,poster_url:'https://image.tmdb.org/t/p/original/artwork.jpg'}).poster, canonical);
  assert.equal(fromShow({...row,poster_url:'javascript:alert(1)'}).poster, '');
  const form = {title:'A story',type:'Movies',group:'Liked',year:'2000',description:'',genre:'',poster:'/artwork.jpg',rating:'',note:''};
  assert.equal(normalizeTitle(form).poster_url, canonical);
});
