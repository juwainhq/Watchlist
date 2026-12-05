import {useEffect,useRef,useState} from 'react';

export const MOBILE_MENU_QUERY = '(max-width: 800px)';

// Isolate the temporary dialog behavior so cleanup always restores the page,
// including when a phone rotates/resizes back to the desktop sidebar.
export function activateMobileMenu(sidebar,button,closeMenu,{doc = document,isMobile = ()=>window.matchMedia(MOBILE_MENU_QUERY).matches} = {}) {
  const previousOverflow = doc.body.style.overflow;
  doc.body.style.overflow = 'hidden';
  const focusable = () => [...sidebar.querySelectorAll('a[href],button:not(:disabled),[tabindex="0"]')].filter(element=>element.getClientRects().length);
  (focusable()[0] || sidebar).focus({preventScroll:true});
  const onKeyDown = event => {
    if (event.key === 'Escape') {event.preventDefault();closeMenu();return;}
    if (event.key !== 'Tab') return;
    const elements = focusable(),first = elements[0],last = elements.at(-1);
    if (!first) {event.preventDefault();sidebar.focus();return;}
    if (!sidebar.contains(doc.activeElement) || (event.shiftKey && doc.activeElement === first)) {event.preventDefault();(event.shiftKey ? last : first).focus();}
    else if (!event.shiftKey && doc.activeElement === last) {event.preventDefault();first.focus();}
  };
  doc.addEventListener('keydown',onKeyDown);
  return () => {
    doc.removeEventListener('keydown',onKeyDown);
    doc.body.style.overflow = previousOverflow;
    // Do not focus a hidden desktop hamburger or an unmounted page's button.
    if (isMobile() && button?.isConnected) button.focus({preventScroll:true});
  };
}

// The desktop sidebar stays mounted and unchanged. Only the existing compact
// breakpoint gets dialog/focus behavior and a temporary page-scroll lock.
export function useMobileMenu() {
  const [isMobile,setIsMobile] = useState(()=>globalThis.matchMedia?.(MOBILE_MENU_QUERY).matches ?? false);
  const [open,setOpen] = useState(false);
  const buttonRef = useRef(null),sidebarRef = useRef(null);
  const isOpen = isMobile && open;
  useEffect(()=>{
    const media = window.matchMedia(MOBILE_MENU_QUERY);
    const update = () => {setIsMobile(media.matches);if (!media.matches) setOpen(false);};
    update();media.addEventListener('change',update);
    return () => media.removeEventListener('change',update);
  },[]);
  useEffect(()=>{
    if (!isOpen) return;
    return activateMobileMenu(sidebarRef.current,buttonRef.current,()=>setOpen(false));
  },[isOpen]);
  return {isMobile,isOpen,buttonRef,sidebarRef,openMenu:()=>setOpen(true),closeMenu:()=>setOpen(false)};
}
