export const CARD_LONG_PRESS_MS = 500;
export const CARD_TOUCH_REVEAL_MS = 4000;
export const CARD_PRESS_MOVE_PX = 10;

// Installed only by an authorized card's control. No per-card document listeners
// while idle, no pointer capture, and no preventDefault on touch down/move: taps
// and native scrolling still belong to the existing links/browser.
export function installCardEditReveal(card,control,{eventTarget=card.ownerDocument,windowTarget=eventTarget.defaultView,schedule=setTimeout,cancel=clearTimeout}={}) {
  let alive=true,gesture=null,holdTimer=null,hideTimer=null,watching=false,blockClick=false;
  const select=control.querySelector('select');
  const listen=(target,type,handler,options)=>{target?.addEventListener(type,handler,options);return ()=>target?.removeEventListener(type,handler,options);};
  const touchVisible=()=>card.dataset.cardEditTouch==='true';
  function clearHold(){if(holdTimer!==null)cancel(holdTimer);holdTimer=null;gesture=null;delete card.dataset.cardEditHolding;}
  function clearHide(){if(hideTimer!==null)cancel(hideTimer);hideTimer=null;}
  function stopWatching(){
    if(!watching)return;watching=false;
    for(const stop of globalStops.splice(0))stop();
  }
  function dismiss(){clearHold();clearHide();delete card.dataset.cardEditTouch;stopWatching();}
  function armHide(){clearHide();hideTimer=schedule(()=>{hideTimer=null;dismiss();},CARD_TOUCH_REVEAL_MS);}
  function outsideDown(event){
    if(gesture&&event.pointerId!==gesture.id)dismiss();
    else if(!card.contains(event.target))dismiss();
  }
  function move(event){
    if(!gesture||event.pointerId!==gesture.id)return;
    if(Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)>CARD_PRESS_MOVE_PX)dismiss();
  }
  function up(event){
    if(!gesture||event.pointerId!==gesture.id)return;
    const revealed=gesture.revealed;clearHold();
    if(revealed)armHide();else if(!touchVisible())stopWatching();
  }
  function cancelled(event){if(!gesture||event.pointerId===gesture.id)dismiss();}
  function escape(event){
    if(event.key!=='Escape')return;
    dismiss();
    if(control.contains(eventTarget.activeElement))card.querySelector('.poster-link')?.focus({preventScroll:true});
  }
  function visibility(){if(eventTarget.hidden)dismiss();}
  const globalStops=[];
  function watch(){
    if(watching)return;watching=true;
    const passive={capture:true,passive:true};
    globalStops.push(listen(eventTarget,'pointerdown',outsideDown,passive),listen(eventTarget,'pointermove',move,passive),listen(eventTarget,'pointerup',up,passive),listen(eventTarget,'pointercancel',cancelled,passive),listen(eventTarget,'scroll',dismiss,passive),listen(eventTarget,'keydown',escape,true),listen(eventTarget,'visibilitychange',visibility),listen(windowTarget,'blur',dismiss),listen(windowTarget,'pagehide',dismiss));
  }
  function down(event){
    if(event.isPrimary===false)return;
    blockClick=false;
    if(event.pointerType==='mouse'){
      dismiss();card.dataset.cardEditInput='mouse';return;
    }
    if(!['touch','pen'].includes(event.pointerType)||event.button>0)return;
    card.dataset.cardEditInput='touch';
    if(control.contains(event.target)){if(touchVisible())armHide();return;}
    dismiss();
    const current={id:event.pointerId,x:event.clientX,y:event.clientY,revealed:false};
    gesture=current;card.dataset.cardEditHolding='true';watch();
    holdTimer=schedule(()=>{
      holdTimer=null;
      if(!alive||gesture!==current||!card.isConnected||!control.isConnected)return;
      current.revealed=true;blockClick=true;card.dataset.cardEditTouch='true';
    },CARD_LONG_PRESS_MS);
  }
  function enter(event){if(event.pointerType==='mouse'){dismiss();card.dataset.cardEditInput='mouse';}}
  function leave(event){if(event.pointerType==='mouse')dismiss();}
  function click(event){
    // Suppress only the release click belonging to a recognized hold. A new
    // pointerdown clears this flag, even on browsers that emit no hold click.
    if(blockClick&&event.detail>0){blockClick=false;event.preventDefault();event.stopPropagation();}
  }
  function contextMenu(event){
    if(card.dataset.cardEditInput==='touch'&&(gesture||touchVisible()||blockClick))event.preventDefault();
  }
  function keyboard(event){
    if(['Shift','Control','Alt','Meta'].includes(event.key))return;
    card.dataset.cardEditInput='keyboard';
    if(event.key==='Escape')escape(event);else dismiss();
  }
  function blur(event){if(control.contains(event.target))dismiss();}
  const localStops=[listen(card,'pointerdown',down,{passive:true}),listen(card,'pointerenter',enter,{passive:true}),listen(card,'pointerleave',leave,{passive:true}),listen(card,'click',click,true),listen(card,'contextmenu',contextMenu,true),listen(card,'keydown',keyboard,true),listen(control,'focusout',blur),listen(select,'change',dismiss)];
  return ()=>{alive=false;dismiss();for(const stop of localStops)stop();delete card.dataset.cardEditInput;};
}
