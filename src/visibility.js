// Observe once: neither image requests nor metadata recovery start off-screen.
export function observeVisible(element,onVisible,{Observer = globalThis.IntersectionObserver} = {}) {
  let active = true, observer;
  if (!Observer) onVisible();
  else {
    observer = new Observer(entries=>{
      if (active && entries.some(entry=>entry.isIntersecting)) {
        active = false; observer.disconnect(); onVisible();
      }
    },{rootMargin:'0px',threshold:0});
    observer.observe(element);
  }
  return () => {active = false;observer?.disconnect();};
}
