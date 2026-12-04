import React, {useEffect, useMemo, useState} from 'react';
import {ArrowLeft, ArrowUpRight, Bookmark, Heart, Star, Sparkles} from 'lucide-react';
import {collection} from './data';
import Poster from './Poster';

export function detailUrl(item) {
  const params = new URLSearchParams(item.id != null ? {id:String(item.id)} : {type:item.type, title:item.title});
  return `/title?${params}`;
}
const labels = {Favorites:'Favorite', Liked:'Liked', Decent:'Decent', Disliked:'Disliked'};
const categoryCopy = {Favorites:'A story that has my heart.', Liked:'One I really enjoyed.', Decent:'A mixed but memorable watch.', Disliked:'Not quite for me.'};
const categoryIcon = {Favorites:'♥', Liked:'✦', Decent:'◒', Disliked:'−'};
function seedItem(type,title) {
  if (!Object.hasOwn(collection, type)) return null;
  return Object.values(collection[type]).flat().find(item => item.title === title) || null;
}

export default function Detail() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const id = params.get('id');
  const type = params.get('type');
  const title = params.get('title');
  const initial = id === null ? seedItem(type,title) : null;
  const [item,setItem] = useState(initial);
  const [entryState,setEntryState] = useState(id === null ? (initial ? 'ready' : 'missing') : 'loading');
  const [metadata,setMetadata] = useState(null);
  const [metadataState,setMetadataState] = useState(initial ? 'loading' : 'idle');
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    if (id === null) return;
    const controller = new AbortController();
    setEntryState('loading');
    fetch(`/api/entry?${new URLSearchParams({id})}`, {signal:controller.signal}).then(async response => {
      if (response.status === 404 || response.status === 400) {setEntryState('missing'); return;}
      if (!response.ok) throw new Error();
      const entry = await response.json(); setItem(entry); setEntryState('ready');
    }).catch(error => {if (error.name !== 'AbortError') setEntryState('error');});
    return () => controller.abort();
  }, [id,retry]);
  useEffect(() => {
    if (!initial) return;
    const controller = new AbortController();
    setMetadataState('loading');
    fetch(`/api/bundled-metadata?${new URLSearchParams({type,title})}`, {signal:controller.signal}).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json(); setMetadata(result); setMetadataState('ready');
    }).catch(error => {if (error.name !== 'AbortError') setMetadataState('error');});
    return () => controller.abort();
  }, [initial,type,title,retry]);
  const detail = useMemo(() => item && ({...item, ...(initial && metadata ? {description:metadata.description, genre:metadata.genre || item.genre, poster:metadata.poster || item.poster, rating:metadata.rating} : {})}), [item,initial,metadata]);
  const personalRating = detail?.note?.match(/\b(10(?:\.0+)?|[0-9](?:\.\d+)?)\s*\/\s*10\b/)?.[1];
  const back = detail ? `/?${new URLSearchParams({tab:detail.type})}#collection` : '/#collection';
  return <div className="detail-page">
    <header className="detail-header"><a className="detail-brand" href="/"><span><Bookmark size={17} fill="currentColor"/></span><div>the watchlist<b>.</b><small>A PERSONAL COLLECTION</small></div></a><div className="detail-header-right"><span>CURATED WITH CARE</span><i>✳</i></div></header>
    <main className="detail-main">
      <a className="detail-back" href={back}><ArrowLeft size={15}/> Back to the collection</a>
      {entryState === 'loading' ? <div className="detail-message" role="status">Finding your story…</div> : entryState !== 'ready' ? <div className="detail-message"><h1>{entryState === 'missing' ? 'Story not found.' : 'Couldn’t load this story.'}</h1><p>{entryState === 'missing' ? 'This title may not be part of the collection.' : 'Please check your connection and try again.'}</p>{entryState === 'error' && <button onClick={()=>setRetry(x=>x+1)}>Try again</button>}</div> : <>
        <div className="detail-breadcrumb"><a href={back}>{detail.type}</a><span>/</span><span>{detail.group}</span><span>/</span><strong>{detail.title}</strong></div>
        <div className="detail-layout"><div className="detail-art"><div className="detail-art-top"><span>THE COLLECTION</span><span>✳</span></div><Poster item={detail} priority/><div className="detail-art-bottom"><span>AN ENTRY IN THE WATCHLIST</span><span>✳</span></div></div>
          <div className="detail-content"><div className="detail-eyebrow"><span/> THE STORY <i>/</i> {detail.type.toUpperCase()}</div><h1>{detail.title}<span>.</span></h1><div className="detail-subline">{detail.year && <span>{detail.year}</span>}{detail.year && detail.genre && <i/>}<span>{detail.genre || 'Genre unavailable'}</span></div>
            <div className="detail-divider"/><div className="detail-ratings"><div className="rating-block"><div className="rating-label"><Star size={13}/> TMDB RATING</div><div className="rating-value">{metadataState === 'loading' ? '—' : detail.rating != null && detail.rating !== '' ? Number(detail.rating).toFixed(1) : '—'} <small>/ 10</small></div><p>{metadataState === 'loading' ? 'Finding the rating…' : detail.rating != null && detail.rating !== '' ? 'The audience score' : 'Rating unavailable'}</p></div><div className="rating-block personal-block"><div className="rating-label"><Heart size={13}/> MY TAKE</div><div className="personal-category"><span>{categoryIcon[detail.group]}</span>{labels[detail.group] || detail.group}</div><p>{personalRating ? `Personal rating: ${personalRating}/10` : categoryCopy[detail.group]}</p></div></div>
            <div className="detail-divider"/><section className="detail-about"><div className="detail-section-label"><span/> THE SYNOPSIS</div><h2>A little about the story<span>.</span></h2><p>{metadataState === 'loading' ? 'Finding the details…' : detail.description || 'A description isn’t available for this title yet.'}</p>{metadataState === 'error' && <div className="metadata-unavailable" role="status">TMDB details are temporarily unavailable. <button onClick={()=>setRetry(x=>x+1)}>Try again</button></div>}</section>
            {detail.note && <section className="personal-note"><span className="note-star">✳</span><div><div>MY PERSONAL NOTE</div><p>{detail.note}</p></div></section>}
            <a className="explore-link" href={back}>Explore the collection <ArrowUpRight size={15}/></a>
          </div></div>
        <div className="detail-bottom"><Sparkles size={15}/><span>FOR THE STORIES THAT STAY WITH US</span><span>THE WATCHLIST ©</span></div>
      </>}
    </main>
  </div>
}
