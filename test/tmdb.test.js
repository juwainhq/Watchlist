import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchTitles, titleDetails, bundledDetails} from '../src/tmdb.js';

async function withTMDB(handler, run) {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, options) => {
    if (String(input).includes('watchlist-config.json')) return Response.json({tmdbApiKey:'browser-key'});
    const url = new URL(input);
    assert.equal(url.origin, 'https://api.themoviedb.org');
    assert.equal(url.searchParams.get('api_key'), 'browser-key');
    calls.push({url, options});
    return handler(url, options);
  };
  try { await run(calls); } finally { globalThis.fetch = originalFetch; }
}

const movie = {id:1, media_type:'movie', title:'Pay It Forward', release_date:'2000-10-20', poster_path:'/movie.jpg'};
const tv = {id:1, media_type:'tv', name:'Psych', first_air_date:'2006-07-07', poster_path:'/series.jpg'};
const korean = {id:3, media_type:'tv', name:'Queen of Tears', original_name:'눈물의 여왕', first_air_date:'2024-03-09', origin_country:['KR'], original_language:'ko', poster_path:'/kdrama.jpg'};

test('browser search covers movies, TV and K-dramas, excludes people, and preserves media kinds', async () => {
  await withTMDB(url => {
    assert.equal(url.pathname, '/3/search/multi');
    assert.equal(url.searchParams.get('query'), 'story');
    assert.equal(url.searchParams.get('include_adult'), 'false');
    return Response.json({results:[movie, tv, korean, {id:4, media_type:'person', name:'An actor', profile_path:'/person.jpg'}]});
  }, async calls => {
    const results = await searchTitles(' story ');
    assert.deepEqual(results.map(x => [x.kind, x.id, x.media]), [['movie',1,'Movie'], ['tv',1,'TV series'], ['tv',3,'K-drama']]);
    assert.equal(results[0].poster, 'https://image.tmdb.org/t/p/w500/movie.jpg');
    assert.equal(results[1].year, '2006');
    assert.deepEqual(results[0].titles, ['Pay It Forward']);
    assert.deepEqual(results[2].titles, ['Queen of Tears', '눈물의 여왕'], 'retain original/localized names for existing-title badges');
    assert.equal(calls.length, 1);
  });
});

test('parenthesized release years are removed from queries and rank the right release first', async () => {
  await withTMDB(url => {
    assert.equal(url.searchParams.get('query'), 'Pay it Forward');
    return Response.json({results:[{...movie, id:2, release_date:'2025-01-01'}, movie]});
  }, async () => {
    const results = await searchTitles('Pay it Forward (2000)');
    assert.equal(results[0].id, 1);
    assert.equal(results[0].year, '2000');
    assert.equal(results[0].poster, 'https://image.tmdb.org/t/p/w500/movie.jpg');
  });
});

test('search keeps years that are part of real titles and supports Korean queries', async () => {
  await withTMDB(url => {
    const query = url.searchParams.get('query');
    assert.ok(['Blade Runner 2049', '1917', '눈물의 여왕'].includes(query));
    return Response.json({results:query === '눈물의 여왕' ? [korean] : []});
  }, async calls => {
    await searchTitles('Blade Runner 2049');
    await searchTitles('1917');
    assert.equal((await searchTitles('눈물의 여왕'))[0].media, 'K-drama');
    assert.equal(calls.length, 3);
    assert.deepEqual(await searchTitles(' '), []);
    assert.deepEqual(await searchTitles('a'), []);
    assert.equal(calls.length, 3, 'short queries must not make API requests');
  });
});

test('details use the selected movie/TV endpoint and import all fields with full-size poster URLs', async () => {
  await withTMDB(url => {
    assert.equal(url.searchParams.get('append_to_response'), 'images');
    const record = url.pathname === '/3/movie/1' ? movie : url.pathname === '/3/tv/1' ? tv : korean;
    return Response.json({...record, overview:'A description', genres:[{name:'Drama'}, {name:'Comedy'}], vote_average:8.4, vote_count:12});
  }, async calls => {
    assert.deepEqual(await titleDetails(1, 'movie'), {
      title:'Pay It Forward', year:'2000', description:'A description', genre:'Drama · Comedy',
      poster:'https://image.tmdb.org/t/p/w500/movie.jpg', rating:8.4, type:'Movies',
    });
    assert.equal((await titleDetails(1, 'tv')).type, 'TV Shows');
    const details = await titleDetails(3, 'tv');
    assert.equal(details.type, 'K-Dramas');
    assert.equal(details.poster, 'https://image.tmdb.org/t/p/w500/kdrama.jpg');
    assert.deepEqual(calls.map(x => x.url.pathname), ['/3/movie/1', '/3/tv/1', '/3/tv/3']);
    await assert.rejects(() => titleDetails('../bad', 'tv'), /Invalid/);
    await assert.rejects(() => titleDetails(0, 'tv'), /Invalid/);
    await assert.rejects(() => titleDetails(1, 'person'), /Unknown title type/);
    assert.equal(calls.length, 3, 'invalid details must not make requests');
  });
});

