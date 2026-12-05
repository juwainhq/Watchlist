import React,{useEffect,useRef} from 'react';
import {Pencil,X,Check} from 'lucide-react';
import {myTakeOptions} from './categories.js';
import {cardRankingKey,cardCategoryLabel,canRankCard} from './cardReranking.js';
import './card-ranking.css';
import {installCardEditReveal} from './cardEditReveal.js';

// This is a sibling of the poster link, never an interactive element inside
// an anchor. Native select supplies touch, keyboard and screen-reader support.
export function CardCategoryControl({item,pending,onChange}) {
  const active=pending?.key===cardRankingKey(item),control=useRef(null);
  useEffect(()=>{
    const element=control.current,card=element?.closest('.card');
    if(card)return installCardEditReveal(card,element);
  },[]);
  return <label ref={control} className={`card-rerank${pending ? ' is-saving' : ''}`} title={`Edit category: ${cardCategoryLabel(item.group)}`}><Pencil size={14} aria-hidden="true"/><select data-card-key={cardRankingKey(item)} aria-label={`Change card category for ${item.title}`} title={`Change category for ${item.title}`} value={active?pending.group:item.group} disabled={Boolean(pending)} aria-busy={active} onChange={event=>onChange(item,event.target.value,{element:event.currentTarget})}>{myTakeOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}
export function CardRankingFeedback({ranking,onView,hidden=false}) {
  const action=useRef(null),notice=ranking.notice;
  useEffect(()=>{if(notice?.restoreFocus&&!hidden)action.current?.focus({preventScroll:true});},[notice,hidden]);
  if(hidden||ranking.admin?.status!=='signed-in'||!notice)return null;
  const label=cardCategoryLabel(notice.group);
  return <div className={`card-ranking-feedback is-${notice.phase}`} role={notice.phase==='error'?'alert':'status'} aria-atomic="true">
    <div>{notice.phase==='saved'&&<Check size={15} aria-hidden="true"/>}<p>{notice.phase==='saving'?<>Saving <strong>{notice.item.title}</strong> → {label}…</>:notice.phase==='saved'?<><strong>{notice.item.title}</strong> · {notice.item.type} → {label} saved.</>:<><strong>{notice.item.title}</strong>: {notice.message} The last confirmed category is shown.</>}</p></div>
    <div className="card-ranking-actions">{notice.phase==='saved'&&<button ref={action} type="button" onClick={()=>onView(notice.item,notice.group)}>Show {notice.group}</button>}{notice.phase==='error'&&<button ref={action} type="button" disabled={Boolean(ranking.pending)||!canRankCard(notice.item,ranking)} onClick={event=>ranking.rerank(notice.item,notice.group,{force:true,element:event.currentTarget})}>Retry category save</button>}{notice.phase!=='saving'&&<button type="button" className="card-ranking-dismiss" aria-label="Dismiss category message" onClick={ranking.dismiss}><X size={15} aria-hidden="true"/></button>}</div>
  </div>;
}
