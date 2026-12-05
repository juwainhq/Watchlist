import {contentTypes} from './contentTypes.js';
import {myTakeOptions} from './categories.js';
import {findBundledTitle} from './collection.js';
import {isTitleId} from './categoryChanges.js';

export function cardRankingKey(item) {
  if (!item || !contentTypes.includes(item.type)) return null;
  if (item.id != null) return isTitleId(item.id) ? `saved:${item.id}` : null;
  return findBundledTitle(item.type,item.title) ? `bundled:${JSON.stringify([item.type,item.title])}` : null;
}
export function canRankCard(item,{admin,titlesReady,bundledReady}) {
  return admin?.status === 'signed-in' && Boolean(cardRankingKey(item)) && myTakeOptions.some(option=>option.value===item.group) && Boolean(item.id != null ? titlesReady : bundledReady);
}
export const cardCategoryLabel = group=>myTakeOptions.find(option=>option.value===group)?.label || group;
export function cardRankingError(error) {
  return ['42501','PGRST301'].includes(error?.code) ? 'Category not saved. Check your admin session and try again.' : `Couldn’t confirm the category save. ${error?.message || 'Please check your connection and retry.'}`;
}

// Show the just-moved Anime card even if its destination has not been paged
// into view, without mounting hundreds of intervening cards. Reserve one slot
// in the existing batch; normal ordering resumes as more batches include it.
export function rankedAnimeBatch(items,count,reveal) {
  const page=items.slice(0,count);
  if (!reveal) return page;
  const key=cardRankingKey(reveal);
  if(!key)return page;
  const item=items.find(item=>cardRankingKey(item)===key);
  if (!item || page.includes(item)) return page;
  return [item,...page.slice(0,Math.max(0,count-1))];
}
