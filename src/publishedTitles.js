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