test('a missing primary poster falls back to TMDB images without fabricating URLs or ratings', async () => {
  await withTMDB(url => Response.json({
    name:'A Korean series', original_language:'ko', poster_path:null,
    vote_average:0, vote_count:0,
    ...(url.pathname === '/3/tv/1' ? {images:{posters:[{file_path:'/neutral.jpg', iso_639_1:null}, {file_path:'/english.jpg', iso_639_1:'en'}]}} : {}),
  }), async () => {
    const fallback = await titleDetails(1, 'tv');
    assert.equal(fallback.poster, 'https://image.tmdb.org/t/p/w500/english.jpg');
    assert.equal(fallback.type, 'K-Dramas');
    assert.equal(fallback.rating, '');
    const missing = await titleDetails(2, 'tv');
    assert.equal(missing.poster, '');
    assert.equal(missing.description, '');
    assert.equal(missing.genre, '');
  });
  await withTMDB(() => Response.json({results:[{...movie, poster_path:null}]}), async () => {
    assert.equal((await searchTitles('Pay it Forward'))[0].poster, '');
  });
});

test('API, rate-limit and network failures are visible, not disguised as no matches', async () => {
  for (const [status, pattern] of [[401,/API key/], [403,/API key/], [429,/limit/], [500,/unavailable/]]) {
    await withTMDB(() => new Response('', {status}), async () => {
      await assert.rejects(() => searchTitles('Pay it Forward'), pattern);
      await assert.rejects(() => titleDetails(1, 'movie'), pattern);
    });
  }
  await withTMDB(() => { throw new TypeError('Failed to fetch'); }, async () => {
    await assert.rejects(() => searchTitles('Psych'), /Could not reach TMDB/);
  });
  await withTMDB(() => new Response('not JSON'), async () => {
    await assert.rejects(() => searchTitles('Psych'), /unreadable response/);
  });
});

test('search cancellation is forwarded and AbortErrors are not swallowed', async () => {
  const controller = new AbortController();
  await withTMDB((_url, options) => {
    assert.equal(options.signal, controller.signal);
    controller.abort();
    options.signal.throwIfAborted();
  }, async calls => {
    await assert.rejects(() => searchTitles('Psych', controller.signal), {name:'AbortError'});
    await assert.rejects(() => titleDetails(1, 'tv', controller.signal), {name:'AbortError'});
    assert.equal(calls.length, 1, 'an already-aborted request must not fetch');
  });
});

test('bundled details still match title, media type and year, including title aliases', async () => {
  await withTMDB(url => {
    if (url.pathname === '/3/search/multi') return Response.json({results:[
      {...tv, id:5, media_type:'movie', name:undefined, title:'Psych'},
      {...tv, id:6, first_air_date:'1990-01-01'}, tv,
    ]});
    assert.equal(url.pathname, '/3/tv/1');
    return Response.json({...tv, overview:'A psychic detective.', genres:[{name:'Comedy'}], vote_average:8.4, vote_count:12});
  }, async () => {
    assert.equal((await bundledDetails({title:'Psych', type:'TV Shows', year:'2006'})).description, 'A psychic detective.');
    await assert.rejects(() => bundledDetails({title:'Psych', type:'TV Shows', year:'2020'}), /No matching/);
  });
  await withTMDB(url => {
    if (url.pathname === '/3/search/multi') {
      assert.equal(url.searchParams.get('query'), 'The Office');
      return Response.json({results:[{...tv, name:'The Office', first_air_date:'2005-03-24'}]});
    }
    return Response.json({name:'The Office', first_air_date:'2005-03-24'});
  }, async () => {
    assert.equal((await bundledDetails({title:'The Office (US)', type:'TV Shows', year:'2005'})).title, 'The Office');
  });
});


test('poster recovery without a saved year requires a unique exact media match', async () => {
  await withTMDB(url => {
    if (url.pathname === '/3/search/multi') return Response.json({results:[movie, tv]});
    assert.equal(url.pathname, '/3/movie/1');
    return Response.json({...movie, vote_average:7.2, vote_count:10});
  }, async () => {
    assert.equal((await bundledDetails({title:'Pay It Forward', type:'Movies', year:''})).poster, 'https://image.tmdb.org/t/p/w500/movie.jpg');
  });
  await withTMDB(() => Response.json({results:[movie, {...movie,id:2,release_date:'2025-01-01'}]}), async () => {
    await assert.rejects(() => bundledDetails({title:'Pay It Forward', type:'Movies', year:''}), /No matching/);
  });
});
