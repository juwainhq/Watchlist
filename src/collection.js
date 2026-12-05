import {collection, sections} from './data.js';

export function findBundledTitle(type, title) {
  if (!Object.hasOwn(collection, type)) return null;
  return Object.values(collection[type]).flat().find(item => item.title === title) || null;
}

export function matchesCategoryChange(item, change) {
  return change?.kind === 'saved' ? item.id === change.id : change?.kind === 'bundled' && !item.id && item.type === change.type && item.title === change.title;
}

// Only merge the category, never a stale copy of artwork, notes or MAL scores.
export function applyCategoryChange(items, change, {appendBundled = false} = {}) {
  if (!change) return items;
  let found = false, changed = false;
  const next = items.map(item => {
    if (!matchesCategoryChange(item, change)) return item;
    found = true;
    if (item.group === change.group) return item;
    changed = true;
    return {...item, group:change.group};
  });
  if (!found && appendBundled && change.kind === 'bundled') return [...items, {type:change.type, title:change.title, group:change.group}];
  return changed ? next : items;
}

// Bundled titles remain one entry each, even after being re-ranked. Saved UUID
// records are separate: a matching name must never redirect a category write.
export function mergeCollection(titles, overrides) {
  const key = item => JSON.stringify([item.type,item.title]);
  const categories = new Map(overrides.map(item => [key(item),item.group]));
  return Object.fromEntries(Object.entries(collection).map(([type, groups]) => {
    const items = Object.values(groups).flat().map(item => {
      const group = categories.get(key(item));
      return sections.includes(group) && group !== item.group ? {...item,group} : item;
    });
    items.push(...titles.filter(item => item.type === type));
    return [type,Object.fromEntries(sections.map(section => [section,items.filter(item => item.group === section)]))];
  }));
}
