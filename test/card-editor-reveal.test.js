import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installCardEditReveal,CARD_LONG_PRESS_MS,CARD_TOUCH_REVEAL_MS,CARD_PRESS_MOVE_PX} from '../src/cardEditReveal.js';

class Node extends EventTarget {
  dataset={};isConnected=true;children=new Set();listeners=new Map();
  addEventListener(type,handler,options){super.addEventListener(type,handler,options);this.listeners.set(handler,type);}
  removeEventListener(type,handler,options){super.removeEventListener(type,handler,options);this.listeners.delete(handler);}
  contains(node){return this===node||this.children.has(node);}
}
function fixture(){
  const card=new Node(),control=new Node(),select=new Node(),poster=new Node(),doc=new Node(),window=new Node();
  card.children=new Set([control,select,poster]);control.children.add(select);
  card.querySelector=selector=>selector==='.poster-link'?poster:null;control.querySelector=()=>select;
  card.ownerDocument=doc;doc.defaultView=window;doc.activeElement=null;
  poster.focus=options=>{assert.deepEqual(options,{preventScroll:true});doc.activeElement=poster;};
  let now=0,id=0;const timers=new Map();
  const schedule=(callback,delay)=>{timers.set(++id,{callback,at:now+delay});return id;};
  const cancel=id=>timers.delete(id);
  const advance=ms=>{now+=ms;for(const [id,timer] of [...timers])if(timer.at<=now){timers.delete(id);timer.callback();}};
  const fire=(target,type,values={})=>{const event=new Event(type,{cancelable:true});for(const [key,value] of Object.entries(values))Object.defineProperty(event,key,{value});target.dispatchEvent(event);return event;};
  const down=(values={})=>fire(card,'pointerdown',{pointerType:'touch',pointerId:1,isPrimary:true,button:0,clientX:100,clientY:100,target:poster,...values});
  const stop=installCardEditReveal(card,control,{schedule,cancel});
  return {card,control,select,poster,doc,window,timers,advance,fire,down,stop};
}

test('card reveal is scoped to admin controls and starts hidden without document listeners or timers',()=>{
  const f=fixture();assert.equal(CARD_LONG_PRESS_MS,500);assert.equal(CARD_TOUCH_REVEAL_MS,4000);assert.equal(CARD_PRESS_MOVE_PX,10);
  assert.deepEqual(f.card.dataset,{});assert.equal(f.doc.listeners.size,0);assert.equal(f.timers.size,0);
  f.fire(f.card,'pointerenter',{pointerType:'mouse'});f.down({pointerType:'mouse'});
  assert.equal(f.card.dataset.cardEditInput,'mouse');assert.equal(f.card.dataset.cardEditTouch,undefined);assert.equal(f.timers.size,0);f.stop();
});

test('a normal short tap neither reveals the pencil nor prevents the existing poster click',()=>{
  const f=fixture(),down=f.down();assert.equal(down.defaultPrevented,false);f.advance(499);
  assert.equal(f.card.dataset.cardEditTouch,undefined);f.fire(f.doc,'pointerup',{pointerId:1});f.advance(1);
  assert.equal(f.card.dataset.cardEditTouch,undefined);assert.equal(f.doc.listeners.size,0);assert.equal(f.timers.size,0);
  assert.equal(f.fire(f.card,'click',{detail:1,target:f.poster}).defaultPrevented,false);f.stop();
});

test('one long press reveals its own card, consumes only its release click and automatically dismisses',()=>{
  const f=fixture();f.down();f.advance(500);assert.equal(f.card.dataset.cardEditTouch,'true');
  const context=f.fire(f.card,'contextmenu');assert.equal(context.defaultPrevented,true);
  f.fire(f.doc,'pointerup',{pointerId:1});assert.equal(f.card.dataset.cardEditHolding,undefined);
  assert.equal(f.fire(f.card,'click',{detail:1,target:f.poster}).defaultPrevented,true);
  f.advance(3999);assert.equal(f.card.dataset.cardEditTouch,'true');f.advance(1);
  assert.equal(f.card.dataset.cardEditTouch,undefined);assert.equal(f.doc.listeners.size,0);f.stop();
});

