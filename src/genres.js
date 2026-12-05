const alphabetical = new Intl.Collator('en',{sensitivity:'base',numeric:true});
const labelFor = value=>value.normalize('NFKC').trim().replace(/\s+/gu,' ');
export const genreKey = value=>typeof value === 'string' ? labelFor(value).toLocaleLowerCase('en') : '';

// Providers store genres separated by middle dots. Also accept the common
// separators used in manual entries; compound names such as Sci-Fi & Fantasy
// stay intact instead of being split into invented genres.
export function splitGenres(value) {
  if(typeof value !== 'string')return [];
  const labels=new Map();
  for(const part of value.split(/[·,;|\n\r]+/u)){
    const label=labelFor(part),key=genreKey(label);
    if(key&&!labels.has(key))labels.set(key,label);
  }
  return [...labels.values()];
}
export function collectGenres(items) {
  const genres=new Map();
  for(const item of items)for(const label of splitGenres(item?.genre)){
    const key=genreKey(label);
    if(!genres.has(key))genres.set(key,{key,label});
  }
  return [...genres.values()].sort((left,right)=>alphabetical.compare(left.label,right.label)||left.key.localeCompare(right.key,'en'));
}
export function matchesGenres(item,selected=[]) {
  if(!selected.length)return true;
  const genres=new Set(splitGenres(item?.genre).map(genreKey));
  return selected.some(value=>genres.has(genreKey(value)));
}

// Always filter the complete collection, never only mounted Anime batches.
// Genres are ORed together; title search and the caller's category are ANDed.
export function filterGenreGroups(groups,{query='',genres=[]}={}) {
  const term=query.toLowerCase().trim();
  return Object.fromEntries(Object.entries(groups).map(([group,items])=>[group,items.filter(item=>item.title.toLowerCase().includes(term)&&matchesGenres(item,genres))]));
}
