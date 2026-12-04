import React, {useEffect, useRef, useState} from 'react';
import {ArrowLeft, Bookmark, Check, Clapperboard, ExternalLink, Film, Heart, LoaderCircle, LockKeyhole, LogOut, Search, Sparkles, Trash2} from 'lucide-react';
import {myTakeOptions, publicationMessage} from './categories.js';
import {links} from './links';
import {observeAdmin, login as supabaseLogin, logout as supabaseLogout, publishTitle, subscribeTitles, deleteTitle} from './supabase';
import {searchTitles, titleDetails} from './tmdb';

const empty = {title:'', type:'TV Shows', group:'Favorites', year:'', genre:'', description:'', poster:'', rating:'', note:''};

export default function Admin() {
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const busy = Boolean(pending);
  const [form, setForm] = useState(empty);
  const [query, setQuery] = useState('');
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
  const [collectionRevision, setCollectionRevision] = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleteMessage, setDeleteMessage] = useState('');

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
    });
  }, [session?.status, collectionRevision]);
  useEffect(() => {
    setLookupError('');
    setResults([]);
    if (session?.status !== 'signed-in' || query.trim().length < 2) { setSearchState('idle'); return; }
    const controller = new AbortController();
    setSearchState('waiting');
    const timer = setTimeout(async () => {
      setSearchState('loading');
      try {
        const data = await searchTitles(query.trim(), controller.signal);
        if (!controller.signal.aborted) { setResults(data); setSearchState('done'); }
      } catch (e) {
        if (!controller.signal.aborted) { setLookupError(e.message); setSearchState('error'); }
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, session?.status, revision]);

  const change = (key, value) => setForm(previous => ({...previous,[key]:value}));
  async function login(e) {
    e.preventDefault(); setPending('login'); setError('');
    try { await supabaseLogin(email.trim(),password); setPassword(''); }
    catch { setError('Sign-in failed. Check your email and password, or try again later.'); } finally { setPending(''); }
  }
  async function logout() {
    try {
      await supabaseLogout(); setForm(empty); setQuery(''); setMessage(''); setError('');
      setPublished(null); setDeleteMessage(''); setDeleteError('');
    } catch { setError('Could not sign out. Please try again.'); }
  }
  async function selectResult(result) {
    if (busy) return;
    setPending('tmdb'); setLookupError(''); setError(''); setMessage(''); setPublished(null);
    try {
      const details = await titleDetails(result.id, result.kind);
      setForm(previous => ({...previous,...details}));
      setQuery(''); setResults([]);
      setMessage(details.poster ? 'Details imported from TMDB. Review and edit anything before publishing.' : 'Details imported. TMDB has no poster for this title; you can add an image URL below.');
    } catch(e) { setLookupError(e.message); } finally { setPending(''); }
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
    e.preventDefault(); setPending('publish'); setError(''); setMessage(''); setPublished(null);
    // Keep the submitted destination, not the reset form's default values.
    const submitted = {...form, title:form.title.trim()};
    try {
      const result = await publishTitle(submitted);
      setForm(empty); setQuery('');
      setPublished({id:result.id, title:submitted.title, type:submitted.type, group:submitted.group});
      setCollectionRevision(x => x + 1);
    } catch(e) { setError((e.code === '42501' || e.code === 'PGRST301') ? 'Publishing was denied. Check your admin access and Supabase policies.' : e.message); } finally { setPending(''); }
  }

  return <div className="admin-page">
    <header className="admin-header"><a className="admin-brand" href={links.home}><span><Bookmark size={17} fill="currentColor"/></span> the watchlist<b>.</b></a><a className="back-link" href={links.home}><ArrowLeft size={15}/> Back to the collection</a></header>
    {!session ? <div className="admin-loading">Loading admin panel…</div> : session.status !== 'signed-in' ? <main className="login-shell"><div className="login-card"><div className="admin-kicker"><LockKeyhole size={15}/> PRIVATE SPACE</div><h1>Welcome back<span>.</span></h1><p>Sign in to curate your collection.</p>
      {session.status === 'setup' || session.status === 'error' ? <div className="admin-alert error" role="alert">{session.message}</div> : session.status === 'unauthorized' ? <><div className="admin-alert error" role="alert">This account is not authorized to publish. Add its Supabase Auth user ID to the watchlist_admins table.</div><button className="admin-primary" onClick={logout}>Sign out</button></> : <form onSubmit={login}><label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error && <div className="admin-alert error" role="alert">{error}</div>}<button className="admin-primary" disabled={busy}>{busy?'Signing in…':'Sign in'} <span>→</span></button></form>}</div></main> : <main className="admin-main">
      <div className="admin-heading"><div><div className="admin-kicker"><span/> THE CURATOR'S DESK</div><h1>Add a story<span>.</span></h1><p>Find a title, make it yours, and add it to the collection.</p></div><button className="signout" onClick={logout} disabled={busy || Boolean(deletingId)}><LogOut size={15}/> Sign out</button></div>
      {published && <div className="admin-alert success publish-confirmation" role="status" aria-live="polite" aria-atomic="true" tabIndex={-1} ref={confirmationRef}>
        <Check size={20} aria-hidden="true"/><div><strong>{publicationMessage(published)}</strong><div className="publish-confirmation-links"><a href={links.collection(published.type, published.group)}>View {published.type} → {published.group} ↗</a><a href={links.detail(published)}>View title ↗</a></div></div>
      </div>}
      <div className="admin-layout"><div className="admin-form-column">
        <section className="admin-panel lookup-panel"><div className="panel-label"><span>01</span><div><h2>Find your title</h2><p>Search movies, TV shows and K-dramas to fill in the details.</p></div><Sparkles size={18}/></div>
          <label className="field-label search-label">Search by title<div className="admin-search"><Search size={17}/><input type="search" value={query} disabled={busy} onChange={e=>setQuery(e.target.value)} placeholder="e.g. Pay it Forward (2000)" autoComplete="off" aria-describedby="tmdb-help"/>{(searchState === 'waiting' || searchState === 'loading') && <LoaderCircle className="spin" size={16} aria-label="Searching TMDB"/>}</div></label>
          {pending === 'tmdb' && <p className="lookup-status" role="status"><LoaderCircle className="spin" size={14}/> Importing details from TMDB…</p>}
          {searchState === 'done' && <div className="search-results">{results.length ? results.map(result => <button type="button" key={`${result.kind}-${result.id}`} disabled={busy} onClick={()=>selectResult(result)}><span className="result-poster"><Film size={16}/>{result.poster && <img key={result.poster} src={result.poster} alt="" onError={e=>{e.currentTarget.style.display='none';}}/>}</span><span><strong>{result.title}</strong><small>{result.year || 'Year unavailable'} · {result.media}</small></span><span className="result-arrow">↗</span></button>) : <p role="status">No matches found. Try a different title or enter the details manually below.</p>}</div>}
          {lookupError && <div className="admin-alert error" role="alert">{lookupError} {searchState === 'error' && <button type="button" disabled={busy} onClick={()=>setRevision(x=>x+1)}>Retry</button>}</div>}
          {!session.config?.tmdbApiKey && <div className="admin-alert">TMDB isn’t configured yet. Add a browser API key to <code>watchlist-config.json</code>, or enter details manually.</div>}
          <div className="lookup-hint" id="tmdb-help">Powered by TMDB <span>·</span> Searches as you type. Select a match to import its details.</div>
        </section>
        <form onSubmit={save}><section className="admin-panel details-panel"><div className="panel-label"><span>02</span><div><h2>Make it yours</h2><p>Everything is editable before you publish.</p></div></div>
          <fieldset disabled={busy} className="form-fields">
          <div className="my-take-field"><label htmlFor="my-take" className="my-take-label"><Heart size={19} aria-hidden="true"/> My Take</label><p id="my-take-help">Your personal rating — separate from the TMDB score. Choose the section this title belongs in.</p>
            <select id="my-take" name="group" className="my-take-select" required value={form.group} onChange={e=>change('group',e.target.value)} aria-describedby="my-take-help my-take-destination">{myTakeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
            <p id="my-take-destination" className="my-take-destination">Will appear in <strong>{form.type} → {form.group}</strong></p>
          </div>
          <label className="field-label">Title <i>*</i><input required maxLength={200} value={form.title} onChange={e=>change('title',e.target.value)} placeholder="Title of the show or film"/></label>
          <div className="field-row"><label className="field-label">Content type <i>*</i><select value={form.type} onChange={e=>change('type',e.target.value)}><option>TV Shows</option><option>K-Dramas</option><option>Movies</option></select></label><label className="field-label">Release year<input maxLength={20} value={form.year} onChange={e=>change('year',e.target.value)} placeholder="e.g. 2006"/></label></div>
          <label className="field-label">Description<textarea maxLength={5000} value={form.description} onChange={e=>change('description',e.target.value)} placeholder="What is this story about?" rows={4}/></label>
          <div className="field-row"><label className="field-label">Genre<input maxLength={1000} value={form.genre} onChange={e=>change('genre',e.target.value)} placeholder="e.g. Comedy · Drama"/></label><label className="field-label">TMDB rating <small> / 10</small><input type="number" min="0" max="10" step="any" value={form.rating ?? ''} onChange={e=>change('rating',e.target.value)} placeholder="e.g. 8.2"/></label></div>
          <label className="field-label">Poster image URL<input type="url" maxLength={1000} value={form.poster} onChange={e=>change('poster',e.target.value)} placeholder="https://..."/></label>
          <label className="field-label">Personal note <small>OPTIONAL</small><input maxLength={1000} value={form.note} onChange={e=>change('note',e.target.value)} placeholder="A thought to remember it by"/></label></fieldset>
          {error && <div className="admin-alert error" role="alert">{error}</div>}{message && <div className="admin-alert success" role="status"><Check size={15}/> {message}</div>}
          <div className="save-row"><p><i>*</i> Required fields</p><button className="admin-primary" disabled={busy}>{pending === 'publish' ? 'Publishing…' : busy ? 'Working…' : 'Publish to site'} <span>→</span></button></div>
        </section></form>
      </div><aside className="admin-preview"><div className="preview-title"><span>THE PREVIEW</span><span>✳</span></div><p>A LITTLE SNEAK PEEK</p><div className="preview-poster"><Clapperboard size={28}/><span>Your poster will appear here</span>{form.poster && <img key={form.poster} src={form.poster} alt="Poster preview" onError={e=>{e.currentTarget.style.display='none';}}/>}</div><h3>{form.title || 'Your next story'}</h3><div className="preview-meta">{form.year || 'Year'} <span>·</span> {form.genre || 'Genre'}</div><div className="preview-tag">My Take: {myTakeOptions.find(option => option.value === form.group)?.label}</div><div className="preview-divider"/><p className="preview-note">A good collection is made one story at a time.</p><a href={links.home}>View collection <ExternalLink size={13}/></a></aside></div>
      <section className="admin-panel collection-panel" aria-labelledby="saved-titles-heading">
        <div className="panel-label"><span>03</span><div><h2 id="saved-titles-heading">Your published titles</h2><p>Manage the titles you’ve saved. Deleting a title removes it from the public collection.</p></div></div>
        {titlesLoading && <p className="collection-status" role="status">Loading saved titles…</p>}
        {titlesError && <div className="admin-alert error" role="alert">{titlesError} <button type="button" onClick={()=>setCollectionRevision(x=>x+1)}>Retry</button></div>}
        {deleteError && <div className="admin-alert error" role="alert">{deleteError}</div>}
        {deleteMessage && <div className="admin-alert success" role="status"><Check size={15}/>{deleteMessage}</div>}
        {titles.length > 0 ? <div className="collection-grid">{titles.map(item => <article className="collection-card" key={item.id}>
          <span className="collection-poster"><Film size={16}/>{item.poster && <img key={item.poster} src={item.poster} alt="" loading="lazy" onError={e=>{e.currentTarget.style.display='none';}}/>}</span>
          <div className="collection-info"><a href={links.detail(item)}>{item.title}</a><small>{item.year || 'Year unavailable'} · {item.type} → {item.group}</small></div>
          <button type="button" className="collection-delete" onClick={()=>remove(item)} disabled={busy || Boolean(deletingId)} aria-label={`Delete ${item.title}`}>{deletingId === item.id ? <LoaderCircle className="spin" size={15}/> : <Trash2 size={15}/>}<span>{deletingId === item.id ? 'Deleting…' : 'Delete'}</span></button>
        </article>)}</div> : !titlesLoading && !titlesError && <p className="collection-status">No published titles yet. Find one above to add it.</p>}
      </section>
      <footer className="admin-footer">THE WATCHLIST <span>✳</span> CURATED WITH CARE <span>©</span> YOUR PERSONAL COLLECTION</footer>
    </main>}
  </div>
}
