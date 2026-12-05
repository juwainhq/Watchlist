import {creationTime} from './titleDates.js';

const alphabetical = new Intl.Collator('en', {sensitivity:'base', numeric:true});
const searchable = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en').trim().replace(/\s+/g,' ');

// Work on a copy and retain the original record/UUID: filtering and A–Z sorting
// must never change the collection used by publishing, imports or deletion.
export function selectPublishedTitles(titles, {query = '', type = 'All', category = 'All'} = {}) {
  const term = searchable(query);
  return titles.filter(item =>
    (type === 'All' || item.type === type) &&
    (category === 'All' || item.group === category) &&
    (!term || searchable(item.title).includes(term))
  ).sort((left,right) => alphabetical.compare(left.title,right.title) || String(left.id).localeCompare(String(right.id),'en'));
}

export const RECENT_TITLES_LIMIT = 10;
export function selectRecentTitles(titles) {
  return [...titles].sort((left,right)=>{
    const a=creationTime(left.createdAt),b=creationTime(right.createdAt);
    if(a!==b){if(a===null)return 1;if(b===null)return -1;return b-a;}
    return String(right.id).localeCompare(String(left.id),'en');
  }).slice(0,RECENT_TITLES_LIMIT);
}
