import {initializeApp, getApps} from 'firebase/app';
import {getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut} from 'firebase/auth';
import {getFirestore, collection, doc, getDoc, addDoc, onSnapshot, serverTimestamp} from 'firebase/firestore';
import {getSiteConfig, hasFirebaseConfig} from './config.js';

let servicesPromise;
export function getServices() {
  if (!servicesPromise) servicesPromise = getSiteConfig().then(config => {
    if (!hasFirebaseConfig(config)) throw new Error('Firebase is not configured. Set the public Firebase web configuration in watchlist-config.json.');
    const app = getApps().find(a => a.name === '[DEFAULT]') || initializeApp(config.firebase);
    return {auth:getAuth(app), db:getFirestore(app), config};
  }).catch(error => {servicesPromise = undefined; throw error;});
  return servicesPromise;
}
export function subscribeTitles(onData, onError) {
  let active = true, unsubscribe;
  getServices().then(({db}) => {
    if (!active) return;
    unsubscribe = onSnapshot(collection(db, 'titles'), snapshot => {
      if (!active) return;
      const entries = snapshot.docs.map(item => ({...item.data(),id:item.id}));
      entries.sort((a,b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      onData(entries);
    }, error => { if (active) onError(error); });
  }).catch(error => {if (active) onError(error);});
  return () => {active = false; unsubscribe?.();};
}
export async function getTitle(id) {
  if (typeof id !== 'string' || !id || id.includes('/') || id.length > 1500) return null;
  const {db} = await getServices();
  const result = await getDoc(doc(db,'titles',id));
  return result.exists() ? {...result.data(), id:result.id} : null;
}
export function observeAdmin(onState) {
  let active = true, unsubscribe, revision = 0;
  getServices().then(({auth,db,config}) => {
    if (!active) return;
    unsubscribe = onAuthStateChanged(auth, async user => {
      const current = ++revision;
      if (!user) {if (active) onState({status:'signed-out',config}); return;}
      try {
        const membership = await getDoc(doc(db,'admins',user.uid));
        if (active && current === revision) onState({status:membership.exists() ? 'signed-in' : 'unauthorized',config});
      } catch {
        if (active && current === revision) onState({status:'error',message:'Could not verify admin access. Check your Firestore rules and connection.',config});
      }
    }, () => {if (active) onState({status:'error',message:'Unable to check your Firebase session.'});});
  }).catch(error => {if (active) onState({status:'setup',message:error.message});});
  return () => {active = false; revision++; unsubscribe?.();};
}
export async function login(email,password) {
  const {auth} = await getServices();
  await signInWithEmailAndPassword(auth,email,password);
}
export async function logout() { const {auth} = await getServices(); await signOut(auth); }
export function normalizeTitle(input) {
  const title = String(input.title || '').trim();
  const type = input.type, group = input.group;
  if (!title || title.length > 200 || !['TV Shows','K-Dramas','Movies'].includes(type) || !['Favorites','Liked','Decent','Disliked'].includes(group)) throw new Error('A title, content type and category are required.');
  const fields = {};
  for (const [name,max] of Object.entries({year:20, genre:1000, description:5000, poster:1000, note:1000})) {
    if (typeof input[name] !== 'string' || input[name].trim().length > max) throw new Error(`Invalid ${name}.`);
    fields[name] = input[name].trim();
  }
  if (fields.poster) { try { if (!['http:','https:'].includes(new URL(fields.poster).protocol)) throw new Error(); } catch { throw new Error('Enter a valid HTTP or HTTPS poster URL.'); } }
  const rating = input.rating === '' || input.rating == null ? null : Number(input.rating);
  if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 10)) throw new Error('Rating must be between 0 and 10.');
  return {title,type,group,...fields,rating};
}
export async function publishTitle(input) {
  const values = normalizeTitle(input);
  const {db} = await getServices();
  // The SDK's signed-in user is checked by the Firestore rules, not by the UI.
  return addDoc(collection(db,'titles'), {...values, createdAt:serverTimestamp()});
}
