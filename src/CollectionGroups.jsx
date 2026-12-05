import React, {memo, useEffect, useRef, useState} from 'react';
import {Heart, ThumbsUp, Smile, ThumbsDown} from 'lucide-react';
import Poster from './Poster';
import {links} from './links.js';
import {sections} from './data.js';
import {sectionAnchor} from './categories.js';
import {ratingSource} from './contentTypes.js';
import {initialAnimeBatches, growAnimeBatch, ANIME_BATCH_SIZE} from './animeBatches.js';
import './progressive.css';

const icons = {Favorites:Heart,Liked:ThumbsUp,Decent:Smile,Disliked:ThumbsDown};
const descriptions = {Favorites:'The ones that have my heart.',Liked:'Really enjoyed these.',Decent:'Worth a watch, with a few maybes.',Disliked:'Not quite for me.'};
const TitleCard = memo(function TitleCard({item,priority}) {
  return <article className="card"><a className="poster-link" href={links.detail(item)} aria-label={`View details for ${item.title}`}><Poster item={item} priority={priority}/></a><a className="card-title card-title-link" href={links.detail(item)}>{item.title}</a><div className="card-meta">{item.year} <span>·</span> {item.genre}</div>{item.rating != null && item.rating !== '' && <div className="card-rating">★ {Number(item.rating).toFixed(1)} <span>{ratingSource(item)}</span></div>}{item.type === 'Anime' && (item.malScore || item.watchStatus) && <div className="anime-meta">{item.malScore && <span>My MAL score: <strong>{item.malScore}/10</strong></span>}{item.watchStatus && <span className="watch-status">{item.watchStatus}</span>}</div>}{item.note && !item.note.startsWith('#') && <div className="card-note">{item.note}</div>}</article>;
});

export default function CollectionGroups({type,groups,visible}) {
  const limited = type === 'Anime';
  const preferred = sections.find(section=>location.hash === `#${sectionAnchor(section)}`);
  const [counts,setCounts] = useState(()=>initialAnimeBatches(groups,preferred));
  const container = useRef(null);
  const focusNext = useRef(null);
  function more(section,manual = false) {
    if (manual) focusNext.current = {section,index:counts[section] || 0};
    setCounts(previous=>growAnimeBatch(previous,section,groups[section].length));
  }
  useEffect(()=>{
    if (!limited || !globalThis.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries=>{
      // One batch per observation, even if several empty categories enter the
      // viewport together. Earlier sentinels move down as their cards appear.
      const buttons = [...container.current.querySelectorAll('.anime-load-more')];
      const next = buttons.find(button=>entries.some(entry=>entry.target===button && entry.isIntersecting));
      if (next) more(next.dataset.section);
    },{rootMargin:'-80px 0px 120px',threshold:0});
    container.current.querySelectorAll('.anime-load-more').forEach(button=>observer.observe(button));
    return ()=>observer.disconnect();
  },[limited,counts,groups]);
  useEffect(()=>{
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    container.current.querySelector(`#${sectionAnchor(target.section)}`)?.querySelectorAll('.card-title-link')[target.index]?.focus({preventScroll:true});
  },[counts]);
  return <div ref={container} className="collection-groups">{visible.map((section,si)=>{
    const Icon = icons[section],items = limited ? groups[section].slice(0,counts[section] || 0) : groups[section];
    return <section className="group" key={section} id={sectionAnchor(section)} aria-labelledby={`${sectionAnchor(section)}-heading`}>
      <div className="group-heading"><div className={'section-icon '+section.toLowerCase()}><Icon size={17} fill={section==='Favorites'?'currentColor':'none'} aria-hidden="true"/></div><div><div className="group-context">{type} <span> / MY TAKE</span></div><h3 id={`${sectionAnchor(section)}-heading`}>{section} <span aria-hidden="true">{groups[section].length.toString().padStart(2,'0')}</span></h3><p>{descriptions[section]}</p></div><div className="heading-rule"/><span className="section-num">{String(sections.indexOf(section)+1).padStart(2,'0')} / 04</span></div>
      <div className="poster-grid">{items.map((item,i)=><TitleCard key={item.id ? `saved-${item.id}` : item.title} item={item} priority={si===0 && i<6}/>)}</div>
      {limited && items.length < groups[section].length && <button type="button" className="anime-load-more" data-section={section} onClick={()=>more(section,true)} aria-label={`Load more ${section} anime`}>Load {Math.min(ANIME_BATCH_SIZE,groups[section].length-items.length)} more <span aria-hidden="true">↓</span></button>}
    </section>;
  })}</div>;
}