test('the next genuine tap can open the native select even if a long press emitted no synthetic click',()=>{
  const f=fixture();f.down();f.advance(500);f.fire(f.doc,'pointerup',{pointerId:1});
  f.down({target:f.select,pointerId:2});
  assert.equal(f.fire(f.card,'click',{detail:1,target:f.select}).defaultPrevented,false);
  assert.equal(f.card.dataset.cardEditTouch,'true');f.fire(f.select,'change');
  assert.equal(f.card.dataset.cardEditTouch,undefined);assert.equal(f.doc.listeners.size,0);f.stop();
});

test('movement, native scrolling, cancellation, outside input and page lifecycle dismiss without blocking gestures',()=>{
  for(const cancel of ['move','cancel','outside','scroll','blur','pagehide','hidden']){
    const f=fixture();f.down();f.advance(200);
    let event;
    if(cancel==='move')event=f.fire(f.doc,'pointermove',{pointerId:1,clientX:111,clientY:100});
    if(cancel==='cancel')event=f.fire(f.doc,'pointercancel',{pointerId:1});
    if(cancel==='outside')event=f.fire(f.doc,'pointerdown',{pointerId:2,target:new Node()});
    if(cancel==='scroll')event=f.fire(f.doc,'scroll');
    if(cancel==='blur'||cancel==='pagehide')event=f.fire(f.window,cancel);
    if(cancel==='hidden'){f.doc.hidden=true;event=f.fire(f.doc,'visibilitychange');}
    assert.equal(event.defaultPrevented,false);f.advance(500);
    assert.equal(f.card.dataset.cardEditTouch,undefined,cancel);assert.equal(f.doc.listeners.size,0);assert.equal(f.timers.size,0);f.stop();
  }
  const f=fixture();f.down();f.fire(f.doc,'pointermove',{pointerId:1,clientX:105,clientY:105});f.advance(500);assert.equal(f.card.dataset.cardEditTouch,'true','small natural finger jitter must not cancel a hold');f.stop();
});

test('secondary/multi-touch cannot reveal two cards or turn a cancelled hold into a ghost navigation',()=>{
  const f=fixture();f.down({isPrimary:false});assert.equal(f.timers.size,0);
  f.down();f.advance(500);f.fire(f.doc,'pointerdown',{pointerId:2,target:f.poster});f.down({pointerId:2,isPrimary:false});
  assert.equal(f.card.dataset.cardEditTouch,undefined);assert.equal(f.fire(f.card,'click',{detail:1}).defaultPrevented,true);f.stop();
});

test('keyboard input remains available, Escape returns to the poster and desktop context menus remain native',()=>{
  const f=fixture();f.down();f.advance(500);f.fire(f.doc,'pointerup',{pointerId:1});
  f.fire(f.card,'keydown',{key:'Tab',target:f.poster});assert.equal(f.card.dataset.cardEditInput,'keyboard');assert.equal(f.card.dataset.cardEditTouch,undefined);
  f.doc.activeElement=f.select;f.fire(f.card,'keydown',{key:'Escape',target:f.select});assert.equal(f.doc.activeElement,f.poster);
  assert.equal(f.fire(f.card,'contextmenu').defaultPrevented,false);
  f.down({pointerType:'mouse'});assert.equal(f.fire(f.card,'contextmenu').defaultPrevented,false);f.stop();
});

test('unmount cleanup cancels delayed reveals and removes every scoped listener/attribute',()=>{
  for(const revealed of [false,true]){
    const f=fixture();f.down();if(revealed)f.advance(500);f.stop();f.advance(10000);
    assert.deepEqual(f.card.dataset,{});assert.equal(f.timers.size,0);assert.equal(f.doc.listeners.size,0);assert.equal(f.window.listeners.size,0);assert.equal(f.card.listeners.size,0);assert.equal(f.control.listeners.size,0);assert.equal(f.select.listeners.size,0);
  }
});

test('CSS hides the hit target by default, scopes hover to fine pointers and never leaks saving pencils',()=>{
  const css=readFileSync('src/card-ranking.css','utf8'),component=readFileSync('src/CardRanking.jsx','utf8');
  assert.match(css,/\.card-rerank\s*\{[^}]*opacity: 0; pointer-events: none;/);
  assert.match(css,/@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(css,/\[data-card-edit-touch="true"\]/);assert.match(css,/:has\(select:focus-visible\)/);
  assert.match(css,/\.card-rerank\.is-saving\s*\{ --card-edit-opacity: \.7; \}/);
  assert.doesNotMatch(css,/touch-action:\s*none/);
  assert.match(component,/installCardEditReveal\(card,element\)/);
});
