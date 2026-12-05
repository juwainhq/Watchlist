import React, {useEffect, useRef, useState} from 'react';
import {Clapperboard, Heart} from 'lucide-react';
import {normalizePosterUrl} from './posterUrl.js';
import {loadTitleMetadata} from './titleMetadata.js';
import './poster.css';
import {observeVisible} from './visibility.js';

function PosterArtwork({title, type, year, malId, metadataState, poster, group, note, priority}) {
  const frame = useRef(null);
  const [visible,setVisible] = useState(false);
  useEffect(()=>observeVisible(frame.current,()=>setVisible(true)),[]);
  const [src, setSrc] = useState(poster);
  const [state, setState] = useState(poster || !metadataState ? 'loading' : metadataState === 'pending' ? 'queued' : 'missing');
  const [lookup, setLookup] = useState(!poster && !metadataState);
  useEffect(() => {
    if (!lookup || !visible) return;
    const controller = new AbortController();
    // Also recover an existing but broken image. Refresh bypasses stale cached
    // artwork; a failed replacement goes to the placeholder, never a retry loop.
    loadTitleMetadata({title,type,year,malId}, controller.signal, {refresh:Boolean(poster)}).then(details => {
      if (controller.signal.aborted) return;
      const url = normalizePosterUrl(details.poster);
      setSrc(url);
      setState(url ? 'loading' : 'missing');
    }).catch(() => { if (!controller.signal.aborted) setState('missing'); });
    return () => controller.abort();
  }, [lookup, visible, title, type, year, malId, poster]);
  function imageFailed() {
    setSrc('');
    if (lookup) setState('missing');
    else { setState('loading'); setLookup(true); }
  }
  return <div ref={frame} className="poster-wrap" data-poster-state={state} aria-busy={state === 'loading' || state === 'queued'}>
    <div className="poster-fallback" role="img" aria-label={`${title}: ${state === 'queued' ? 'Poster pending' : state === 'loading' ? 'Loading poster' : 'Poster unavailable'}`} aria-hidden={state === 'ready'}>
      <span className="poster-placeholder-kicker">THE WATCHLIST</span>
      <Clapperboard size={30} aria-hidden="true"/>
      <span className="poster-placeholder-title">{title}</span>
      <small>{state === 'queued' ? 'Poster pending · retry in Admin' : state === 'loading' ? 'Loading artwork…' : 'Poster unavailable'}</small>
    </div>
    {(state === 'loading' || state === 'queued') && <div className="poster-skeleton" aria-hidden="true"/>}
    {visible && src && <img key={src} className="poster-image" src={src} alt={`${title} poster`} width="500" height="750" loading="lazy" decoding="async" fetchPriority={priority ? 'high' : 'auto'} referrerPolicy="no-referrer" aria-hidden={state !== 'ready'} data-loaded={state === 'ready'} onLoad={()=>setState('ready')} onError={imageFailed}/>}
    {group === 'Favorites' && <span className="poster-heart"><Heart size={13} fill="currentColor"/></span>}
    {note?.startsWith('#') && <span className="rank">{note.split(' ')[0]}</span>}
  </div>;
}

export default function Poster({item, priority = false}) {
  const poster = normalizePosterUrl(item.poster);
  // A new record/URL resets image state immediately. A new object from a public
  // collection refresh does not restart the same lookup or flash old artwork.
  const key = JSON.stringify([item.title, item.type, String(item.year || ''), item.malId, item.metadataState, poster]);
  return <PosterArtwork key={key} title={item.title} type={item.type} year={item.year} malId={item.malId} metadataState={item.metadataState} poster={poster} group={item.group} note={item.note} priority={priority}/>;
}
