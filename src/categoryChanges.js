import {contentTypes} from './contentTypes.js';
import {myTakeOptions} from './categories.js';

export const categoryChangeEvent = 'watchlist:category-saved';
export const categoryStorageKey = 'watchlist:category-saved';
export const isTitleId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

// Messages contain public ranking/identity only, never a session or credentials.
export function categoryChange(value) {
  if (!myTakeOptions.some(option => option.value === value?.group)) return null;
  if (value.kind === 'saved' && isTitleId(value.id)) return {kind:'saved',id:value.id,group:value.group};
  if (value.kind === 'bundled' && contentTypes.includes(value.type) && typeof value.title === 'string' && value.title.length > 0 && value.title.length <= 200) return {kind:'bundled',type:value.type,title:value.title,group:value.group};
  return null;
}

export function announceCategoryChange(value, {eventTarget = globalThis.window, storage} = {}) {
  const change = categoryChange(value);
  if (!change) return;
  eventTarget?.dispatchEvent(new CustomEvent(categoryChangeEvent,{detail:change}));
  try {
    (storage ?? globalThis.window?.localStorage)?.setItem(categoryStorageKey,JSON.stringify({...change,nonce:`${Date.now()}-${Math.random()}`}));
  } catch { /* Storage may be disabled; same-page updates and Realtime still work. */ }
}

export function observeLocalCategoryChanges(onChange, {eventTarget = globalThis.window} = {}) {
  const local = event => { const change = categoryChange(event.detail); if (change) onChange(change); };
  const remote = event => {
    if (event.key !== categoryStorageKey || !event.newValue) return;
    try { const change = categoryChange(JSON.parse(event.newValue)); if (change) onChange(change); } catch { /* Ignore malformed/unrelated storage events. */ }
  };
  eventTarget?.addEventListener(categoryChangeEvent,local);
  eventTarget?.addEventListener('storage',remote);
  return () => {
    eventTarget?.removeEventListener(categoryChangeEvent,local);
    eventTarget?.removeEventListener('storage',remote);
  };
}
