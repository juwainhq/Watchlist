import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, ArrowUpRight, Bookmark, Heart, Star, Sparkles} from 'lucide-react';
import {findBundledTitle} from './collection.js';
import {myTakeOptions} from './categories.js';
import Poster from './Poster';
import {links} from './links';
import {subscribeTitle, observeAdmin, saveTitleCategory} from './supabase';
import {loadTitleMetadata} from './titleMetadata.js';
import {ratingSource} from './contentTypes.js';
import {validMalId} from './anime.js';
import './reranking.css';

const labels = {Favorites:'Favorite', Liked:'Liked', Decent:'Decent', Disliked:'Disliked'};
const categoryCopy = {Favorites:'A story that has my heart.', Liked:'One I really enjoyed.', Decent:'A mixed but memorable watch.', Disliked:'Not quite for me.'};
const categoryIcon = {Favorites:'♥', Liked:'✦', Decent:'◒', Disliked:'−'};

export default function Detail() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const id = params.get('id');
  const type = params.get('type');
  const title = params.get('title');
  const initial = id === null ? findBundledTitle(type,title) : null;
  const [item,setItem] = useState(initial);
  const [entryState,setEntryState] = useState(id === null ? (initial ? 'ready' : 'missing') : 'loading');
  const [metadata,setMetadata] = useState(null);
  const [metadataState,setMetadataState] = useState(initial ? 'loading' : 'idle');
  const [retry,setRetry] = useState(0);
  const [admin,setAdmin] = useState(null);
  const [categoryReady,setCategoryReady] = useState(false);
  const [categoryError,setCategoryError] = useState('');
  const [optimisticGroup,setOptimisticGroup] = useState(null);
  const [savedMessage,setSavedMessage] = useState('');
  const [saveError,setSaveError] = useState('');
  const [failedGroup,setFailedGroup] = useState(null);
  const saving = useRef(false);
  const alive = useRef(true);
  useEffect(() => {alive.current = true; return () => {alive.current = false;};},[]);
  useEffect(() => observeAdmin(setAdmin,{onChecking:()=>setAdmin(null)}),[]);
  useEffect(() => {
    if (id === null && !initial) return;
    if (id !== null) setEntryState('loading');
    setCategoryReady(false); setCategoryError('');
    return subscribeTitle(id !== null ? {id} : {type,title},(entry,info) => {
      setItem(entry); setEntryState(entry ? 'ready' : 'missing');
      setCategoryReady(!info?.cached); setCategoryError('');
    },() => {
      setCategoryReady(false);
      setEntryState(previous=>previous === 'ready' ? previous : 'error');
      setCategoryError('Couldn’t load the saved category. The last known category is shown.');
    });
  },[id,type,title,initial,retry]);
  async function rerank(group,force = false) {
    if (admin?.status !== 'signed-in' || !categoryReady || saving.current || (!force && group === item?.group)) return;
    saving.current = true;
    setOptimisticGroup(group); setSavedMessage(''); setSaveError(''); setFailedGroup(null);
    try {
      const saved = await saveTitleCategory(item,group);
      if (alive.current) {
        setItem(previous=>previous ? {...previous,group:saved.group} : previous);
        setSavedMessage(`${labels[saved.group]} saved.`);
      }
    } catch (error) {
      if (alive.current) {
        setSaveError(error.code === '42501' || error.code === 'PGRST301' ? 'Category not saved. Check your admin session and try again.' : `Couldn’t confirm the category save. ${error.message || 'Please try again.'}`);
        setFailedGroup(group);
      }
    } finally {
      saving.current = false;
      if (alive.current) setOptimisticGroup(null);
    }
  }
  // A category-only update must not restart or refresh metadata lookups.
  const metadataItem = useMemo(()=>initial || (item?.type === 'Anime' && (!item.metadataState || retry > 0) ? {title:item.title,type:item.type,year:item.year,malId:item.malId} : null),[initial,item?.title,item?.type,item?.year,item?.malId,item?.metadataState,retry]);
  useEffect(() => {
    if (!metadataItem) { setMetadata(null); setMetadataState(item?.metadataState === 'pending' ? 'pending' : item?.metadataState === 'failed' ? 'error' : 'idle'); return; }
    setMetadata(null);
    const controller = new AbortController();
    setMetadataState('loading');
    loadTitleMetadata(metadataItem, controller.signal, {refresh:retry > 0}).then(result => {
      if (!controller.signal.aborted) {setMetadata(result); setMetadataState('ready');}
    }).catch(error => {if (error.name !== 'AbortError' && !controller.signal.aborted) setMetadataState('error');});
    return () => controller.abort();
  }, [metadataItem,item?.metadataState,retry]);
  const detail = useMemo(() => item && ({...item, ...(metadata ? {description:metadata.description || item.description, genre:metadata.genre || item.genre, poster:metadata.poster || item.poster, rating:metadata.type === 'Anime' ? item.rating : metadata.rating, year:item.year || metadata.year, ...(metadata.type === 'Anime' ? {malId:metadata.malId} : {})} : {}), ...(optimisticGroup && admin?.status === 'signed-in' ? {group:optimisticGroup} : {})}), [item,metadata,optimisticGroup,admin?.status]);
  const canEditCategory = admin?.status === 'signed-in' && categoryReady;
  const personalRating = detail?.malScore ?? detail?.note?.match(/\b(10(?:\.0+)?|[0-9](?:\.\d+)?)\s*\/\s*10\b/)?.[1];
  const back = links.collection(detail?.type);
  const sourceName = detail?.type === 'Anime' ? 'AniList' : 'TMDB';
  const hasRating = detail?.rating != null && detail.rating !== '';
  const ratingLoading = ['loading','pending'].includes(metadataState) && !hasRating;
  const descriptionLoading = metadataState === 'loading' && !detail?.description;
  return <div className="detail-page">
    <header className="detail-header"><a className="detail-brand" href={links.home}><span><Bookmark size={17} strokeWidth={1.5} fill="none"/></span><div>the watchlist<b>.</b><small>A PERSONAL COLLECTION</small></div></a><div className="detail-header-right"><span>CURATED WITH CARE</span><i>✳</i></div></header>
    <main className="detail-main">
      <a className="detail-back" href={back}><ArrowLeft size={15}/> Back to the collection</a>
      {entryState === 'loading' ? <div className="detail-message" role="status">Finding your story…</div> : entryState !== 'ready' ? <div className="detail-message"><h1>{entryState === 'missing' ? 'Story not found.' : 'Couldn’t load this story.'}</h1><p>{entryState === 'missing' ? 'This title may not be part of the collection.' : 'Please check your connection and try again.'}</p>{entryState === 'error' && <button onClick={()=>setRetry(x=>x+1)}>Try again</button>}</div> : <>
        <div className="detail-breadcrumb"><a href={back}>{detail.type}</a><span>/</span><span>{detail.group}</span><span>/</span><strong>{detail.title}</strong></div>
        <div className="detail-layout"><div className="detail-art"><div className="detail-art-top"><span>THE COLLECTION</span><span>✳</span></div><Poster item={detail} priority/><div className="detail-art-bottom"><span>AN ENTRY IN THE WATCHLIST</span><span>✳</span></div></div>
          <div className="detail-content"><div className="detail-eyebrow"><span/> THE STORY <i>/</i> {detail.type.toUpperCase()}</div><h1>{detail.title}<span>.</span></h1><div className="detail-subline">{detail.year && <span>{detail.year}</span>}{detail.year && detail.genre && <i/>}<span>{detail.genre || 'Genre unavailable'}</span></div>
            <div className="detail-divider"/><div className="detail-ratings"><div className="rating-block"><div className="rating-label"><Star size={13}/> {ratingSource(detail)} RATING</div><div className="rating-value">{hasRating ? Number(detail.rating).toFixed(1) : '—'} <small>/ 10</small></div><p>{ratingLoading ? 'Finding the rating…' : hasRating ? `${ratingSource(detail)} community score` : 'Rating unavailable'}</p></div><div className="rating-block personal-block"><div className="rating-label"><Heart size={13}/> MY TAKE</div><div className={`personal-category${canEditCategory ? ' is-editable' : ''}`}><span>{categoryIcon[detail.group]}</span>{labels[detail.group] || detail.group}{canEditCategory && <select className="detail-rerank" aria-label={`Change category for ${detail.title}`} value={detail.group} disabled={Boolean(optimisticGroup)} onChange={event=>rerank(event.target.value)}>{myTakeOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select>}</div><p>{personalRating ? `Personal ${detail.type === 'Anime' ? 'MAL score' : 'rating'}: ${personalRating}/10` : categoryCopy[detail.group]}</p>
              {canEditCategory && <p className="rerank-status" role="status" aria-atomic="true">{optimisticGroup ? 'Saving category…' : savedMessage}</p>}
              {saveError && admin?.status === 'signed-in' && <div className="rerank-error" role="alert">{saveError} {failedGroup && <button type="button" disabled={Boolean(optimisticGroup)} onClick={()=>rerank(failedGroup,true)}>Retry save</button>}</div>}
              {categoryError && <div className="rerank-error" role="status">{categoryError} <button type="button" onClick={()=>setRetry(x=>x+1)}>Retry category</button></div>}</div></div>
            {detail.type === 'Anime' && <div className="detail-anime-status">{detail.watchStatus && <span className="watch-status">My watch status: {detail.watchStatus}</span>}{validMalId(detail.malId) && <a href={`https://myanimelist.net/anime/${detail.malId}`} target="_blank" rel="noreferrer">View on MyAnimeList ↗</a>}<small>Anime artwork & details via AniList</small></div>}
            <div className="detail-divider"/><section className="detail-about"><div className="detail-section-label"><span/> THE SYNOPSIS</div><h2>A little about the story<span>.</span></h2><p>{metadataState === 'pending' && !detail.description ? 'Details are loading in the background. Your watchlist entry is already saved.' : descriptionLoading ? 'Finding the details…' : detail.description || 'A description isn’t available for this title yet.'}</p>{metadataState === 'error' && <div className="metadata-unavailable" role="status">{sourceName} details are temporarily unavailable. Saved details are shown where available. <button onClick={()=>setRetry(x=>x+1)}>Try again</button></div>}</section>
            {detail.note && <section className="personal-note"><span className="note-star">✳</span><div><div>MY PERSONAL NOTE</div><p>{detail.note}</p></div></section>}
            <a className="explore-link" href={back}>Explore the collection <ArrowUpRight size={15}/></a>
          </div></div>
        <div className="detail-bottom"><Sparkles size={15}/><span>FOR THE STORIES THAT STAY WITH US</span><span>THE WATCHLIST ©</span></div>
      </>}
    </main>
  </div>
}
