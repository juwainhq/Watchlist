import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeLinks} from '../src/links.js';

test('GitHub Pages links stay under the project base and use shareable query routes', () => {
  const links = makeLinks(true, '/Watchlist/');
  assert.equal(links.home, '/Watchlist/');
  assert.equal(links.admin, '/Watchlist/?page=admin');
  assert.equal(links.collection('K-Dramas'), '/Watchlist/?tab=K-Dramas#collection');
  const target = new URL(links.detail({type:'TV Shows',title:'Boy Meets World'}), 'https://example.com');
  assert.equal(target.pathname, '/Watchlist/');
  assert.equal(target.searchParams.get('page'), 'title');
  assert.equal(target.searchParams.get('type'), 'TV Shows');
  assert.equal(target.searchParams.get('title'), 'Boy Meets World');
  assert.equal(links.detail({id:42}), '/Watchlist/?id=42&page=title');
});

test('Node server links preserve the original paths', () => {
  const links = makeLinks(false, '/');
  assert.equal(links.home, '/');
  assert.equal(links.admin, '/admin');
  assert.equal(links.detail({id:42}), '/title?id=42');
  assert.equal(links.collection('Movies'), '/?tab=Movies#collection');
});
