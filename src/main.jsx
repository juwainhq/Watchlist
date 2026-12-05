import React, {lazy, Suspense, useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Bookmark, Clapperboard, Tv, Film, Heart, ThumbsUp, Smile, ThumbsDown, Search, ArrowUpRight, Shuffle, X, ChevronDown, Sparkles, CirclePlay, Menu} from 'lucide-react';
import {sections} from './data';
import {sectionAnchor} from './categories.js';
import {contentTypes, ratingSource} from './contentTypes.js';
import './style.css';
import './admin.css';
import Poster from './Poster';
import CollectionGroups from './CollectionGroups.jsx';
import {links, staticPages} from './links';
import {subscribeTitles, subscribeBundledCategories} from './supabase';
import {mergeCollection} from './collection.js';
import {useMobileMenu} from './useMobileMenu.js';
import {useCardReranking} from './useCardReranking.js';
import {CardRankingFeedback} from './CardRanking.jsx';
import GenreFilter from './GenreFilter.jsx';
import {collectGenres,filterGenreGroups} from './genres.js';
import './detail.css';
import './polish.css';
import './anime.css';
import './mobile.css';

const Admin = lazy(()=>import('./Admin.jsx'));
const Detail = lazy(()=>import('./Detail.jsx'));

const icons = {Favorites:Heart, Liked:ThumbsUp, Decent:Smile, Disliked:ThumbsDown};
const tabs = contentTypes;
const typeIcons = {'TV Shows':Tv, 'K-Dramas':Clapperboard, Movies:Film, Anime:Sparkles};


