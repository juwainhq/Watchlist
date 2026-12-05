import {useCallback,useEffect,useRef,useState} from 'react';
import {observeAdmin,saveTitleCategory} from './supabase.js';
import {myTakeOptions} from './categories.js';
import {canRankCard,cardRankingKey,cardRankingError} from './cardReranking.js';

export function useCardReranking({titlesReady,bundledReady}) {
  const [admin,setAdmin]=useState(null),[pending,setPending]=useState(null),[notice,setNotice]=useState(null),[reveal,setReveal]=useState(null);
  const adminRef=useRef(null),ready=useRef(null),lock=useRef(null),alive=useRef(true),epoch=useRef(0),sequence=useRef(0);
  ready.current={titlesReady,bundledReady};
  useEffect(()=>{
    alive.current=true;
    const stop=observeAdmin(value=>{adminRef.current=value;setAdmin(value);},{onChecking:()=>{
      // Synchronous ref gating prevents a stale onChange from writing during
      // account switches; no controls/messages survive an unverified session.
      adminRef.current=null;epoch.current++;setAdmin(null);setNotice(null);setReveal(null);
    }});
    return ()=>{alive.current=false;epoch.current++;adminRef.current=null;stop();};
  },[]);
  const rerank=useCallback(async(item,group,{force=false,element}={})=>{
    if (lock.current || !canRankCard(item,{admin:adminRef.current,...ready.current}) || !myTakeOptions.some(option=>option.value===group) || (!force && group===item.group)) return;
    const operation={id:++sequence.current,key:cardRankingKey(item),item,group,epoch:epoch.current,focused:element===document.activeElement,element};
    lock.current=operation;setPending(operation);setNotice({...operation,phase:'saving'});
    const report=phase=>({...operation,phase,restoreFocus:operation.focused && (document.activeElement===element || document.activeElement===document.body)});
    try {
      const saved=await saveTitleCategory(item,group);
      if (alive.current && operation.epoch===epoch.current) {
        // saveTitleCategory already patches public caches and dispatches the
        // confirmed category event. Never move a card for an unconfirmed save.
        setReveal({...item,group:saved.group,revision:operation.id});
        setNotice({...report('saved'),group:saved.group});
      }
    } catch(error) {
      if (alive.current && operation.epoch===epoch.current) setNotice({...report('error'),message:cardRankingError(error)});
    } finally {
      lock.current=null;
      if (alive.current) setPending(null);
    }
  },[]);
  const dismiss=useCallback(()=>setNotice(null),[]);
  return {admin,pending,notice,reveal,rerank,dismiss,titlesReady,bundledReady};
}
