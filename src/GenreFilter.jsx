import React from 'react';
import './genre-filter.css';

export default function GenreFilter({genres,selected,onChange,count}) {
  return <div className="genre-filter">
    <div className="genre-filter-heading"><div><span>GENRES</span><span id="genre-filter-help">Select one or more · matches any</span></div><p role="status" aria-atomic="true">{count} {count===1?'title':'titles'}{selected.length>0&&` · ${selected.length} selected`}</p></div>
    <div className="genre-tags" role="group" aria-label="Filter by genre" aria-describedby="genre-filter-help">
      <button type="button" aria-pressed={!selected.length} aria-controls="collection-results" onClick={()=>onChange([])}>All</button>
      {genres.map(genre=><button type="button" key={genre.key} title={genre.label} aria-pressed={selected.includes(genre.key)} aria-controls="collection-results" onClick={()=>onChange(selected.includes(genre.key)?selected.filter(key=>key!==genre.key):[...selected,genre.key])}>{genre.label}</button>)}
      {!genres.length&&<span className="genre-filter-empty">No genres available yet</span>}
    </div>
  </div>;
}