function App(){
 const [tab,setTab]=useState(() => { const requested = new URLSearchParams(location.search).get('tab'); return tabs.includes(requested) ? requested : 'TV Shows'; });
 const [filter,setFilter]=useState('All');
 const [query,setQuery]=useState('');
 const [selectedGenres,setSelectedGenres]=useState([]);
 const [picked,setPicked]=useState(null);
 const [added,setAdded]=useState([]);
 const [categoryOverrides,setCategoryOverrides]=useState([]);
 const [categoryError,setCategoryError]=useState('');
 const [loadError,setLoadError]=useState('');
 const [collectionReady,setCollectionReady]=useState(false);
 const [titlesReady,setTitlesReady]=useState(false),[bundledReady,setBundledReady]=useState(false);
 const [rankedSection,setRankedSection]=useState(null);
 const ranking=useCardReranking({titlesReady,bundledReady});
 const {isMobile,isOpen,buttonRef,sidebarRef,openMenu,closeMenu}=useMobileMenu();
 const tabListRef=useRef(null);
 useEffect(() => subscribeTitles((items,info) => {setAdded(items); setLoadError(''); setCollectionReady(true); if(!info?.cached&&!info?.change)setTitlesReady(true);}, error => {setTitlesReady(false);setLoadError(error.message || 'Unable to load saved titles.'); setCollectionReady(true);}, {pollForMetadata:true}), []);
 useEffect(() => subscribeBundledCategories((items,info)=>{setCategoryOverrides(items);setCategoryError('');if(!info?.cached&&!info?.change)setBundledReady(true);},()=>{setBundledReady(false);setCategoryError('Saved categories are unavailable. Showing original rankings for bundled titles.');}), []);
 // Honor section links after saved titles load, so earlier groups cannot shift
 // the destination below the viewport. Later focus refreshes should not jump.
 useEffect(() => {
   if (!collectionReady) return;
   const target = sections.map(sectionAnchor).find(id => location.hash === `#${id}`);
   if (target) document.getElementById(target)?.scrollIntoView();
 }, [collectionReady]);
 const fullCollection = useMemo(() => mergeCollection(added,categoryOverrides),[added,categoryOverrides]);
 const count = (type) => Object.values(fullCollection[type]).flat().length;
 const genres = useMemo(()=>collectGenres(Object.values(fullCollection[tab]).flat()),[fullCollection,tab]);
 const activeGenres = useMemo(()=>selectedGenres.filter(key=>genres.some(genre=>genre.key===key)),[selectedGenres,genres]);
 // A deleted/updated genre must not leave an invisible active filter behind.
 useEffect(()=>{setSelectedGenres(previous=>previous.length===activeGenres.length?previous:activeGenres);},[activeGenres]);
 const groups = useMemo(()=>filterGenreGroups(fullCollection[tab],{query,genres:activeGenres}),[tab,query,fullCollection,activeGenres]);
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
 useEffect(()=>{
   if(!rankedSection)return;
   const section=document.getElementById(sectionAnchor(rankedSection.group));
   section?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   const heading=section?.querySelector('h3');
   if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
   setRankedSection(null);
 },[rankedSection]);
 const showRankedSection=(item,group)=>{setTab(item.type);setFilter(group);setQuery('');setSelectedGenres([]);closeMenu();setRankedSection({group});};
 const changeTab = (t) => {setTab(t); setFilter('All'); setQuery(''); setSelectedGenres([]); closeMenu(); window.scrollTo({top:0,behavior:'smooth'});};
 const random = () => { const choices=Object.values(fullCollection[tab]).flat().filter(x=>x.group !== 'Disliked'); setPicked(choices[Math.floor(Math.random()*choices.length)]); };
 return <div className="app-shell">
  {isOpen && <div className="mobile-menu-backdrop" style={{display:'block',position:'fixed',inset:0,zIndex:1000}} aria-hidden="true" onClick={closeMenu}/>}
  {/* Never mount a closed mobile sidebar: legacy CSS cannot reveal it or
      reserve any space. Desktop keeps the original persistent sidebar. */}
  {(!isMobile || isOpen) && <aside id="library-navigation" ref={sidebarRef} className={`sidebar${isOpen ? ' is-open' : ''}`} style={isMobile ? {display:'flex',position:'fixed',top:0,left:0,bottom:0,width:'min(300px, calc(100vw - 48px))',height:'100dvh',zIndex:1001} : undefined} role={isOpen ? 'dialog' : undefined} aria-label="Library navigation" aria-modal={isOpen ? true : undefined} tabIndex={isOpen ? -1 : undefined}>
   <button type="button" className="mobile-menu-close" style={isMobile ? {display:'grid'} : undefined} onClick={closeMenu} aria-label="Close navigation menu"><X size={20} aria-hidden="true"/></button>
   <div className="brand"><div className="brand-icon"><Bookmark size={24} strokeWidth={1.5} fill="none"/></div><div><strong>the watchlist<span>.</span></strong><small>A PERSONAL COLLECTION</small></div></div>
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
     {loadError && <div className="collection-warning" role="status">{added.length ? 'Connection unavailable. Showing cached saved titles.' : 'Saved titles are unavailable. Showing the original collection.'} {loadError}</div>}{categoryError && <div className="collection-warning" role="status">{categoryError}</div>}<div className="toolbar"><div className="filter-pills"><button className={filter==='All'?'on':''} onClick={()=>setFilter('All')}>All titles <span>{count(tab)}</span></button>{sections.map(s=><button key={s} className={filter===s?'on':''} onClick={()=>setFilter(s)}>{s}</button>)}</div><label className="search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search titles..." aria-label="Search titles"/>{query && <button onClick={()=>setQuery('')} aria-label="Clear search"><X size={14}/></button>}</label></div>
     <GenreFilter key={tab} genres={genres} selected={activeGenres} onChange={setSelectedGenres} count={visible.reduce((total,section)=>total+groups[section].length,0)}/>
     {visible.length ? <CollectionGroups key={JSON.stringify([tab,filter,query.trim().toLowerCase(),activeGenres])} type={tab} groups={groups} visible={visible} ranking={ranking}/> : <div id="collection-results" className="empty"><Search size={25}/><h3>{tab === 'Anime' && !count(tab) ? 'Your anime collection starts here' : 'No titles found'}</h3>{tab === 'Anime' && !count(tab) ? <><p>Add an anime with Jikan search or import a MAL XML export in Admin.</p><a className="empty-link" href={links.admin}>Add anime in Admin ↗</a></> : <><p>Try another search or explore a different category.</p><button onClick={()=>{setQuery('');setFilter('All');setSelectedGenres([])}}>Clear filters</button></>}</div>}
    </section>
    <footer><div><Bookmark size={15} fill="currentColor"/> the watchlist<span>.</span></div><p>Made with love for the stories that stay with us.</p><span>THE END... FOR NOW ✳</span></footer>
   </div>
  </main>
  {picked && <div className="modal-backdrop" onClick={()=>setPicked(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="pick-title" onClick={e=>e.stopPropagation()}><button className="close" onClick={()=>setPicked(null)} aria-label="Close"><X size={18}/></button><div className="modal-poster"><Poster item={picked} priority/></div><div className="modal-content"><div className="eyebrow"><Sparkles size={14}/> A LITTLE SOMETHING FOR YOU</div><h2 id="pick-title">{picked.description ? 'The story' : "Tonight's pick"}<span>.</span></h2><h3>{picked.title}</h3><p>{picked.year} · {picked.genre}</p>{picked.rating != null && picked.rating !== '' && <p className="modal-rating">★ {Number(picked.rating).toFixed(1)} / 10 <span>{ratingSource(picked)}</span></p>}{picked.type === 'Anime' && <div className="anime-meta">{picked.malScore && <span>My MAL score: <strong>{picked.malScore}/10</strong></span>}{picked.watchStatus && <span className="watch-status">{picked.watchStatus}</span>}</div>}{picked.description && <p className="modal-description">{picked.description}</p>}<div className="pick-tag"><Heart size={14}/> {picked.group}</div>{picked.note && <p className="pick-note">{picked.note}</p>}<a className="pick-details" href={links.detail(picked)}>View title details ↗</a><button className="again" onClick={random}><Shuffle size={15}/> Pick another</button></div></div></div>}
  <CardRankingFeedback ranking={ranking} onView={showRankedSection} hidden={isOpen || Boolean(picked)}/>
 </div>
}

const route = staticPages ? new URLSearchParams(location.search).get('page') : location.pathname.replace(/\/$/, '');
createRoot(document.getElementById('root')).render(route === 'admin' || route === '/admin' ? <Suspense fallback={<div className="admin-loading" role="status">Loading page…</div>}><Admin/></Suspense> : route === 'title' || route === '/title' ? <Suspense fallback={<div className="admin-loading" role="status">Loading page…</div>}><Detail/></Suspense> : <App/>);
