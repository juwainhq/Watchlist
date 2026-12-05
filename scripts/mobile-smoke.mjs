import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import serverless,{inflate} from '@sparticuz/chromium';
import {setupLambdaEnvironment} from '../node_modules/@sparticuz/chromium/build/helper.js';
import {chromium} from 'playwright-core';
import {PNG} from 'pngjs';
import {checkPublishedTitles} from './qa/published-titles.mjs';
import {checkDetailReranking} from './qa/detail-reranking.mjs';
import {checkCardReranking} from './qa/card-reranking.mjs';
import {checkCardEditorReveal} from './qa/card-editor-reveal.mjs';
import {checkAdminPublish} from './qa/admin-publish.mjs';
import {checkAddedTitles} from './qa/added-titles.mjs';
import {checkGenreFilters} from './qa/genres.mjs';
import {fallbackAsset} from './qa/fallback-files.mjs';
const mode=process.argv[2]||'check',fallback=process.env.WATCHLIST_QA_FALLBACK==='1';
const hideGenreRow=process.env.WATCHLIST_QA_HIDE_GENRE_ROW==='1';
assert.ok(!hideGenreRow||mode==='check','Only pre-genre check comparisons may exclude the approved new genre row.');
const directory=process.env.WATCHLIST_QA_OUTPUT||`qa/mobile/results/${fallback ? 'fallback' : 'build'}`;
assert.ok(['baseline','check'].includes(mode),'Use baseline or check mode.');
mkdirSync(directory,{recursive:true});
if(mode==='baseline')assert.ok(!existsSync(`${directory}/desktop-801-TV-Shows.json`),'Refusing to overwrite an existing pre-change baseline.');
else assert.ok(existsSync(`${directory}/desktop-801-TV-Shows.json`),'Missing pre-change captures: run baseline against an unmodified build before making changes.');
await inflate(new URL('../node_modules/@sparticuz/chromium/bin/al2023.tar.br',import.meta.url).pathname);
setupLambdaEnvironment('/tmp/al2023/lib');
const browser=await chromium.launch({executablePath:await serverless.executablePath(),args:serverless.args,headless:true});
// Emulate the actual branch-source Pages deployment without Vite transforming
// index.html or /src/main.jsx. Only public snapshot files are served.
const fallbackFiles=new Map([
 ['/watchlist/',['index.html','text/html']],
 ['/watchlist/pages-fallback/app.js',['pages-fallback/app.js','text/javascript']],
 ['/watchlist/pages-fallback/app.css',['pages-fallback/app.css','text/css']],
]);
// A preserved pre-edit bundle can be recaptured with improved paint readiness,
// without changing app source or overwriting the original baseline directory.
let baselineHtml,baselineVersion;
if(process.env.WATCHLIST_QA_BASELINE_ASSETS){
 assert.ok(fallback&&mode==='baseline','Preserved assets are only valid for raw baseline capture.');
 const source=process.env.WATCHLIST_QA_BASELINE_ASSETS,names=readdirSync(source);
 const js=names.filter(name=>name.endsWith('.js')),css=names.filter(name=>name.endsWith('.css'));
 assert.equal(js.length,1);assert.equal(css.length,1);
 baselineVersion=createHash('sha256').update(readFileSync(`${source}/${js[0]}`)).update(readFileSync(`${source}/${css[0]}`)).digest('hex').slice(0,12);
 baselineHtml=readFileSync('index.html','utf8').replace(/data-pages-fallback-version="[^"]+"/,`data-pages-fallback-version="${baselineVersion}"`);
 fallbackFiles.set('/watchlist/pages-fallback/app.js',[`${source}/${js[0]}`,'text/javascript']);
 fallbackFiles.set('/watchlist/pages-fallback/app.css',[`${source}/${css[0]}`,'text/css']);
}
const fallbackServer=fallback ? createServer((request,response)=>{
 const pathname=new URL(request.url,'http://localhost').pathname;
 const extra=fallbackAsset(pathname);
 if(request.method==='GET'&&extra){response.writeHead(200,{'content-type':extra.type,'cache-control':'no-store'});response.end(extra.body);return;}
 const file=fallbackFiles.get(pathname);
 if(request.method!=='GET'||!file){response.writeHead(404);response.end('Not found');return;}
 response.writeHead(200,{'content-type':file[1],'cache-control':'no-store'});response.end(file[0]==='index.html'&&baselineHtml?baselineHtml:readFileSync(file[0]));
}) : null;
if(fallbackServer)await new Promise(resolve=>fallbackServer.listen(0,'0.0.0.0',resolve));
const base=fallbackServer ? `http://127.0.0.1:${fallbackServer.address().port}/watchlist/` : process.env.WATCHLIST_QA_URL||'http://127.0.0.1:5173/watchlist/';
const fallbackResources=new Set();
const appOrigin=new URL(base).origin;
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
const fixture=Array.from({length:7},(_,i)=>({id:`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,title:i===0?'A Very Long Anime Title: An Unexpectedly Detailed Story About Friendship, Time Travel, and Finding Your Way Back Home Again':i===1?'AReallyLongUnbrokenAnimeTitleThatMustWrapWithoutClippingOrPushingThePosterCardOutsideTheMobileScreen':`Mobile collection story ${i+1}`,type:'Anime',category:i<3?'Favorite':i<6?'Liked':'Decent',poster_url:`https://example.com/mobile-poster-${i}.jpg`,description:'A public description.',genre:i===1?'AdventureAndScienceFictionAndLongUnbrokenGenreMetadataThatMustStayInsideTheCard':'Adventure · Drama · Science Fiction',release_year:'2024',note:i===0?'A longer personal note with https://example.com/a/very/long/unbroken/path/that/must/wrap/inside/the/poster/card and more thoughts about the story.':'A personal collection note.',tmdb_rating:null,mal_rating:8.75,mal_id:i+1,mal_score:9,watch_status:i===2?'On Hold':'Completed',mal_metadata_state:'ready',created_at:'2026-12-04T00:00:00Z'}));
const errors=[],externalWrites=[],focusWarnings=[];
async function contextFor(width,height=900,options={},rows=fixture){
 const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',...options});
 await context.routeWebSocket('**',socket=>socket.close());
 context.on('page',page=>{
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(/Blocked aria-hidden|Blocked.*inert/i.test(message.text()))focusWarnings.push(message.text());});
 });
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===appOrigin){
   if(/\/pages-fallback\/app\.(js|css)$/.test(url.pathname))fallbackResources.add(url.pathname);
   if(url.pathname.endsWith('watchlist-config.json'))return route.fulfill({contentType:'application/json',body:JSON.stringify({supabaseUrl:'https://mobile-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'})});
   return route.continue();
  }
  if(url.hostname==='mobile-test.supabase.co'&&url.pathname==='/rest/v1/bundled_title_categories'){
   assert.equal(request.method(),'GET');return route.fulfill({contentType:'application/json',body:'[]'});
  }
  if(url.hostname==='mobile-test.supabase.co'&&url.pathname==='/rest/v1/shows'){
   assert.equal(request.method(),'GET');const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||100);
   return route.fulfill({contentType:'application/json',body:JSON.stringify(rows.slice(offset,offset+limit))});
  }
  if(['image.tmdb.org','cdn.myanimelist.net','s4.anilist.co','example.com'].includes(url.hostname))return route.fulfill({contentType:'image/png',body:pixel});
  if(url.hostname==='api.themoviedb.org')return route.fulfill({contentType:'application/json',body:'{"results":[]}'});
  if(request.method()!=='GET'&&request.method()!=='OPTIONS')externalWrites.push(`${request.method()} ${url.origin}${url.pathname}`);
  return route.abort();
 });
 return context;
}
async function ready(page,tab='Anime'){
 await page.goto(`${base}?tab=${encodeURIComponent(tab)}`);
 // Explicitly exclude only the requested new row when comparing historical
 // pre-genre captures. Separate feature scenarios below always keep it visible.
 if(hideGenreRow)await page.addStyleTag({content:'.genre-filter { display: none !important; }'});
 await page.locator('.card').first().waitFor();
 await page.waitForFunction(()=>document.querySelector('.tabs button:last-child')?.textContent==='Anime7');
 await page.evaluate(()=>document.fonts.ready);
 // Exercise real lazy loading before a settled full-page design comparison.
 await page.evaluate(async()=>{for(let y=0;y<document.documentElement.scrollHeight;y+=Math.max(150,innerHeight-100)){scrollTo({top:y,behavior:'instant'});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));}scrollTo({top:0,behavior:'instant'});});
 await page.waitForFunction(()=>[...document.images].every(image=>image.complete));
 await page.waitForFunction(()=>document.querySelectorAll('.poster-wrap[data-poster-state=loading]').length===0);
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.poster-wrap')).aspectRatio==='2 / 3');
 await page.evaluate(()=>Promise.all(document.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
 // Saved rows and bundled-category overrides are independent initial requests.
 // Let both loads and the following paint settle before comparing text pixels.
 await page.waitForLoadState('networkidle');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
const selectors=['.sidebar','.brand','.side-label','.side-nav button','.side-sections button','.side-bottom','.topbar','.topbar>div','.main-inner','.intro','.intro h1','.intro-copy>p','.intro-aside','.library-heading','.tabs-row','.tabs','.tabs button','.collection-total','.toolbar','.filter-pills button','.search','.group-heading','.poster-grid','.card','.poster-link','.poster-wrap','.card-title','.card-meta','.card-note','.card-rating','.anime-meta','footer'];
async function desktopMetrics(page){return page.evaluate(selectors=>{
 const properties=['display','position','margin','padding','gap','gridTemplateColumns','color','backgroundColor','backgroundImage','border','borderRadius','fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','boxShadow','transform','overflow','whiteSpace'];
 return Object.fromEntries(selectors.map(selector=>[selector,[...document.querySelectorAll(selector)].map(element=>{
  const rect=element.getBoundingClientRect(),style=getComputedStyle(element);
  const sampled=Object.fromEntries(properties.map(key=>[key,style[key]]));
  // Chromium's legacy CSSOM reports auto margins as 0 for the old eager
  // bundle and as used pixels for split bundles, despite identical rects and
  // identical computed auto values. Typed OM compares those keywords exactly;
  // used positioning is independently checked by every element rect above.
  const margins=['margin-top','margin-right','margin-bottom','margin-left'].map(key=>element.computedStyleMap().get(key).toString());
  if(margins.includes('auto'))sampled.margin=margins.join(' ');
  return {rect:Object.fromEntries(['x','y','width','height'].map(key=>[key,Math.round(rect[key]*1000)/1000])),style:sampled};
 })]));
},selectors);}
async function mobileMetrics(page){return page.evaluate(()=>{
 const card=document.querySelector('.card'),main=document.querySelector('.app-shell>main'),tabs=document.querySelector('.tabs'),rect=card.getBoundingClientRect();
 return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,cardWidth:rect.width,cardLeft:rect.left,mainLeft:main.getBoundingClientRect().left,columns:getComputedStyle(document.querySelector('.poster-grid')).gridTemplateColumns,tabsWidth:tabs.clientWidth,tabsScrollWidth:tabs.scrollWidth};
});}
async function assertCardTextFits(page,label){
 const cuts=await page.locator('.card-title,.card-meta,.card-note,.anime-meta,.watch-status').evaluateAll(elements=>elements.filter(element=>element.scrollWidth>element.clientWidth+1||element.scrollHeight>element.clientHeight+1).map(element=>({class:element.className,text:element.textContent})));
 assert.deepEqual(cuts,[],`card text clips: ${label}`);
}
const desktopWidths=process.env.WATCHLIST_QA_DESKTOP_WIDTHS?.split(',').map(Number)||[801,1024,1280,1440,1920],mobileWidths=[320,360,375,390,430,560,600,680,768,800];
const output=hideGenreRow?{approvedVisualExclusions:['new genre-filter row; tested visibly in dedicated genre scenarios']}:{};
try{
 const desktop=[];
 for(const width of desktopWidths){
  const context=await contextFor(width),page=await context.newPage();
  for(const tab of ['TV Shows','Anime']){
   await ready(page,tab);const name=`desktop-${width}-${tab.replace(/ /g,'-')}`,metrics=await desktopMetrics(page),shot=await page.screenshot({fullPage:true,animations:'disabled',caret:'hide'});
   if(mode==='baseline'){writeFileSync(`${directory}/${name}.json`,JSON.stringify(metrics));writeFileSync(`${directory}/${name}.png`,shot);}
   else{
    assert.deepEqual(metrics,JSON.parse(readFileSync(`${directory}/${name}.json`)),`desktop computed styles and layout changed at ${width}px (${tab})`);
    const before=PNG.sync.read(readFileSync(`${directory}/${name}.png`)),after=PNG.sync.read(shot);
    assert.equal(after.width,before.width);assert.equal(after.height,before.height);
    // Fixed translucent gradients can vary by compositor rounding in full-page
    // captures. Geometry and all sampled design styles above must match exactly.
    let maxChannelDifference=0,totalDifference=0,significantPixels=0;
    for(let i=0;i<before.data.length;i+=4){let difference=0;for(let c=0;c<4;c++){const delta=Math.abs(before.data[i+c]-after.data[i+c]);totalDifference+=delta;difference=Math.max(difference,delta);}maxChannelDifference=Math.max(maxChannelDifference,difference);if(difference>16)significantPixels++;}
    if(significantPixels)writeFileSync(`${directory}/${name}-after.png`,shot);
    assert.equal(significantPixels,0,`desktop visual regression at ${width}px (${tab})`);assert.ok(totalDifference/before.data.length<0.1,'desktop color differences exceed compositor rounding');
    desktop.push({width,tab,stylesAndGeometryIdentical:true,significantPixels,maxChannelDifference});
   }
  }await context.close();
 }
 if(mode!=='baseline')output.desktop=desktop;
 const mobile=[];
 for(const width of mobileWidths){
  const context=await contextFor(width,844,{isMobile:true,hasTouch:true}),page=await context.newPage();await ready(page);
  const metrics=await mobileMetrics(page);
  if(mode==='baseline')writeFileSync(`${directory}/mobile-${width}.json`,JSON.stringify(metrics));
  else{
   const before=JSON.parse(readFileSync(`${directory}/mobile-${width}.json`));
   assert.equal(metrics.documentWidth,width,`page overflows at ${width}px`);assert.equal(metrics.mainLeft,0);
   assert.ok(metrics.cardWidth>=before.cardWidth,`posters must not shrink at ${width}px (${before.cardWidth} -> ${metrics.cardWidth})`);
   assert.ok(metrics.cardLeft>=16,`screen gutters missing at ${width}px`);
   await page.getByRole('button',{name:'Open navigation menu',exact:true}).waitFor();assert.equal(await page.locator('.sidebar').count(),0,'closed mobile navigation must not be mounted');
   assert.equal(await page.locator('#library-content').evaluate(element=>element.getBoundingClientRect().width),width,'main content must occupy the full mobile viewport');
   await assertCardTextFits(page,`${width}px`);
   const poster=await page.locator('.poster-link').first().boundingBox();assert.ok(poster.width>=120&&poster.height>=180,'mobile posters must be generous tap targets');
   const tabPositions=await page.locator('.tabs button').evaluateAll(elements=>elements.map(element=>element.getBoundingClientRect().top));assert.ok(tabPositions.every(y=>Math.abs(y-tabPositions[0])<1),'tab bar wraps');
   if(width<=430)assert.ok(metrics.tabsScrollWidth>metrics.tabsWidth,'small-screen tabs must be horizontally scrollable');
   const selected=await page.locator('.tabs [aria-selected=true]').boundingBox(),tabBox=await page.locator('.tabs').boundingBox();assert.ok(selected.x>=tabBox.x-1&&selected.x+selected.width<=tabBox.x+tabBox.width+1,'selected tab should be scrolled into view');
   if(width===390||width===768)await page.screenshot({path:`${directory}/mobile-after-${width}.png`,fullPage:true,animations:'disabled',caret:'hide'});
   for(const top of [300,1200,100000]){
    const pinned=await page.evaluate(top=>{scrollTo(0,top);const header=document.querySelector('.topbar'),toggle=header.querySelector('.mobile-menu-toggle'),admin=header.querySelector('.admin-link');return {top:header.getBoundingClientRect().top,scroll:scrollY,buttonTop:toggle.getBoundingClientRect().top,adminTop:admin.getBoundingClientRect().top};},top);
    assert.ok(pinned.scroll>0,'sticky header must be checked after a real scroll');assert.equal(pinned.top,0,`header disappears when scrolling at ${width}px`);
    assert.ok(pinned.buttonTop>=0&&pinned.adminTop>=0,'navigation controls must remain in the viewport');
   }
   if(width===390){
    await page.screenshot({path:`${directory}/mobile-sticky-390.png`,animations:'disabled',caret:'hide'});
    const scroll=await page.evaluate(()=>scrollY),toggle=page.getByRole('button',{name:'Open navigation menu',exact:true});
    await toggle.tap();await page.getByRole('button',{name:'Close navigation menu',exact:true}).tap();assert.equal(await page.evaluate(()=>scrollY),scroll,'closing navigation must not jump back to the top');
    await toggle.tap();await page.locator('.mobile-menu-backdrop').tap({position:{x:388,y:400}});assert.equal(await page.evaluate(()=>scrollY),scroll);assert.equal(await page.locator('.sidebar').count(),0);
    await page.locator('.topbar .admin-link').tap();await page.locator('.login-card').waitFor();
   }
   mobile.push({...metrics,previousCardWidth:before.cardWidth,textClipping:false});
  }await context.close();
 }
 if(mode!=='baseline'){
  output.mobile=mobile;
  for(const width of [320,560,600,800]){
   const context=await contextFor(width,844,{isMobile:true,hasTouch:true}),page=await context.newPage();
   for(const tab of ['TV Shows','K-Dramas','Movies','Anime']){
    await ready(page,tab);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,`${tab} overflows at ${width}px`);await assertCardTextFits(page,`${tab}, ${width}px`);
   }
   await context.close();
  }
  output.allContentTypesFit=true;
  const withoutPosters=fixture.map((row,i)=>({...row,poster_url:'',mal_metadata_state:i<3?'pending':'failed'}));
  for(const width of [320,390,768]){
   const context=await contextFor(width,844,{isMobile:true,hasTouch:true},withoutPosters),page=await context.newPage();await ready(page);await assertCardTextFits(page,`missing posters, ${width}px`);
   const clipped=await page.locator('.poster-fallback').evaluateAll(elements=>elements.flatMap(element=>{
    const frame=element.getBoundingClientRect();
    return [...element.children].filter(child=>getComputedStyle(child).display!=='none').filter(child=>{const rect=child.getBoundingClientRect();return rect.top<frame.top-1||rect.bottom>frame.bottom+1||rect.left<frame.left-1||rect.right>frame.right+1;}).map(child=>child.textContent);
   }));
   assert.deepEqual(clipped,[],`placeholder content clips at ${width}px`);assert.equal(await page.locator('.card-title').first().innerText(),fixture[0].title,'full title remains below missing artwork');
   if(width===390)await page.screenshot({path:`${directory}/mobile-fallback-${width}.png`,fullPage:true,animations:'disabled',caret:'hide'});
   await context.close();
  }
  output.missingPostersFit=true;
  const modalContext=await contextFor(390,844,{isMobile:true,hasTouch:true}),modalPage=await modalContext.newPage();await ready(modalPage);await modalPage.locator('.surprise').tap();await modalPage.locator('.modal').waitFor();
  assert.equal(await modalPage.evaluate(()=>Boolean(document.elementFromPoint(20,20)?.closest('.modal-backdrop'))),true,'the sticky header must remain below the existing modal overlay');
  await modalPage.locator('.modal .close').tap();await modalContext.close();
  output.stickyHeader={viewportPinnedWhileScrolling:true,allMobileWidths:mobileWidths,drawerWorksWhileScrolled:true,adminLinkNavigates:true,modalStacking:true};
  const context=await contextFor(390,844,{isMobile:true,hasTouch:true}),page=await context.newPage();await ready(page);
  const toggle=page.locator('.mobile-menu-toggle');await toggle.click();
  const drawer=page.getByRole('dialog',{name:'Library navigation',exact:true});await drawer.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert.equal(await page.locator('.app-shell>main').evaluate(element=>element.inert),true);assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');
  await page.screenshot({path:`${directory}/mobile-drawer-390.png`,animations:'disabled',caret:'hide'});
  assert.equal(await drawer.evaluate(element=>getComputedStyle(element).animationName),'none','reduced motion disables the drawer animation');
  const close=drawer.getByRole('button',{name:'Close navigation menu',exact:true});await close.waitFor();assert.equal(await close.evaluate(element=>document.activeElement===element),true);
  await page.keyboard.press('Shift+Tab');assert.equal(await drawer.locator('.side-sections button').last().evaluate(element=>document.activeElement===element),true);await page.keyboard.press('Tab');assert.equal(await close.evaluate(element=>document.activeElement===element),true);
  await page.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await toggle.evaluate(element=>document.activeElement===element),true);assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
  await toggle.click();await page.locator('.mobile-menu-backdrop').click({position:{x:385,y:400}});assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.click();await drawer.getByRole('button',{name:/^Movies \(/}).click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await page.getByRole('tab',{name:/^Movies/}).getAttribute('aria-selected'),'true');
  await toggle.click();await drawer.locator('.side-sections').getByRole('button',{name:/^Liked/}).click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await page.locator('.filter-pills button.on').innerText(),'Liked');
  await page.evaluate(()=>scrollTo(0,0));await toggle.click();await close.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.click();await page.setViewportSize({width:1280,height:900});await page.waitForFunction(()=>!document.body.style.overflow&&!document.querySelector('.app-shell>main').inert);
  assert.equal(await page.locator('.sidebar').evaluate(element=>element.inert),false);assert.equal(await page.locator('.sidebar').getAttribute('role'),null);assert.equal(await toggle.isVisible(),false);
  await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>!document.querySelector('.sidebar'));assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await context.close();
  const landscape=await contextFor(667,320,{isMobile:true,hasTouch:true}),landscapePage=await landscape.newPage();await ready(landscapePage);await landscapePage.getByRole('button',{name:'Open navigation menu',exact:true}).click();
  assert.equal(await landscapePage.locator('.sidebar').evaluate(element=>element.scrollHeight>element.clientHeight),true);await landscapePage.locator('.side-sections button').last().scrollIntoViewIfNeeded();await landscapePage.locator('.side-sections button').last().click();await landscape.close();
  const motion=await contextFor(390,844,{isMobile:true,hasTouch:true,reducedMotion:'no-preference'}),motionPage=await motion.newPage();await ready(motionPage);
  assert.equal(await motionPage.locator('.sidebar').count(),0);
  await motionPage.getByRole('button',{name:'Open navigation menu',exact:true}).click();
  assert.equal(await motionPage.locator('.sidebar').evaluate(element=>getComputedStyle(element).animationDuration),'0.25s');
  await motionPage.waitForFunction(()=>getComputedStyle(document.querySelector('.sidebar')).transform==='matrix(1, 0, 0, 1, 0, 0)');
  await motionPage.getByRole('button',{name:'Close navigation menu',exact:true}).click();await motion.close();
  for(const width of [320,360,375,390,430,560,600,680,768,799,800]){
   const context=await contextFor(width,844,{isMobile:true,hasTouch:true}),page=await context.newPage();await ready(page);
   await page.addStyleTag({content:`@media(max-width:800px){
    .app-shell .sidebar{display:flex!important;position:static!important;visibility:visible;transform:none;width:224px!important;height:60px!important;z-index:5!important}
    .app-shell>main{margin-left:224px!important;width:calc(100% - 224px)!important}
    .mobile-menu-toggle,.mobile-menu-close{display:none!important}
   }`});
   const toggle=page.getByRole('button',{name:'Open navigation menu',exact:true});
   const fullWidth=async()=>assert.deepEqual(await page.locator('#library-content').evaluate(element=>{const rect=element.getBoundingClientRect();return {left:rect.left,width:rect.width};}),{left:0,width},`sidebar must never push content at ${width}px`);
   assert.equal(await page.locator('.sidebar').count(),0,'legacy CSS cannot reveal an unmounted sidebar');await fullWidth();
   const buttonBox=await toggle.boundingBox();assert.ok(buttonBox.x>=0&&buttonBox.x+buttonBox.width<=width,'hamburger must be visible at the left edge');
   await toggle.click();const drawer=page.getByRole('dialog',{name:'Library navigation',exact:true});await drawer.waitFor();await fullWidth();
   assert.equal(await drawer.evaluate(element=>getComputedStyle(element).position),'fixed','open navigation must overlay the page');
   assert.equal(await drawer.evaluate(element=>Math.round(element.getBoundingClientRect().height)),844,'legacy short sidebar must not win');
   await drawer.getByRole('button',{name:'Close navigation menu',exact:true}).click();assert.equal(await page.locator('.sidebar').count(),0);await fullWidth();
   await toggle.click();await page.locator('.mobile-menu-backdrop').click({position:{x:width-2,y:400}});assert.equal(await page.locator('.sidebar').count(),0);await fullWidth();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   await context.close();
  }
  output.navigation={closedSidebarUnmounted:true,lateLegacyStylesCannotRevealSidebar:true,fullWidthWithoutContentShift:true,slideAnimation:true,reducedMotion:true,focusTrap:true,escapeCloses:true,backdropCloses:true,closeButton:true,selectionCloses:true,bodyScrollRestored:true,resizeRestoresDesktop:true,shortLandscapeMenuScrolls:true};
  output.publishedTitles=await checkPublishedTitles({browser,base,directory,pixel});
  output.detailReranking=await checkDetailReranking({browser,base,directory,pixel});
  output.cardReranking=await checkCardReranking({browser,base,directory,pixel});
  output.cardEditorReveal=await checkCardEditorReveal({browser,base,directory,pixel});
  output.adminPublish=await checkAdminPublish({browser,base,directory,pixel});
  output.addedTitles=await checkAddedTitles({browser,base,directory,pixel});
  output.genres=await checkGenreFilters({browser,base,directory,pixel});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(externalWrites,[]);assert.deepEqual(focusWarnings,[]);
 if(fallback)assert.equal(fallbackResources.size,2,'the raw Pages path must load both snapshot files through the fallback loader');
 const report={PASS:true,mode,deployment:fallback ? 'branch-source fallback' : 'Vite build',...(baselineVersion?{baselineVersion}:{}),...output,pageErrors:errors,focusWarnings,productionWrites:externalWrites.length};
 writeFileSync(`${directory}/${fallback ? 'fallback' : 'build'}-${mode}-report.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}finally{await browser.close();if(fallbackServer)await new Promise(resolve=>fallbackServer.close(resolve));}
