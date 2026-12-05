import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {activateMobileMenu, MOBILE_MENU_QUERY} from '../src/useMobileMenu.js';

function menu({overflow = '', mobile = true, count = 3} = {}) {
  const listeners = new Map();
  const doc = {
    body:{style:{overflow}},activeElement:null,
    addEventListener:(type,listener)=>listeners.set(type,listener),
    removeEventListener:(type,listener)=>{if (listeners.get(type) === listener) listeners.delete(type);},
  };
  const element = name => ({
    name,isConnected:true,
    getClientRects:()=>[{}],
    focus(options){doc.activeElement = this;this.focusOptions = options;},
  });
  const button = element('hamburger');
  const controls = Array.from({length:count},(_,i)=>element(`control-${i}`));
  const sidebar = Object.assign(element('sidebar'),{
    querySelectorAll:()=>controls,
    contains:target=>target === sidebar || controls.includes(target),
  });
  const state = {mobile,closed:0};
  const activate = ()=>activateMobileMenu(sidebar,button,()=>state.closed++,{doc,isMobile:()=>state.mobile});
  const key = (key,shiftKey = false)=>{
    const event = {key,shiftKey,prevented:false,preventDefault(){this.prevented = true;}};
    listeners.get('keydown')?.(event);
    return event;
  };
  return {doc,button,sidebar,controls,state,activate,key,listeners};
}

test('opening the mobile menu locks scrolling and focuses its first visible control', () => {
  const m = menu();
  m.controls[0].getClientRects = ()=>[];
  const cleanup = m.activate();
  assert.equal(m.doc.body.style.overflow, 'hidden');
  assert.equal(m.doc.activeElement, m.controls[1]);
  assert.deepEqual(m.controls[1].focusOptions, {preventScroll:true});
  cleanup();
});

test('Tab and Shift+Tab wrap within the drawer, including escaped focus', () => {
  const m = menu(),cleanup = m.activate();
  assert.equal(m.key('Tab',true).prevented, true);
  assert.equal(m.doc.activeElement, m.controls.at(-1));
  assert.equal(m.key('Tab').prevented, true);
  assert.equal(m.doc.activeElement, m.controls[0]);
  m.doc.activeElement = m.controls[1];
  assert.equal(m.key('Tab').prevented, false, 'the browser handles ordinary tab stops');
  m.doc.activeElement = m.button;
  assert.equal(m.key('Tab').prevented, true);
  assert.equal(m.doc.activeElement, m.controls[0]);
  m.doc.activeElement = m.button;
  m.key('Tab',true);
  assert.equal(m.doc.activeElement, m.controls.at(-1));
  cleanup();
});

test('Escape closes the menu but unrelated keys are left alone', () => {
  const m = menu(),cleanup = m.activate();
  assert.equal(m.key('Enter').prevented, false);
  assert.equal(m.state.closed, 0);
  assert.equal(m.key('Escape').prevented, true);
  assert.equal(m.state.closed, 1);
  cleanup();
});

test('an empty drawer keeps focus on the dialog instead of leaking to the page', () => {
  const m = menu({count:0}),cleanup = m.activate();
  assert.equal(m.doc.activeElement, m.sidebar);
  assert.equal(m.key('Tab').prevented, true);
  assert.equal(m.doc.activeElement, m.sidebar);
  assert.equal(m.key('Tab',true).prevented, true);
  cleanup();
});

test('closing restores the exact previous scroll style, hamburger focus and listeners', () => {
  for (const overflow of ['', 'auto', 'scroll', 'hidden']) {
    const m = menu({overflow}),cleanup = m.activate();
    cleanup();
    assert.equal(m.doc.body.style.overflow, overflow);
    assert.equal(m.doc.activeElement, m.button);
    assert.deepEqual(m.button.focusOptions, {preventScroll:true});
    assert.equal(m.listeners.size, 0);
    m.key('Escape');
    assert.equal(m.state.closed, 0, 'closed menus must not retain keyboard listeners');
  }
});

test('desktop resize and unmount restore scrolling without focusing a hidden or detached hamburger', () => {
  for (const scenario of ['desktop', 'unmount']) {
    const m = menu({overflow:'auto'}),cleanup = m.activate();
    if (scenario === 'desktop') m.state.mobile = false;
    else m.button.isConnected = false;
    cleanup();
    assert.equal(m.doc.body.style.overflow, 'auto');
    assert.notEqual(m.doc.activeElement, m.button);
    assert.equal(m.listeners.size, 0);
  }
});

