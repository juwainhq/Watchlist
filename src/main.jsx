import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Bookmark, Clapperboard, Tv, Film, Heart, ThumbsUp, Smile, ThumbsDown, Search, ArrowUpRight, Shuffle, X, ChevronDown, Sparkles, CirclePlay, Menu} from 'lucide-react';
import {collection, sections} from './data';
import {sectionAnchor} from './categories.js';
import {contentTypes, ratingSource} from './contentTypes.js';
import './style.css';
import './admin.css';
import Admin from './Admin';
import Poster from './Poster';
import Detail from './Detail';
import {links, staticPages} from './links';
import {subscribeTitles} from './supabase';
import {useMobileMenu} from './useMobileMenu.js';
import './detail.css';
import './polish.css';
import './anime.css';
import './mobile.css';

const icons = {Favorites:Heart, Liked:ThumbsUp, Decent:Smile, Disliked:ThumbsDown};
const descriptions = {Favorites:'The ones that have my heart.', Liked:'Really enjoyed these.', Decent:'Worth a watch, with a few maybes.', Disliked:'Not quite for me.'};
const tabs = contentTypes;
const typeIcons = {'TV Shows':Tv, 'K-Dramas':Clapperboard, Movies:Film, Anime:Sparkles};


function App(){
 const [tab,setTab]=useState(() => { const requested = new URLSearchParams(location.search).get('tab'); return tabs.includes(requested) ? requested : 'TV Shows'; });
 const [filter,setFilter]=useState('All');
 const [query,setQuery]=useState('');
 const [picked,setPicked]=useState(null);
 const [added,setAdded]=useState([]);
 const [loadError,setLoadError]=useState('');
 const [collectionReady,setCollectionReady]=useState(false);
 const {isMobile,isOpen,buttonRef,sidebarRef,openMenu,closeMenu}=useMobileMenu();
 const tabListRef=useRef(null);
 useEffect(() => subscribeTitles(items => {setAdded(items); setLoadError(''); setCollectionReady(true);}, error => {setLoadError(error.message || 'Unable to load saved titles.'); setCollectionReady(true);}, {pollForMetadata:true}), []);
 // Honor section links after saved titles load, so earlier groups cannot shift
 // the destination below the viewport. Later focus refreshes should not jump.
 useEffect(() => {
   if (!collectionReady) return;
   const target = sections.map(sectionAnchor).find(id => location.hash === `#${id}`);
   if (target) document.getElementById(target)?.scrollIntoView();
 }, [collectionReady]);
 const fullCollection = useMemo(() => Object.fromEntries(tabs.map(type => [type,Object.fromEntries(sections.map(section => [section,[...collection[type][section], ...added.filter(item => item.type === type && item.group === section)]]))])),[added]);
 const count = (type) => Object.values(fullCollection[type]).flat().length;
 const groups = useMemo(() => Object.fromEntries(sections.map(section => [section,fullCollection[tab][section].filter(item => item.title.toLowerCase().includes(query.toLowerCase().trim()))])),[tab,query,fullCollection]);
 const visible = sections.filter(s => (filter === 'All' || filter === s) && groups[s].length);
 const tabCounts = tabs.map(t=>count(t)).join(',');
 // Reveal only the horizontal portion of the selected mobile tab. Using
 // scrollIntoView here would also scroll past the hero on initial page load.
 useEffect(()=>{
   if (!isMobile) return;
   const list=tabListRef.current;
   const reveal=()=>{
     const selected=list?.querySelector('[aria-selected="true"]');
     if (!selected) return;
     const frame=list.getBoundingClientRect(),button=selected.getBoundingClientRect();
     if (button.left < frame.left + 5) list.scrollLeft += button.left - frame.left - 5;
     else if (button.right > frame.right - 5) list.scrollLeft += button.right - frame.right + 5;
   };
   reveal();window.addEventListener('resize',reveal);
   return ()=>window.removeEventListener('resize',reveal);
 },[isMobile,tab,tabCounts]);
 const changeTab = (t) => {setTab(t); setFilter('All'); setQuery(''); closeMenu(); window.scrollTo({top:0,behavior:'smooth'});};
 const random = () => { const choices=Object.values(fullCollection[tab]).flat().filter(x=>x.group !== 'Disliked'); setPicked(choices[Math.floor(Math.random()*choices.length)]); };
 return <div className="app-shell">
  {isOpen && <div className="mobile-menu-backdrop" style={{display:'block',position:'fixed',inset:0,zIndex:1000}} aria-hidden="true" onClick={closeMenu}/>}
  {/* Never mount a closed mobile sidebar: legacy CSS cannot reveal it or
      reserve any space. Desktop keeps the original persistent sidebar. */}
  {(!isMobile || isOpen) && <aside id="library-navigation" ref={sidebarRef} className={`sidebar${isOpen ? ' is-open' : ''}`} style={isMobile ? {display:'flex',position:'fixed',top:0,left:0,bottom:0,width:'min(300px, calc(100vw - 48px))',height:'100dvh',zIndex:1001} : undefined} role={isOpen ? 'dialog' : undefined} aria-label="Library navigation" aria-modal={isOpen ? true : undefined} tabIndex={isOpen ? -1 : undefined}>
   <button type="button" className="mobile-menu-close" style={isMobile ? {display:'grid'} : undefined} onClick={closeMenu} aria-label="Close navigation menu"><X size={20} aria-hidden="true"/></button>
   <div className="brand"><div className="brand-icon"><Bookmark size={18} fill="currentColor"/></div><div><strong>the watchlist<span>.</span></strong><small>A PERSONAL COLLECTION</small></div></div>
   <div className="side-label">YOUR LIBRARY</div>
   <nav className="side-nav" aria-label="Your library">
    {tabs.map((t,i) => {const Icon=typeIcons[t]; return <button key={t} className={tab===t?'active':''} aria-label={`${t} (${count(t)} titles)`} title={t} aria-pressed={tab===t} onClick={()=>changeTab(t)}><Icon size={17}/><span>{t}</span><span className="side-count">{count(t)}</span></button>})}
   </nav>
   <div className="side-divider"/>
   <div className="side-label">THE COLLECTION</div>
   <div className="side-sections">{sections.map(s=>{const Icon=icons[s];return <button key={s} onClick={()=>{setFilter(s); closeMenu(); document.getElementById('collection')?.scrollIntoView({behavior:'smooth'});}}><Icon size={16}/>{s}<span>{fullCollection[tab][s].length}</span></button>})}</div>
   <div className="side-bottom"><div className="little-star">✳</div><div><strong>Made for the stories</strong><span>worth remembering.</span></div></div>
  </aside>}
  <main id="library-content" style={isMobile ? {marginLeft:0,width:'100%',minWidth:0} : undefined} inert={isOpen}>
   <header className="topbar"><button type="button" className="mobile-menu-toggle" style={isMobile ? {display:'grid',width:44,height:44,flexShrink:0} : undefined} ref={buttonRef} aria-label="Open navigation menu" aria-expanded={isOpen} aria-controls={isOpen ? 'library-navigation' : undefined} aria-haspopup="dialog" onClick={openMenu}><Menu size={20} aria-hidden="true"/></button><div className="topbar-caption"><span className="status-dot"/> A LITTLE CORNER OF THE INTERNET</div><div className="top-right"><a className="admin-link" href={links.admin}>ADMIN ↗</a><span>CURATED WITH CARE</span><span className="top-sparkle">✳</span></div></header>
   <div className="main-inner">
    <section className="intro"><div className="intro-copy"><div className="eyebrow"><span className="eyebrow-line"/> THE PERSONAL EDIT <span> / </span> EST. FOR THE LOVE OF STORIES</div><h1>For the love of<br/><em>good stories.</em></h1><p>A little collection of shows and films that stayed with me.<br className="desktop-break"/> The favorites, the fun, and everything in between.</p><div className="intro-foot"><span className="mini-avatars"><i>✦</i><i>♥</i><i>✳</i></span><span>ONE WATCHLIST, MANY FEELINGS</span></div></div>
     <div className="intro-aside"><div className="quote-mark">“</div><p>Some stories just<br/><em>feel like home.</em></p><div className="quote-bottom"><span>THE COLLECTION</span><span>✳</span></div></div>
    </section>
    <section className="library" id="collection"><div className="library-heading"><div><div className="eyebrow small"><span className="eyebrow-line"/> THE LIBRARY</div><h2>The collection<span>.</span></h2><p>All the stories, sorted by how they made me feel.</p></div><button className="surprise" onClick={random} disabled={!Object.values(fullCollection[tab]).flat().some(item=>item.group !== 'Disliked')}><Shuffle size={15}/> Surprise me <ArrowUpRight size={14}/></button></div>
     <div className="tabs-row"><div className="tabs" ref={tabListRef} role="tablist" aria-label="Collection category">{tabs.map(t=><button role="tab" aria-selected={tab===t} className={tab===t?'selected':''} onClick={()=>changeTab(t)} key={t}>{t}<span>{count(t)}</span></button>)}</div><div className="collection-total"><span className="status-dot"/> {count(tab)} TITLES IN THIS COLLECTION</div></div>
     {loadError && <div className="collection-warning" role="status">Saved titles are unavailable. Showing the original collection. {loadError}</div>}<div className="toolbar"><div className="filter-pills"><button className={filter==='All'?'on':''} onClick={()=>setFilter('All')}>All titles <span>{count(tab)}</span></button>{sections.map(s=><button key={s} className={filter===s?'on':''} onClick={()=>setFilter(s)}>{s}</button>)}</div><label className="search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search titles..." aria-label="Search titles"/>{query && <button onClick={()=>setQuery('')} aria-label="Clear search"><X size={14}/></button>}</label></div>
     {visible.length ? visible.map((section,si)=>{const Icon=icons[section];return <section className="group" key={section} id={sectionAnchor(section)} aria-labelledby={`${sectionAnchor(section)}-heading`}><div className="group-heading"><div className={'section-icon '+section.toLowerCase()}><Icon size={17} fill={section==='Favorites'?'currentColor':'none'} aria-hidden="true"/></div><div><div className="group-context">{tab} <span> / MY TAKE</span></div><h3 id={`${sectionAnchor(section)}-heading`}>{section} <span aria-hidden="true">{groups[section].length.toString().padStart(2,'0')}</span></h3><p>{descriptions[section]}</p></div><div className="heading-rule"/><span className="section-num">{String(sections.indexOf(section)+1).padStart(2,'0')} / 04</span></div><div className="poster-grid">{groups[section].map((item,i)=><article className="card" key={item.id ? `saved-${item.id}` : item.title}><a className="poster-link" href={links.detail(item)} aria-label={`View details for ${item.title}`}><Poster item={item} priority={si===0 && i<6}/></a><a className="card-title card-title-link" href={links.detail(item)}>{item.title}</a><div className="card-meta">{item.year} <span>·</span> {item.genre}</div>{item.rating != null && item.rating !== '' && <div className="card-rating">★ {Number(item.rating).toFixed(1)} <span>{ratingSource(item)}</span></div>}{item.type === 'Anime' && (item.malScore || item.watchStatus) && <div className="anime-meta">{item.malScore && <span>My MAL score: <strong>{item.malScore}/10</strong></span>}{item.watchStatus && <span className="watch-status">{item.watchStatus}</span>}</div>}{item.note && !item.note.startsWith('#') && <div className="card-note">{item.note}</div>}</article>)}</div></section>}) : <div className="empty"><Search size={25}/><h3>{tab === 'Anime' && !count(tab) ? 'Your anime collection starts here' : 'No titles found'}</h3>{tab === 'Anime' && !count(tab) ? <><p>Add an anime with Jikan search or import a MAL XML export in Admin.</p><a className="empty-link" href={links.admin}>Add anime in Admin ↗</a></> : <><p>Try another search or explore a different category.</p><button onClick={()=>{setQuery('');setFilter('All')}}>Clear filters</button></>}</div>}
    </section>
    <footer><div><Bookmark size={15} fill="currentColor"/> the watchlist<span>.</span></div><p>Made with love for the stories that stay with us.</p><span>THE END... FOR NOW ✳</span></footer>
   </div>
  </main>
  {picked && <div className="modal-backdrop" onClick={()=>setPicked(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="pick-title" onClick={e=>e.stopPropagation()}><button className="close" onClick={()=>setPicked(null)} aria-label="Close"><X size={18}/></button><div className="modal-poster"><Poster item={picked} priority/></div><div className="modal-content"><div className="eyebrow"><Sparkles size={14}/> A LITTLE SOMETHING FOR YOU</div><h2 id="pick-title">{picked.description ? 'The story' : "Tonight's pick"}<span>.</span></h2><h3>{picked.title}</h3><p>{picked.year} · {picked.genre}</p>{picked.rating != null && picked.rating !== '' && <p className="modal-rating">★ {Number(picked.rating).toFixed(1)} / 10 <span>{ratingSource(picked)}</span></p>}{picked.type === 'Anime' && <div className="anime-meta">{picked.malScore && <span>My MAL score: <strong>{picked.malScore}/10</strong></span>}{picked.watchStatus && <span className="watch-status">{picked.watchStatus}</span>}</div>}{picked.description && <p className="modal-description">{picked.description}</p>}<div className="pick-tag"><Heart size={14}/> {picked.group}</div>{picked.note && <p className="pick-note">{picked.note}</p>}<a className="pick-details" href={links.detail(picked)}>View title details ↗</a><button className="again" onClick={random}><Shuffle size={15}/> Pick another</button></div></div></div>}
 </div>
}

const route = staticPages ? new URLSearchParams(location.search).get('page') : location.pathname.replace(/\/$/, '');
createRoot(document.getElementById('root')).render(route === 'admin' || route === '/admin' ? <Admin/> : route === 'title' || route === '/title' ? <Detail/> : <App/>);
