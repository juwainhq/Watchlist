import React, {useEffect, useState} from 'react';
import {ArrowLeft, Bookmark, Check, Clapperboard, ExternalLink, Film, LoaderCircle, LockKeyhole, LogOut, Search, Sparkles} from 'lucide-react';
import {sections} from './data';
import {links} from './links';
import {observeAdmin, login as supabaseLogin, logout as supabaseLogout, publishTitle} from './supabase';
import {searchTitles, titleDetails} from './tmdb';

const empty = {title:'', type:'TV Shows', group:'Favorites', year:'', genre:'', description:'', poster:'', rating:'', note:''};
const kindFor = type => type === 'Movies' ? 'movie' : 'tv';

export default function Admin() {
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(empty);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searchState, setSearchState] = useState('idle');
  const [message, setMessage] = useState('');
  const [publishedId, setPublishedId] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => observeAdmin(setSession), []);
  useEffect(() => {
    if (session?.status !== 'signed-in' || query.trim().length < 2) { setResults([]); setSearchState('idle'); return; }
    const controller = new AbortController();
    setSearchState('waiting'); setLookupError('');
    const timer = setTimeout(async () => {
      setSearchState('loading');
      try {
        const data = await searchTitles(query.trim(),form.type,controller.signal);
        if (!controller.signal.aborted) { setResults(data); setSearchState('done'); }
      } catch (e) { if (!controller.signal.aborted) { setLookupError(e.message); setResults([]); setSearchState('error'); } }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, form.type, session?.status, revision]);
  const change = (key, value) => setForm(previous => ({...previous,[key]:value}));
  async function login(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await supabaseLogin(email.trim(),password); setPassword(''); }
    catch { setError('Sign-in failed. Check your email and password, or try again later.'); } finally { setBusy(false); }
  }
  async function logout() {
    try { await supabaseLogout(); setForm(empty); setQuery(''); setMessage(''); setError(''); }
    catch { setError('Could not sign out. Please try again.'); }
  }
  async function selectResult(result) {
    setQuery(''); setResults([]); setBusy(true); setError(''); setMessage(''); setPublishedId(null);
    try { const details = await titleDetails(result.id,form.type); setForm(previous => ({...previous,...details})); setMessage('Details imported from TMDB. Review and edit anything before publishing.'); }
    catch(e) { setError(e.message); } finally { setBusy(false); }
  }
  async function save(e) {
    e.preventDefault(); setBusy(true); setError(''); setMessage(''); setPublishedId(null);
    try {
      const published = await publishTitle(form);
      setForm(empty); setQuery(''); setPublishedId(published.id); setMessage('Published to the public collection.');
    } catch(e) { setError((e.code === '42501' || e.code === 'PGRST301') ? 'Publishing was denied. Check your admin access and Supabase policies.' : e.message); } finally { setBusy(false); }
  }
  return <div className="admin-page">
    <header className="admin-header"><a className="admin-brand" href={links.home}><span><Bookmark size={17} fill="currentColor"/></span> the watchlist<b>.</b></a><a className="back-link" href={links.home}><ArrowLeft size={15}/> Back to the collection</a></header>
    {!session ? <div className="admin-loading">Loading admin panel…</div> : session.status !== 'signed-in' ? <main className="login-shell"><div className="login-card"><div className="admin-kicker"><LockKeyhole size={15}/> PRIVATE SPACE</div><h1>Welcome back<span>.</span></h1><p>Sign in to curate your collection.</p>
      {session.status === 'setup' || session.status === 'error' ? <div className="admin-alert error" role="alert">{session.message}</div> : session.status === 'unauthorized' ? <><div className="admin-alert error" role="alert">This account is not authorized to publish. Add its Supabase Auth user ID to the watchlist_admins table.</div><button className="admin-primary" onClick={logout}>Sign out</button></> : <form onSubmit={login}><label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error && <div className="admin-alert error" role="alert">{error}</div>}<button className="admin-primary" disabled={busy}>{busy?'Signing in…':'Sign in'} <span>→</span></button></form>}</div></main> : <main className="admin-main">
      <div className="admin-heading"><div><div className="admin-kicker"><span/> THE CURATOR'S DESK</div><h1>Add a story<span>.</span></h1><p>Find a title, make it yours, and add it to the collection.</p></div><button className="signout" onClick={logout}><LogOut size={15}/> Sign out</button></div>
      <div className="admin-layout"><div className="admin-form-column">
        <section className="admin-panel lookup-panel"><div className="panel-label"><span>01</span><div><h2>Find your title</h2><p>Search TMDB to fill in the details automatically.</p></div><Sparkles size={18}/></div>
          <label className="field-label">Content type<select value={form.type} disabled={busy} onChange={e=>{change('type',e.target.value); setQuery(''); setResults([]); setLookupError('');}}><option>TV Shows</option><option>K-Dramas</option><option>Movies</option></select></label>
          <label className="field-label search-label">Search by title<div className="admin-search"><Search size={17}/><input value={query} disabled={busy} onChange={e=>setQuery(e.target.value)} placeholder={form.type === 'Movies' ? 'e.g. The Proposal' : 'e.g. Psych'} autoComplete="off"/>{(searchState === 'waiting' || searchState === 'loading') && <LoaderCircle className="spin" size={16}/>}</div></label>
          {searchState === 'done' && <div className="search-results">{results.length ? results.map(result => <button type="button" key={result.id} onClick={()=>selectResult(result)}><span className="result-poster">{result.poster ? <img src={result.poster} alt=""/> : <Film size={16}/>}</span><span><strong>{result.title}</strong><small>{result.year || 'Year unavailable'} · {kindFor(form.type) === 'tv' ? 'TV series' : 'Movie'}</small></span><span className="result-arrow">↗</span></button>) : <p>No matches found. Try a different title or enter the details manually below.</p>}</div>}
          {lookupError && <div className="admin-alert error" role="status">{lookupError} <button type="button" onClick={()=>setRevision(x=>x+1)}>Retry</button></div>}
          {!session.config?.tmdbApiKey && <div className="admin-alert">TMDB isn’t configured yet. Add a browser API key to <code>watchlist-config.json</code>, or enter details manually.</div>}
          <div className="lookup-hint">Powered by TMDB <span>·</span> Select a match to import its details</div>
        </section>
        <form onSubmit={save}><section className="admin-panel details-panel"><div className="panel-label"><span>02</span><div><h2>Make it yours</h2><p>Everything is editable before you publish.</p></div></div>
          <fieldset disabled={busy} className="form-fields"><label className="field-label">Title <i>*</i><input required maxLength={200} value={form.title} onChange={e=>change('title',e.target.value)} placeholder="Title of the show or film"/></label>
          <div className="field-row"><label className="field-label">Category <i>*</i><select value={form.group} onChange={e=>change('group',e.target.value)}>{sections.map(s=><option key={s}>{s}</option>)}</select></label><label className="field-label">Release year<input maxLength={20} value={form.year} onChange={e=>change('year',e.target.value)} placeholder="e.g. 2006"/></label></div>
          <label className="field-label">Description<textarea maxLength={5000} value={form.description} onChange={e=>change('description',e.target.value)} placeholder="What is this story about?" rows={4}/></label>
          <div className="field-row"><label className="field-label">Genre<input maxLength={1000} value={form.genre} onChange={e=>change('genre',e.target.value)} placeholder="e.g. Comedy · Drama"/></label><label className="field-label">TMDB rating <small> / 10</small><input type="number" min="0" max="10" step="any" value={form.rating ?? ''} onChange={e=>change('rating',e.target.value)} placeholder="e.g. 8.2"/></label></div>
          <label className="field-label">Poster image URL<input type="url" maxLength={1000} value={form.poster} onChange={e=>change('poster',e.target.value)} placeholder="https://..."/></label>
          <label className="field-label">Personal note <small>OPTIONAL</small><input maxLength={1000} value={form.note} onChange={e=>change('note',e.target.value)} placeholder="A thought to remember it by"/></label></fieldset>
          {error && <div className="admin-alert error" role="alert">{error}</div>}{message && <div className="admin-alert success" role="status"><Check size={15}/> {message} {publishedId && <a className="published-link" href={links.detail({id:publishedId})}>View title ↗</a>}</div>}
          <div className="save-row"><p><i>*</i> Required fields</p><button className="admin-primary" disabled={busy}>{busy ? 'Working…' : 'Publish to site'} <span>→</span></button></div>
        </section></form>
      </div><aside className="admin-preview"><div className="preview-title"><span>THE PREVIEW</span><span>✳</span></div><p>A LITTLE SNEAK PEEK</p><div className="preview-poster">{form.poster ? <img key={form.poster} src={form.poster} alt="Poster preview" onError={e=>{e.currentTarget.style.display='none'}}/> : <><Clapperboard size={28}/><span>Your poster will appear here</span></>}</div><h3>{form.title || 'Your next story'}</h3><div className="preview-meta">{form.year || 'Year'} <span>·</span> {form.genre || 'Genre'}</div><div className="preview-tag">♡ {form.group}</div><div className="preview-divider"/><p className="preview-note">A good collection is made one story at a time.</p><a href={links.home}>View collection <ExternalLink size={13}/></a></aside></div>
      <footer className="admin-footer">THE WATCHLIST <span>✳</span> CURATED WITH CARE <span>©</span> YOUR PERSONAL COLLECTION</footer>
    </main>}
  </div>
}