// A structural guard for the explicit mobile-only requirement. All existing
// selectors must stay inside <=800px media rules; only the new, hidden controls
// may have a global rule. No browser dependency is needed for this check.
function topLevelRules(css) {
  const rules = [];
  let depth = 0,start = 0,opening = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      if (depth === 0) opening = i;
      depth++;
    } else if (css[i] === '}') {
      depth--;
      if (depth === 0) {rules.push({selector:css.slice(start,opening).trim(),body:css.slice(opening+1,i).trim()});start = i+1;}
    }
  }
  assert.equal(depth, 0);
  return rules;
}

test('responsive styles cannot change the desktop design beyond the existing 800px breakpoint', () => {
  assert.equal(MOBILE_MENU_QUERY, '(max-width: 800px)');
  const css = readFileSync('src/mobile.css','utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  const [hiddenControls,...mediaRules] = topLevelRules(css);
  assert.deepEqual(hiddenControls.selector.split(',').map(selector=>selector.trim()), ['.mobile-menu-toggle','.mobile-menu-close','.mobile-menu-backdrop']);
  assert.equal(hiddenControls.body, 'display: none;');
  assert.ok(mediaRules.length > 0);
  for (const rule of mediaRules) {
    assert.match(rule.selector, /^@media\b/);
    const width = rule.selector.match(/\(max-width:\s*(\d+)px\)/);
    assert.ok(width && Number(width[1]) <= 800, `desktop-affecting rule: ${rule.selector}`);
  }
  const source = readFileSync('src/main.jsx','utf8');
  const styles = [...source.matchAll(/import ['"]([^'"]+\.css)['"]/g)].map(match=>match[1]);
  assert.equal(styles.at(-1), './mobile.css', 'mobile overrides must follow the existing responsive styles');
});

function mobileLayoutRules() {
  const css = readFileSync('src/mobile.css','utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  const mobile = topLevelRules(css).find(rule=>rule.selector === '@media (max-width: 800px)');
  return topLevelRules(mobile.body);
}

test('mobile sidebar is forcibly hidden by default and only the open overlay can be displayed', () => {
  const rules = mobileLayoutRules();
  const closed = rules.find(rule=>rule.selector === '.app-shell > #library-navigation.sidebar');
  const open = rules.find(rule=>rule.selector === '.app-shell > #library-navigation.sidebar.is-open');
  assert.match(closed.body, /display:\s*none\s*!important\s*;/);
  assert.match(closed.body, /position:\s*fixed\s*!important\s*;/);
  assert.match(closed.body, /inset:\s*0 auto 0 0\s*!important\s*;/);
  assert.match(closed.body, /transform:\s*translateX\(-100%\)\s*;/);
  assert.match(open.body, /display:\s*flex\s*!important\s*;/);
  assert.match(open.body, /animation:\s*mobile-navigation-enter\b/);
});

test('mobile content cannot retain a sidebar offset and the hamburger cannot inherit display:none', () => {
  const rules = mobileLayoutRules();
  const main = rules.find(rule=>rule.selector === '.app-shell > #library-content');
  const controls = rules.find(rule=>rule.selector.includes('.app-shell .mobile-menu-toggle'));
  assert.match(main.body, /margin-left:\s*0\s*!important\s*;/);
  assert.match(main.body, /width:\s*100%\s*!important\s*;/);
  assert.match(controls.body, /display:\s*grid\s*!important\s*;/);
});

test('the mobile header sticks at the top, stays opaque and remains below dialogs', () => {
  const rules = mobileLayoutRules();
  const header = rules.find(rule=>rule.selector === '.app-shell .topbar');
  assert.match(header.body, /position:\s*sticky\s*;/);
  assert.match(header.body, /top:\s*0\s*;/);
  assert.match(header.body, /background:\s*#171b16\s*;/);
  const zIndex = Number(header.body.match(/z-index:\s*(\d+)\s*;/)[1]);
  assert.ok(zIndex > 0 && zIndex < 10, 'the sticky header must not cover the existing random-pick modal');
  const anchors = rules.find(rule=>rule.selector === '.app-shell .library, .app-shell .group');
  assert.match(anchors.body, /scroll-margin-top:\s*calc\(76px \+ env\(safe-area-inset-top\)\)\s*;/);
});
