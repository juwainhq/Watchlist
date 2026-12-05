import {contentTypes} from './contentTypes.js';
import {sections} from './seed.js';
import {isTitleId} from './categoryChanges.js';
import {creationTime} from './titleDates.js';

export const PUBLIC_CACHE_TTL = 5 * 60 * 1000;
export const PUBLIC_CACHE_MAX_AGE = 24 * 60 * 60 * 1000;
const textLimits={poster:1000,description:5000,genre:1000,year:20,note:1000,watchStatus:40};
const allowed = new Set(['id','title','type','group','poster','description','genre','rating','year','note','malId','malScore','watchStatus','metadataState','createdAt']);
function publicItems(value) {
  return Array.isArray(value) && value.length <= 10000 && value.every(item=>
    item && typeof item.title === 'string' && item.title.length<=200 && contentTypes.includes(item.type) && sections.includes(item.group)
    && (item.createdAt == null || creationTime(item.createdAt)!==null)
    && (item.id == null || isTitleId(item.id)) && Object.keys(item).every(key=>allowed.has(key))
    && Object.entries(textLimits).every(([key,max])=>item[key] == null || typeof item[key] === 'string' && item[key].length<=max)
    && (item.rating == null || Number.isFinite(item.rating) && item.rating>=0 && item.rating<=10)
    && (item.malId == null || Number.isSafeInteger(item.malId) && item.malId>0)
    && (item.malScore == null || Number.isInteger(item.malScore) && item.malScore>=1 && item.malScore<=10)
    && (item.metadataState == null || ['pending','ready','failed'].includes(item.metadataState))
  );
}

// Only public title data. Auth/session/admin membership is NEVER cached here.
// Full snapshots expire independently of light index validation or rank patches.
export function createPublicDataCache({storage = ()=>globalThis.window?.localStorage,now = Date.now,ttl = PUBLIC_CACHE_TTL,maxAge = PUBLIC_CACHE_MAX_AGE} = {}) {
  const memory = new Map(),generations = new Map(),pending = new Map();
  const keyFor = (project,key)=>`watchlist:public:v1:${encodeURIComponent(project)}:${key}`;
  const version = (project,key)=>generations.get(keyFor(project,key)) || 0;
  function read(project,key) {
    const name = keyFor(project,key);
    let record = memory.get(name);
    try {
      const raw = storage()?.getItem(name);
      if (raw && record?.persisted !== false) {if(raw.length>5000000)throw new Error('Oversize cache');record = {...JSON.parse(raw),persisted:true};}
      else if (record?.persisted) record = null;
    } catch { /* Disabled/corrupt storage must not stop live reads. */ }
    if (!record || record.v!==1 || !Number.isFinite(record.at) || record.at>now()+60000 || now()-record.at>maxAge || !publicItems(record.value)) {memory.delete(name);return null;}
    memory.set(name,record);
    return {value:record.value,at:record.at,fresh:now()-record.at<ttl};
  }
  function write(project,key,value,{at = now(),expectedVersion} = {}) {
    if (!publicItems(value) || (expectedVersion!=null && version(project,key)!==expectedVersion)) return false;
    const name = keyFor(project,key),record = {v:1,at,value,persisted:false};
    if (expectedVersion==null) generations.set(name,version(project,key)+1);
    try {storage()?.setItem(name,JSON.stringify({v:1,at,value}));record.persisted=Boolean(storage());} catch { /* Memory still works if quota/storage is unavailable. */ }
    memory.set(name,record);return true;
  }
  function patch(project,key,update) {
    const current=read(project,key);if(!current)return;
    const value=update(current.value);if(value!==current.value)write(project,key,value,{at:current.at});
  }
  function invalidate(project,key) {
    const name=keyFor(project,key);memory.delete(name);generations.set(name,version(project,key)+1);
    try {storage()?.removeItem(name);} catch { /* No persistent cache available. */ }
  }
  function request(project,key,load) {
    const generation=version(project,key),name=`${keyFor(project,key)}@${generation}`;
    if(pending.has(name))return pending.get(name);
    const promise=Promise.resolve().then(()=>load(read(project,key))).then(result=>{
      if(version(project,key)!==generation)return read(project,key)?.value || result.value;
      write(project,key,result.value,{at:result.at,expectedVersion:generation});
      return result.value;
    }).finally(()=>pending.delete(name));
    pending.set(name,promise);return promise;
  }
  return {read,write,patch,invalidate,request,version};
}
export const publicDataCache = createPublicDataCache();
