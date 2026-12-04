import React, {useEffect, useMemo, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Bookmark, Clapperboard, Tv, Film, Heart, ThumbsUp, Smile, ThumbsDown, Search, ArrowUpRight, Shuffle, X, ChevronDown, Sparkles, CirclePlay} from 'lucide-react';
import {collection, sections} from './data';
import './style.css';

const icons = {Favorites:Heart, Liked:ThumbsUp, Decent:Smile, Disliked:ThumbsDown};
const descriptions = {Favorites:'The ones that have my heart.', Liked:'Really enjoyed these.', Decent:'Worth a watch, with a few maybes.', Disliked:'Not quite for me.'};
const tabs = ['TV Shows','K-Dramas','Movies'];
const all = Object.values(collection).flatMap(groups => Object.values(groups).flat());
const count = (type) => Object.values(collection[type]).flat().length;

function Poster({item, priority}) {
  const [poster, setPoster] = useState(item.poster);
  useEffect(() => {
    let cancelled = false;
    setPoster(item.poster);
    if (!item.poster && item.type !== 'Movies') {
      const title = item.title === 'The Office (US)' ? 'The Office' : item.title;
      fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`)
        .then(r => r.ok ? r.json() : []).then(results => {
          const match = results.find(result => result.show.name.toLowerCase() === title.toLowerCase()) || results[0];
          if (!cancelled && match?.show?.image?.original) setPoster(match.show.image.original);
        }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [item]);
  return <div className="poster-wrap">
    <div className="poster-fallback"><Clapperboard size={28}/><span>{item.title}</span></div>
    {poster && <img src={poster} alt={`${item.title} poster`} loading={priority ? 'eager' : 'lazy'} onError={() => setPoster(null)}/>}
    {item.group === 'Favorites' && <span className="poster-heart"><Heart size={13} fill="currentColor"/></span>}
    {item.note?.startsWith('#') && <span className="rank">{item.note.split(' ')[0]}</span>}
  </div>
}

function App(){
 const [tab,setTab]=useState('TV Shows');
 const [filter,setFilter]=useState('All');
 const [query,setQuery]=useState('');
 const [picked,setPicked]=useState(null);
 const groups = useMemo(() => Object.fromEntries(sections.map(section => [section,collection[tab][section].filter(item => item.title.toLowerCase().includes(query.toLowerCase().trim()))])),[tab,query]);
 const visible = sections.filter(s => (filter === 'All' || filter === s) && groups[s].length);
 const changeTab = (t) => {setTab(t); setFilter('All'); setQuery(''); window.scrollTo({top:0,behavior:'smooth'});};
 const random = () => { const choices=Object.values(collection[tab]).flat().filter(x=>x.group !== 'Disliked'); setPicked(choices[Math.floor(Math.random()*choices.length)]); };
 return <div className="app-shell">
  <aside className="sidebar">
   <div className="brand"><div className="brand-icon"><Bookmark size={18} fill="currentColor"/></div><div><strong>the watchlist<span>.</span></strong><small>A PERSONAL COLLECTION</small></div></div>
   <div className="side-label">YOUR LIBRARY</div>
   <nav className="side-nav" aria-label="Your library">
    {tabs.map((t,i) => {const Icon=[Tv,Clapperboard,Film][i]; return <button key={t} className={tab===t?'active':''} onClick={()=>changeTab(t)}><Icon size={17}/><span>{t}</span><span className="side-count">{count(t)}</span></button>})}
   </nav>
   <div className="side-divider"/>
   <div className="side-label">THE COLLECTION</div>
   <div className="side-sections">{sections.map(s=>{const Icon=icons[s];return <button key={s} onClick={()=>{setFilter(s); document.getElementById('collection')?.scrollIntoView({behavior:'smooth'});}}><Icon size={16}/>{s}<span>{collection[tab][s].length}</span></button>})}</div>
   <div className="side-bottom"><div className="little-star">✳</div><div><strong>Made for the stories</strong><span>worth remembering.</span></div></div>
  </aside>
  <main>
   <header className="topbar"><div><span className="status-dot"/> A LITTLE CORNER OF THE INTERNET</div><div className="top-right"><span>CURATED WITH CARE</span><span className="top-sparkle">✳</span></div></header>
   <div className="main-inner">
    <section className="intro"><div className="intro-copy"><div className="eyebrow"><span className="eyebrow-line"/> THE PERSONAL EDIT <span> / </span> EST. FOR THE LOVE OF STORIES</div><h1>For the love of<br/><em>good stories.</em></h1><p>A little collection of shows and films that stayed with me.<br className="desktop-break"/> The favorites, the fun, and everything in between.</p><div className="intro-foot"><span className="mini-avatars"><i>✦</i><i>♥</i><i>✳</i></span><span>ONE WATCHLIST, MANY FEELINGS</span></div></div>
     <div className="intro-aside"><div className="quote-mark">“</div><p>Some stories just<br/><em>feel like home.</em></p><div className="quote-bottom"><span>THE COLLECTION</span><span>✳</span></div></div>
    </section>
    <section className="library" id="collection"><div className="library-heading"><div><div className="eyebrow small"><span className="eyebrow-line"/> THE LIBRARY</div><h2>The collection<span>.</span></h2><p>All the stories, sorted by how they made me feel.</p></div><button className="surprise" onClick={random}><Shuffle size={15}/> Surprise me <ArrowUpRight size={14}/></button></div>
     <div className="tabs-row"><div className="tabs" role="tablist" aria-label="Collection category">{tabs.map(t=><button role="tab" aria-selected={tab===t} className={tab===t?'selected':''} onClick={()=>changeTab(t)} key={t}>{t}<span>{count(t)}</span></button>)}</div><div className="collection-total"><span className="status-dot"/> {count(tab)} TITLES IN THIS COLLECTION</div></div>
     <div className="toolbar"><div className="filter-pills"><button className={filter==='All'?'on':''} onClick={()=>setFilter('All')}>All titles <span>{count(tab)}</span></button>{sections.map(s=><button key={s} className={filter===s?'on':''} onClick={()=>setFilter(s)}>{s}</button>)}</div><label className="search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search titles..." aria-label="Search titles"/>{query && <button onClick={()=>setQuery('')} aria-label="Clear search"><X size={14}/></button>}</label></div>
     {visible.length ? visible.map((section,si)=>{const Icon=icons[section];return <section className="group" key={section}><div className="group-heading"><div className={'section-icon '+section.toLowerCase()}><Icon size={17} fill={section==='Favorites'?'currentColor':'none'}/></div><div><h3>{section} <span>{groups[section].length.toString().padStart(2,'0')}</span></h3><p>{descriptions[section]}</p></div><div className="heading-rule"/><span className="section-num">{String(sections.indexOf(section)+1).padStart(2,'0')} / 04</span></div><div className="poster-grid">{groups[section].map((item,i)=><article className="card" key={item.title}><Poster item={item} priority={si===0 && i<6}/><div className="card-title">{item.title}</div><div className="card-meta">{item.year} <span>·</span> {item.genre}</div>{item.note && !item.note.startsWith('#') && <div className="card-note">{item.note}</div>}</article>)}</div></section>}) : <div className="empty"><Search size={25}/><h3>No titles found</h3><p>Try another search or explore a different category.</p><button onClick={()=>{setQuery('');setFilter('All')}}>Clear filters</button></div>}
    </section>
    <footer><div><Bookmark size={15} fill="currentColor"/> the watchlist<span>.</span></div><p>Made with love for the stories that stay with us.</p><span>THE END... FOR NOW ✳</span></footer>
   </div>
  </main>
  {picked && <div className="modal-backdrop" onClick={()=>setPicked(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="pick-title" onClick={e=>e.stopPropagation()}><button className="close" onClick={()=>setPicked(null)} aria-label="Close"><X size={18}/></button><div className="modal-poster"><Poster item={picked} priority/></div><div className="modal-content"><div className="eyebrow"><Sparkles size={14}/> A LITTLE SOMETHING FOR YOU</div><h2 id="pick-title">Tonight's pick<span>.</span></h2><h3>{picked.title}</h3><p>{picked.year} · {picked.genre}</p><div className="pick-tag"><Heart size={14}/> {picked.group}</div>{picked.note && <p className="pick-note">{picked.note}</p>}<button className="again" onClick={random}><Shuffle size={15}/> Pick another</button></div></div></div>}
 </div>
}

createRoot(document.getElementById('root')).render(<App/>);
