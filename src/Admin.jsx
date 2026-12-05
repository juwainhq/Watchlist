import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, Bookmark, Check, Clapperboard, ExternalLink, Film, Heart, LoaderCircle, LockKeyhole, LogOut, Search, Sparkles} from 'lucide-react';
import {myTakeOptions, publicationMessage} from './categories.js';
import {links} from './links';
import {observeAdmin, login as supabaseLogin, logout as supabaseLogout, publishTitle, subscribeTitles, deleteTitle} from './supabase';
import {searchTitles, titleDetails} from './tmdb';
import {searchAnime, animeDetails} from './anilist.js';
import {contentTypes, ratingSource} from './contentTypes.js';
import {groupForMalScore, watchStatuses} from './anime.js';
import MalImport from './MalImport';
import PublishedTitles from './PublishedTitles';
import {newTitleDraft} from './adminDraft.js';
import {indexAddedTitles,addedTitleGroups} from './addedTitles.js';

export default function Admin() {
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const busy = Boolean(pending);
  const [form, setForm] = useState(newTitleDraft);
  const [draftVersion, setDraftVersion] = useState(0);
  const searchRequest = useRef(null), entryRequest = useRef(null);
  const [query, setQuery] = useState('');
  const [lookupSource, setLookupSource] = useState('tmdb');
  const sourceName = lookupSource === 'anilist' ? 'AniList' : 'TMDB';
  const [results, setResults] = useState([]);
  const [searchState, setSearchState] = useState('idle');
  const [message, setMessage] = useState('');
  const [published, setPublished] = useState(null);
  const confirmationRef = useRef(null);
  const [lookupError, setLookupError] = useState('');
  const [revision, setRevision] = useState(0);
  const [titles, setTitles] = useState([]);
  const [titlesLoading, setTitlesLoading] = useState(true);
  const [titlesError, setTitlesError] = useState('');
  const addedTitles = useMemo(()=>titlesLoading || titlesError ? null : indexAddedTitles(titles),[titles,titlesLoading,titlesError]);
  const [collectionRevision, setCollectionRevision] = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleteMessage, setDeleteMessage] = useState('');
  const alive = useRef(true);
  const signedIn = useRef(false);
  signedIn.current = session?.status === 'signed-in';
  useEffect(() => {
    alive.current = true;
    return () => {alive.current = false;searchRequest.current?.abort();entryRequest.current?.controller?.abort();entryRequest.current = null;};
  }, []);

  useEffect(() => observeAdmin(setSession), []);
  useEffect(() => { if (published) confirmationRef.current?.focus(); }, [published]);
  useEffect(() => {
    if (session?.status !== 'signed-in') { setTitles([]); return; }
    setTitlesLoading(true);
    setTitlesError('');
    return subscribeTitles(items => {
      setTitles(items); setTitlesError(''); setTitlesLoading(false);
    }, e => {
      setTitlesError(e.message || 'Could not load your collection.'); setTitlesLoading(false);
    }, {cache:false});
  }, [session?.status, collectionRevision]);
  useEffect(() => {
    setLookupError('');
    setResults([]);
    if (session?.status !== 'signed-in' || query.trim().length < 2) { setSearchState('idle'); return; }
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearchState('waiting');
    const timer = setTimeout(async () => {
      if (controller.signal.aborted) return;
      setSearchState('loading');
      try {
        const data = await (lookupSource === 'anilist' ? searchAnime : searchTitles)(query.trim(), controller.signal);
        if (!controller.signal.aborted) { setResults(data); setSearchState('done'); }
      } catch (e) {
        if (!controller.signal.aborted) { setLookupError(e.message); setSearchState('error'); }
      }
    }, 400);
    return () => {clearTimeout(timer);controller.abort();if(searchRequest.current === controller)searchRequest.current = null;};
  }, [query, lookupSource, session?.status, revision]);

  function resetEntryDraft() {
    // Clear lookup state synchronously, even if query/source already have their
    // default values. Aborted late responses cannot refill this fresh entry.
    searchRequest.current?.abort();
    entryRequest.current?.controller?.abort();
    setForm(newTitleDraft());setQuery('');setResults([]);setSearchState('idle');
    setLookupSource('tmdb');setLookupError('');setMessage('');setError('');
    // Fresh DOM controls also discard the previous entry's native input state.
    // The saved-title confirmation lives outside this keyed form/lookup area.
    setDraftVersion(value=>value+1);
  }
  const change = (key, value) => setForm(previous => ({...previous,[key]:value}));
  function changeType(type) {
    setLookupSource(type === 'Anime' ? 'anilist' : 'tmdb'); setQuery(''); setResults([]);
    setForm(previous => ({...previous, type, ...((type === 'Anime') !== (previous.type === 'Anime') ? {rating:'',malId:'',malScore:'',watchStatus:''} : {})}));
  }
  async function login(e) {
    e.preventDefault(); setPending('login'); setError('');
    try { await supabaseLogin(email.trim(),password); setPassword(''); }
    catch { setError('Sign-in failed. Check your email and password, or try again later.'); } finally { setPending(''); }
  }
  async function logout() {
    try {
      await supabaseLogout();resetEntryDraft();
      setPublished(null); setDeleteMessage(''); setDeleteError('');
    } catch { setError('Could not sign out. Please try again.'); }
  }
  async function selectResult(result) {
    if (busy || entryRequest.current) return;
    const operation = {kind:'lookup',controller:new AbortController()};
    entryRequest.current = operation;
    const current = () => alive.current && signedIn.current && entryRequest.current === operation && !operation.controller.signal.aborted;
    setPending('lookup'); setLookupError(''); setError(''); setMessage(''); setPublished(null);
    try {
      const anime = result.kind === 'anime';
      const source = anime ? 'AniList' : 'TMDB';
      const details = await (anime ? animeDetails(result.id,operation.controller.signal) : titleDetails(result.id,result.kind,operation.controller.signal));
      if (!current()) return;
      setForm(previous => ({...previous,malId:'',malScore:'',watchStatus:'',...details}));
      setQuery(''); setResults([]);
      setMessage(details.poster ? `Details imported from ${source}. Review and edit anything before publishing.` : `Details imported. ${source} has no poster for this title; you can add an image URL below.`);
    } catch(e) {if(current())setLookupError(e.message);} finally {
      if(entryRequest.current === operation){entryRequest.current = null;if(alive.current)setPending(value=>value === 'lookup' ? '' : value);}
    }
  }
  async function remove(item) {
    if (busy || deletingId || !window.confirm(`Delete “${item.title}” from your collection? This cannot be undone.`)) return;
    setDeletingId(item.id); setDeleteError(''); setDeleteMessage('');
    try {
      await deleteTitle(item.id);
      setTitles(previous => previous.filter(t => t.id !== item.id));
      setCollectionRevision(x => x + 1);
      if (published?.id === item.id) setPublished(null);
      setDeleteMessage(`Deleted “${item.title}” from your collection.`);
    } catch(e) { setDeleteError(e.message || 'Could not delete this title. Please try again.'); } finally { setDeletingId(null); }
  }
  async function save(e) {
    e.preventDefault();
    // React's disabled render alone cannot stop two submit events in the same
    // frame, or a queued submit racing a selected metadata request.
    if (busy || entryRequest.current) return;
    const operation = {kind:'publish'};
    entryRequest.current = operation;
    setPending('publish');setError('');setMessage('');setPublished(null);
    // Keep the submitted destination, not the reset form's default values.
    const submitted = {...form, title:form.title.trim()};
    try {
      const result = await publishTitle(submitted);
      if (!alive.current || !signedIn.current || entryRequest.current !== operation) return;
      const confirmation = {id:result.id,title:submitted.title,type:submitted.type,group:submitted.group};
      resetEntryDraft();
      setPublished(confirmation);
      setCollectionRevision(x => x + 1);
    } catch(e) {
      if(alive.current && entryRequest.current === operation)setError((e.code === '42501' || e.code === 'PGRST301') ? 'Publishing was denied. Check your admin access and Supabase policies.' : e.message);
    } finally {
      if(entryRequest.current === operation){entryRequest.current = null;if(alive.current)setPending(value=>value === 'publish' ? '' : value);}
    }
  }

  function importFinished(result) {
    if (!alive.current || !signedIn.current) return;
    if (result?.items.length) setTitles(previous => {
      const byId = new Map(previous.map(item=>[item.id,item]));
      for (const item of result.items) byId.set(item.id,item);
      return [...byId.values()];
    });
    // Only the database-only phase locks publishing/deleting/sign-out. AniList
    // enrichment is independent and can run while the admin uses the form.
    setPending(value=>value === 'mal' ? '' : value);
    setCollectionRevision(value=>value+1);
  }
  function mergeEnriched(records) {
    if (!alive.current || !signedIn.current) return;
    const detailsById = new Map(records.map(record=>[record.id,record]));
    setTitles(previous => previous.map(item => {
      const details = detailsById.get(item.id);
      // Never re-add a deleted row or replace personal fields from an older
      // background snapshot. This merge only makes saved metadata visible.
      return details ? {...item,poster:details.poster,description:details.description,genre:details.genre,year:details.year,rating:details.rating,metadataState:details.metadataState} : item;
    }));
  }
  function detailsFinished() {
    if (alive.current && signedIn.current) setCollectionRevision(value=>value+1);
  }

  return <div className="admin-page">
    <header className="admin-header"><a className="admin-brand" href={links.home}><span><Bookmark size={24} strokeWidth={1.5} fill="none"/></span> the watchlist<b>.</b></a><a className="back-link" href={links.home}><ArrowLeft size={15}/> Back to the collection</a></header>
    {!session ? <div className="admin-loading">Loading admin panel…</div> : session.status !== 'signed-in' ? <main className="login-shell"><div className="login-card"><div className="admin-kicker"><LockKeyhole size={15}/> PRIVATE SPACE</div><h1>Welcome back<span>.</span></h1><p>Sign in to curate your collection.</p>
      {session.status === 'setup' || session.status === 'error' ? <div className="admin-alert error" role="alert">{session.message}</div> : session.status === 'unauthorized' ? <><div className="admin-alert error" role="alert">This account is not authorized to publish. Add its Supabase Auth user ID to the watchlist_admins table.</div><button className="admin-primary" onClick={logout}>Sign out</button></> : <form onSubmit={login}><label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error && <div className="admin-alert error" role="alert">{error}</div>}<button className="admin-primary" disabled={busy}>{busy?'Signing in…':'Sign in'} <span>→</span></button></form>}</div></main> : <main className="admin-main">
      <div className="admin-heading"><div><div className="admin-kicker"><span/> THE CURATOR'S DESK</div><h1>Add a story<span>.</span></h1><p>Find a title, make it yours, and add it to the collection.</p></div><button className="signout" onClick={logout} disabled={busy || Boolean(deletingId)}><LogOut size={15}/> Sign out</button></div>
      {published && <div className="admin-alert success publish-confirmation" role="status" aria-live="polite" aria-atomic="true" tabIndex={-1} ref={confirmationRef}>
        <Check size={20} aria-hidden="true"/><div><strong>{publicationMessage(published)}</strong><div className="publish-confirmation-links"><a href={links.collection(published.type, published.group)}>View {published.type} → {published.group} ↗</a><a href={links.detail(published)}>View title ↗</a></div></div>
      </div>}
      <MalImport disabled={busy || Boolean(deletingId)} titlesReady={!titlesLoading && !titlesError} titles={titles} onStart={()=>{setPending('mal');setPublished(null);setMessage('');}} onFinish={importFinished} onEnriched={mergeEnriched} onDetailsFinished={detailsFinished}/>
      <div className="admin-layout"><div className="admin-form-column">
        <section key={`lookup-${draftVersion}`} className="admin-panel lookup-panel"><div className="panel-label"><span>01</span><div><h2>Find your title</h2><p>Search movies, TV shows, K-dramas or anime to fill in the details.</p></div><Sparkles size={18}/></div>
          <div className="lookup-sources" role="group" aria-label="Metadata source"><button type="button" aria-pressed={lookupSource === 'tmdb'} disabled={busy} onClick={()=>{setLookupSource('tmdb');setQuery('');setResults([]);}}>Movies &amp; TV · TMDB</button><button type="button" aria-pressed={lookupSource === 'anilist'} disabled={busy} onClick={()=>{setLookupSource('anilist');setQuery('');setResults([]);}}>Anime · AniList</button></div>
          <label className="field-label search-label">Search by title<div className="admin-search"><Search size={17}/><input type="search" value={query} disabled={busy} onChange={e=>setQuery(e.target.value)} maxLength={200} placeholder={lookupSource === 'anilist' ? 'e.g. Cowboy Bebop (1998)' : 'e.g. Pay it Forward (2000)'} autoComplete="off" aria-describedby="metadata-help"/>{(searchState === 'waiting' || searchState === 'loading') && <LoaderCircle className="spin" size={16} aria-label={`Searching ${sourceName}`}/>}</div></label>
          {pending === 'lookup' && <p className="lookup-status" role="status"><LoaderCircle className="spin" size={14}/> Importing details from {sourceName}…</p>}
          {searchState === 'done' && <div className="search-results">{results.length ? results.map(result => {
            const added=addedTitleGroups(result,addedTitles);
            return <button type="button" key={`${result.kind}-${result.id}`} disabled={busy} onClick={()=>selectResult(result)}><span className="result-poster"><Film size={16}/>{result.poster && <img key={result.poster} src={result.poster} alt="" loading="lazy" decoding="async" onError={e=>{e.currentTarget.style.display='none';}}/>}</span><span className="result-copy"><strong>{result.title}</strong><small>{result.year || 'Year unavailable'} · {result.media}</small>{added.length>0 && <span className="result-added">Already added · {added.join(', ')}</span>}</span><span className="result-arrow">↗</span></button>;
          }) : <p role="status">No matches found. Try a different title or enter the details manually below.</p>}</div>}
          {searchState === 'done' && results.length>0 && (titlesLoading ? <p className="lookup-status" role="status">Checking your collection for existing titles…</p> : titlesError && <div className="admin-alert error" role="status">Could not check which titles are already added. <button type="button" disabled={busy} onClick={()=>setCollectionRevision(x=>x+1)}>Retry collection check</button></div>)}
          {lookupError && <div className="admin-alert error" role="alert">{lookupError} {searchState === 'error' && <button type="button" disabled={busy} onClick={()=>setRevision(x=>x+1)}>Retry</button>}</div>}
          {lookupSource === 'tmdb' && !session.config?.tmdbApiKey && <div className="admin-alert">TMDB isn’t configured yet. Add a browser API key to <code>watchlist-config.json</code>, or enter details manually.</div>}
          <div className="lookup-hint" id="metadata-help">Powered by {sourceName}{lookupSource === 'anilist' && ' · Public anime metadata, no login or API key needed'} <span>·</span> Searches as you type. Select a match to import its details.</div>
        </section>
        <form key={`entry-${draftVersion}`} onSubmit={save} autoComplete="off"><section className="admin-panel details-panel"><div className="panel-label"><span>02</span><div><h2>Make it yours</h2><p>Everything is editable before you publish.</p></div></div>
          <fieldset disabled={busy} className="form-fields">
          <div className="my-take-field"><label htmlFor="my-take" className="my-take-label"><Heart size={19} aria-hidden="true"/> My Take</label><p id="my-take-help">Your personal rating — separate from the {ratingSource(form)} community score. Choose the section this title belongs in.</p>
            <select id="my-take" name="group" className="my-take-select" required value={form.group} onChange={e=>change('group',e.target.value)} aria-describedby="my-take-help my-take-destination">{myTakeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
            <p id="my-take-destination" className="my-take-destination">Will appear in <strong>{form.type} → {form.group}</strong></p>
          </div>
          <label className="field-label">Title <i>*</i><input required maxLength={200} value={form.title} onChange={e=>change('title',e.target.value)} placeholder="Title of the show or film"/></label>
          <div className="field-row"><label className="field-label">Content type <i>*</i><select value={form.type} onChange={e=>changeType(e.target.value)}>{contentTypes.map(type=><option key={type}>{type}</option>)}</select></label><label className="field-label">Release year<input maxLength={20} value={form.year} onChange={e=>change('year',e.target.value)} placeholder="e.g. 2006"/></label></div>
          <label className="field-label">Description<textarea maxLength={5000} value={form.description} onChange={e=>change('description',e.target.value)} placeholder="What is this story about?" rows={4}/></label>
          <div className="field-row"><label className="field-label">Genre<input maxLength={1000} value={form.genre} onChange={e=>change('genre',e.target.value)} placeholder="e.g. Comedy · Drama"/></label><label className="field-label">{ratingSource(form)} community rating <small> / 10</small><input type="number" min="0" max="10" step="any" value={form.rating ?? ''} onChange={e=>change('rating',e.target.value)} placeholder="e.g. 8.2"/></label></div>
          {form.type === 'Anime' && <div className="anime-fields"><div className="field-row"><label className="field-label">MAL anime ID <small>OPTIONAL</small><input type="number" min="1" max="2147483647" step="1" value={form.malId ?? ''} onChange={e=>change('malId',e.target.value)} placeholder="Filled by AniList search when available"/></label><label className="field-label">My MAL score <small> / 10 · OPTIONAL</small><input type="number" min="1" max="10" step="1" value={form.malScore ?? ''} onChange={e=>{const score=e.target.value;setForm(previous=>({...previous,malScore:score,group:groupForMalScore(score) || previous.group}));}} placeholder="Blank means unscored"/></label></div><label className="field-label">My watch status<select value={form.watchStatus || ''} onChange={e=>change('watchStatus',e.target.value)}><option value="">Not specified</option>{watchStatuses.map(status=><option key={status}>{status}</option>)}</select></label><p className="mal-import-help">Entering a personal MAL score sets the matching My Take category. You can still choose My Take yourself before publishing.</p></div>}
          <label className="field-label">Poster image URL<input type="url" maxLength={1000} value={form.poster} onChange={e=>change('poster',e.target.value)} placeholder="https://..."/></label>
          <label className="field-label">Personal note <small>OPTIONAL</small><input maxLength={1000} value={form.note} onChange={e=>change('note',e.target.value)} placeholder="A thought to remember it by"/></label></fieldset>
          {error && <div className="admin-alert error" role="alert">{error}</div>}{message && <div className="admin-alert success" role="status"><Check size={15}/> {message}</div>}
          <div className="save-row"><p><i>*</i> Required fields</p><button className="admin-primary" disabled={busy}>{pending === 'publish' ? 'Publishing…' : busy ? 'Working…' : 'Publish to site'} <span>→</span></button></div>
        </section></form>
      </div><aside className="admin-preview"><div className="preview-title"><span>THE PREVIEW</span><span>✳</span></div><p>A LITTLE SNEAK PEEK</p><div className="preview-poster"><Clapperboard size={28}/><span>Your poster will appear here</span>{form.poster && <img key={form.poster} src={form.poster} alt="Poster preview" onError={e=>{e.currentTarget.style.display='none';}}/>}</div><h3>{form.title || 'Your next story'}</h3><div className="preview-meta">{form.year || 'Year'} <span>·</span> {form.genre || 'Genre'}</div><div className="preview-tag">My Take: {myTakeOptions.find(option => option.value === form.group)?.label}</div><div className="preview-divider"/><p className="preview-note">A good collection is made one story at a time.</p><a href={links.home}>View collection <ExternalLink size={13}/></a></aside></div>
      <PublishedTitles titles={titles} loading={titlesLoading} error={titlesError} onRetry={()=>setCollectionRevision(x=>x+1)} onDelete={remove} deletingId={deletingId} busy={busy} deleteError={deleteError} deleteMessage={deleteMessage}/>
      <footer className="admin-footer">THE WATCHLIST <span>✳</span> CURATED WITH CARE <span>©</span> YOUR PERSONAL COLLECTION</footer>
    </main>}
  </div>
}
