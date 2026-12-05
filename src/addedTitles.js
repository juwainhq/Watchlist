import {myTakeOptions} from './categories.js';
import {isTitleId} from './categoryChanges.js';
import {validMalId} from './anime.js';

const mediaKinds = {'TV Shows':'tv','K-Dramas':'tv',Movies:'movie',Anime:'anime'};
const groups = myTakeOptions.map(option=>option.value);
const normalized = value => typeof value === 'string' ? value.normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu,' ').trim() : '';
const releaseYear = value => String(value ?? '').trim().match(/^(?:18|19|20|21)\d{2}(?=$|\D)/)?.[0] || '';
const titleKey = (kind,title) => `${kind}:${normalized(title)}`;
const append = (map,key,item) => {if(!map.has(key))map.set(key,[]);map.get(key).push(item);};

// Use the admin's complete, live Supabase read, never the filtered management
// list, bundled originals or a stale public cache. No per-result DB requests.
export function indexAddedTitles(titles) {
  const byTitle=new Map(),byMalId=new Map();
  for(const item of titles){
    const kind=mediaKinds[item?.type];
    if(!isTitleId(item?.id)||!kind||!groups.includes(item.group))continue;
    if(normalized(item.title))append(byTitle,titleKey(kind,item.title),item);
    if(kind==='anime'&&validMalId(item.malId))append(byMalId,Number(item.malId),item);
  }
  return {byTitle,byMalId};
}

export function addedTitleGroups(result,index) {
  if(!index||!['movie','tv','anime'].includes(result?.kind))return [];
  const hasMalId=result.kind==='anime'&&validMalId(result.malId);
  // AniList native IDs are NOT MAL IDs. A stable MAL ID also recognizes
  // renamed/translated XML imports whose display title/year may differ.
  let matches=hasMalId?index.byMalId.get(Number(result.malId)):null;
  if(!matches?.length){
    const candidates=new Set(),year=releaseYear(result.year);
    const names=[result.title,...(Array.isArray(result.titles)?result.titles:[])];
    for(const name of names)if(normalized(name))for(const item of index.byTitle.get(titleKey(result.kind,name))||[])candidates.add(item);
    matches=[...candidates].filter(item=>{
      if(hasMalId&&validMalId(item.malId)&&Number(item.malId)!==Number(result.malId))return false;
      const savedYear=releaseYear(item.year);
      return !year||!savedYear||year===savedYear;
    });
  }
  const present=new Set(matches.map(item=>item.group));
  // If duplicates already exist, report every current category rather than
  // silently picking an arbitrary row. Keep labels in public section order.
  return groups.filter(group=>present.has(group));
}
