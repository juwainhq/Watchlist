import React, {useMemo, useRef, useState} from 'react';
import {Check, Clock3, Film, LoaderCircle, Search, Trash2, X} from 'lucide-react';
import {contentTypes} from './contentTypes.js';
import {myTakeOptions} from './categories.js';
import {links} from './links';
import {selectPublishedTitles,selectRecentTitles} from './publishedTitles.js';
import {creationTime} from './titleDates.js';
import './published-titles.css';

const addedDate = new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
function PublishedTitleCard({item,onDelete,deletingId,busy,recent=false}) {
  const created=creationTime(item.createdAt);
  return <article className="collection-card">
    <span className="collection-poster"><Film size={16} aria-hidden="true"/>{item.poster && <img key={item.poster} src={item.poster} alt="" width={34} height={48} loading="lazy" decoding="async" onError={event=>{event.currentTarget.style.display='none';}}/>}</span>
    <div className="collection-info"><a href={links.detail(item)}>{item.title}</a><small>{item.year || 'Year unavailable'} · {item.type} → {item.group}</small>{recent&&<small className="recently-added-date">{created!==null?<time dateTime={item.createdAt}>Added {addedDate.format(created)}</time>:'Date added unavailable'}</small>}{item.type === 'Anime' && <small>{item.malScore ? `My MAL score: ${item.malScore}/10` : 'Unscored'}{item.watchStatus && ` · ${item.watchStatus}`}</small>}</div>
    <button type="button" className="collection-delete" onClick={()=>onDelete(item)} disabled={busy || Boolean(deletingId)} aria-label={`Delete ${item.title}`}>{deletingId === item.id ? <LoaderCircle className="spin" size={15}/> : <Trash2 size={15}/>}<span>{deletingId === item.id ? 'Deleting…' : 'Delete'}</span></button>
  </article>;
}

export default function PublishedTitles({titles, loading, error, onRetry, onDelete, deletingId, busy, deleteError, deleteMessage}) {
  const [query,setQuery] = useState('');
  const [type,setType] = useState('All');
  const [category,setCategory] = useState('All');
  const searchRef = useRef(null);
  const visible = useMemo(()=>selectPublishedTitles(titles,{query,type,category}),[titles,query,type,category]);
  const recent = useMemo(()=>selectRecentTitles(titles),[titles]);
  const filtered = Boolean(query || type !== 'All' || category !== 'All');
  const clear = () => {setQuery('');setType('All');setCategory('All');searchRef.current?.focus({preventScroll:true});};
  const cardProps={onDelete,deletingId,busy};

  return <section className="admin-panel collection-panel" aria-labelledby="saved-titles-heading">
    <div className="panel-label"><span>03</span><div><h2 id="saved-titles-heading">Your published titles</h2><p>Manage the titles you’ve saved. Deleting a title removes it from the public collection.</p></div></div>
    {error && <div className="admin-alert error" role="alert">{error} <button type="button" onClick={onRetry}>Retry</button></div>}
    {deleteError && <div className="admin-alert error" role="alert">{deleteError}</div>}
    {deleteMessage && <div className="admin-alert success" role="status"><Check size={15}/>{deleteMessage}</div>}
    <section className="recently-added" aria-labelledby="recent-titles-heading" aria-busy={loading}>
      <div className="recently-added-heading"><div><h3 id="recent-titles-heading"><Clock3 size={16} aria-hidden="true"/> Recently Added</h3><p>Your last 10 additions, across all types. Newest first.</p></div>{loading&&<span role="status">Updating…</span>}</div>
      {recent.length>0?<div className="collection-grid recently-added-grid">{recent.map(item=><PublishedTitleCard key={item.id} item={item} {...cardProps} recent/>)}</div>:<p className="collection-status" role="status">{loading?'Loading recent additions…':error?'Recent additions are unavailable.':'Nothing added yet.'}</p>}
    </section>
    <div className="published-controls" role="search" aria-label="Filter published titles">
      <div className="published-toolbar"><div className="published-query">
        <label htmlFor="published-titles-search">Search published titles</label>
        <div className="admin-search"><Search size={17} aria-hidden="true"/><input id="published-titles-search" type="search" ref={searchRef} value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search by title…" autoComplete="off" aria-controls="published-titles-results"/>{query && <button type="button" className="published-clear-search" aria-label="Clear published title search" onClick={()=>{setQuery('');searchRef.current?.focus({preventScroll:true});}}><X size={16} aria-hidden="true"/></button>}</div>
      </div><button type="button" className="published-reset" onClick={clear} disabled={!filtered}>Reset filters</button></div>
      <fieldset className="published-filter"><legend>Content type</legend><div className="published-filter-buttons">
        <button type="button" aria-pressed={type === 'All'} onClick={()=>setType('All')}>All types</button>
        {contentTypes.map(value=><button type="button" key={value} aria-pressed={type === value} onClick={()=>setType(value)}>{value}</button>)}
      </div></fieldset>
      <fieldset className="published-filter"><legend>Category</legend><div className="published-filter-buttons">
        <button type="button" aria-pressed={category === 'All'} onClick={()=>setCategory('All')}>All categories</button>
        {myTakeOptions.map(({value})=><button type="button" key={value} aria-pressed={category === value} onClick={()=>setCategory(value)}>{value}</button>)}
      </div></fieldset>
    </div>
    <div className="published-summary"><p role="status" aria-atomic="true">{loading ? 'Loading saved titles…' : error && !titles.length ? 'Saved titles unavailable.' : `Showing ${visible.length} of ${titles.length} ${titles.length === 1 ? 'title' : 'titles'}`}</p><span>Sorted A–Z</span></div>
    <div id="published-titles-results" role="region" aria-label="All published titles" aria-busy={loading}>
      {visible.length > 0 ? <div className="collection-grid">{visible.map(item=><PublishedTitleCard key={item.id} item={item} {...cardProps}/>)}</div> : !loading && !error && (titles.length ? <div className="published-empty"><p>No published titles match your filters.</p><button type="button" className="published-reset" onClick={clear}>Clear filters</button></div> : <p className="collection-status">No published titles yet. Find one above to add it.</p>)}
    </div>
  </section>;
}
