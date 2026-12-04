import React, {useEffect, useState} from 'react';
import {Clapperboard, Heart} from 'lucide-react';

export default function Poster({item, priority}) {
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

