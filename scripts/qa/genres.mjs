import assert from 'node:assert/strict';

// Public collection fixtures only; no real provider or production DB requests.
export async function checkGenreFilters({browser,base,directory,pixel}) {
  const types=[['TV Shows','TV Show','TV','TV vault'],['K-Dramas','K-Drama','Drama','Drama vault'],['Movies','Movie','Movie','Movie vault'],['Anime','Anime','Anime','Anime vault']];
  const samples=types.flatMap(([,type,short,exclusive],ti)=>['comedy','drama','action','unknown'].map((kind,index)=>({id:`91000000-0000-4000-8000-${String(ti*4+index+1).padStart(12,'0')}`,title:`Filter ${short} ${kind}`,type,category:['Favorite','Liked','Liked','Decent'][index],genre:[`Comedy · ${exclusive}${type==='Movie'?' · VeryLongUnbrokenGenreNameThatStillMustFitInsideOneScrollableTagWithoutMakingThePageOverflow':''}`,'Drama, Romance','Action · Thriller',''][index],poster_url:'https://example.com/genre-art.png',description:'A saved genre fixture.',release_year:'2024',tmdb_rating:type==='Anime'?null:8,mal_rating:type==='Anime'?8:null,mal_id:type==='Anime'?index+1:null,mal_score:null,watch_status:null,mal_metadata_state:type==='Anime'?'ready':null,created_at:'2026-12-04T00:00:00Z'})));
  const extras=Array.from({length:420},(_,index)=>({...samples[12],id:`92000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,title:`Unpaged anime ${String(index+1).padStart(3,'0')}`,category:['Favorite','Liked','Decent','Disliked'][Math.floor(index/105)],genre:index===419?'Hidden genre':'Adventure',mal_id:index+1000}));
  const state={rows:[...samples,...extras],holdReads:null},reads=[],errors=[],writes=[],contexts=[];
  let releaseReads;
  const origin=new URL(base).origin;
  async function open(width=1280,store=state) {
    const context=await browser.newContext({viewport:{width,height:900},isMobile:width<=800,hasTouch:width<=800,reducedMotion:'reduce'});contexts.push(context);
    await context.routeWebSocket('**',socket=>socket.close());
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method();
      const json=body=>route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
      if(url.origin===origin){
        if(url.pathname.endsWith('watchlist-config.json'))return json({supabaseUrl:'https://genre-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'});
        return route.continue();
      }
      if(url.hostname==='genre-test.supabase.co'&&method==='GET'){
        if(url.pathname==='/rest/v1/bundled_title_categories')return json([]);
        if(url.pathname==='/rest/v1/shows'){
          const fields=url.searchParams.get('select')||'*';reads.push({fields,id:url.searchParams.get('id')});
          if(store.holdReads)await store.holdReads;
          let rows=store.rows;
          const selected=url.searchParams.get('id');
          if(selected?.startsWith('in.(')){const ids=selected.slice(4,-1).split(',');rows=rows.filter(row=>ids.includes(row.id));}
          const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||500);rows=rows.slice(offset,offset+limit);
          if(fields!=='*')rows=rows.map(row=>Object.fromEntries(fields.split(',').map(key=>[key,row[key]])));
          return json(rows);
        }
      }
      if(['example.com','image.tmdb.org','s4.anilist.co'].includes(url.hostname))return route.fulfill({contentType:'image/png',body:pixel});
      if(url.hostname==='api.themoviedb.org')return json({results:[]});
      if(!['GET','OPTIONS'].includes(method))writes.push(`${method} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
    const page=await context.newPage();return {context,page};
  }
  const tags=page=>page.getByRole('group',{name:'Filter by genre',exact:true});
  const search=page=>page.getByRole('textbox',{name:'Search titles',exact:true});
  const names=page=>page.locator('.card-title-link').allTextContents();
  const allCategories=page=>page.locator('.filter-pills').getByRole('button',{name:/^All titles/});
  try {
    const {context,page}=await open();await page.goto(base);await tags(page).getByRole('button',{name:'TV vault',exact:true}).waitFor();await page.waitForLoadState('networkidle');
    assert.notEqual(await page.locator('.genre-filter').evaluate(element=>getComputedStyle(element).display),'none','feature scenarios must use the real visible genre row, not the legacy visual-comparison exclusion');
    const initialReads=reads.length;
    for(const [tab,,short,exclusive] of types){
      await page.getByRole('tab',{name:new RegExp(`^${tab}`)}).click();
      assert.equal(await tags(page).getByRole('button',{name:'All',exact:true}).getAttribute('aria-pressed'),'true','switching tabs resets genre choices');
      await search(page).fill(`Filter ${short}`);assert.equal((await names(page)).length,4);
      await tags(page).getByRole('button',{name:exclusive,exact:true}).waitFor();
      for(const [other,,,otherExclusive] of types)if(other!==tab)assert.equal(await tags(page).getByRole('button',{name:otherExclusive,exact:true}).count(),0,'genre choices belong to the current tab');
      const labels=await tags(page).locator('button').allTextContents();assert.equal(new Set(labels.map(label=>label.toLowerCase())).size,labels.length);
      await tags(page).getByRole('button',{name:'Comedy',exact:true}).click();assert.deepEqual(await names(page),[`Filter ${short} comedy`]);
      await tags(page).getByRole('button',{name:'Drama',exact:true}).click();assert.deepEqual(new Set(await names(page)),new Set([`Filter ${short} comedy`,`Filter ${short} drama`]));
      await page.locator('.filter-pills').getByRole('button',{name:'Liked',exact:true}).click();assert.deepEqual(await names(page),[`Filter ${short} drama`]);
      if(tab==='TV Shows')await page.locator('#collection').screenshot({path:`${directory}/genres-desktop.png`,animations:'disabled',caret:'hide'});
      await search(page).fill(`Filter ${short} action`);await page.getByRole('heading',{name:'No titles found',exact:true}).waitFor();
      await tags(page).getByRole('button',{name:'All',exact:true}).click();assert.deepEqual(await names(page),[`Filter ${short} action`]);
      assert.equal(await search(page).inputValue(),`Filter ${short} action`);assert.equal(await page.locator('.filter-pills').getByRole('button',{name:'Liked',exact:true}).getAttribute('class'),'on','All genres must leave the category filter in place');
      await allCategories(page).click();await search(page).fill(`Filter ${short}`);
      const romance=tags(page).getByRole('button',{name:'Romance',exact:true});await romance.focus();await romance.press('Space');assert.deepEqual(await names(page),[`Filter ${short} drama`]);
      assert.equal(await romance.evaluate(element=>element===document.activeElement),true);await romance.press('Enter');assert.equal((await names(page)).length,4);
    }
    assert.equal(reads.length,initialReads,'genre/category/search changes must filter locally without extra DB requests');
    await search(page).fill('');await page.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    assert.equal(await page.getByRole('link',{name:extras[419].title,exact:true}).count(),0);
    await tags(page).getByRole('button',{name:'Hidden genre',exact:true}).click();await page.getByRole('link',{name:extras[419].title,exact:true}).waitFor();assert.equal((await names(page)).length,1,'genre filtering must reach the unmounted final Anime title');
    await tags(page).getByRole('button',{name:'All',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    await tags(page).getByRole('button',{name:'Hidden genre',exact:true}).click();
    const beforeChange=reads.length;state.rows=state.rows.map(row=>row.id===extras[419].id?{...row,genre:'Neo Solarpunk'}:row);
    await page.evaluate(()=>dispatchEvent(new Event('focus')));await tags(page).getByRole('button',{name:'Neo Solarpunk',exact:true}).waitFor();
    assert.equal(await tags(page).getByRole('button',{name:'Hidden genre',exact:true}).count(),0);assert.equal(await tags(page).getByRole('button',{name:'All',exact:true}).getAttribute('aria-pressed'),'true','removing the last selected genre cannot leave an invisible filter');
    await page.waitForLoadState('networkidle');const changedReads=reads.slice(beforeChange);
    assert.equal(changedReads.filter(request=>request.fields==='*').length,1);assert.ok(changedReads.find(request=>request.fields==='*')?.id?.startsWith('in.('),'genre revalidation fetches only changed UUIDs');

    state.holdReads=new Promise(resolve=>{releaseReads=resolve;});const warm=await context.newPage();await warm.goto(`${base}?tab=Anime`);
    await tags(warm).getByRole('button',{name:'Neo Solarpunk',exact:true}).waitFor();assert.equal(await warm.locator('.card').count(),30,'cached data including timestamps must still render genres/cards before HTTP finishes');
    state.holdReads=null;releaseReads();await warm.waitForLoadState('networkidle');await warm.close();

    const mobile=await open(390);await mobile.page.goto(`${base}?tab=Movies`);await tags(mobile.page).getByRole('button',{name:'Movie vault',exact:true}).waitFor();
    for(const width of [320,360,375,390,430,560,600,680,768,800]){
      await mobile.page.setViewportSize({width,height:900});await tags(mobile.page).getByRole('button',{name:'All',exact:true}).click();
      assert.equal(await mobile.page.evaluate(()=>document.documentElement.scrollWidth),width,`genre row must not overflow the page at ${width}px`);
      const row=tags(mobile.page),style=await row.evaluate(element=>({overflow:getComputedStyle(element).overflowX,wrap:getComputedStyle(element).flexWrap}));
      assert.deepEqual(style,{overflow:'auto',wrap:'nowrap'});
      const button=await row.locator('button').first().boundingBox();assert.ok(button.height>=44);
      await row.evaluate(element=>{element.scrollLeft=element.scrollWidth;});const last=row.locator('button').last();await last.click();assert.equal(await last.getAttribute('aria-pressed'),'true');
      const box=await row.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width);
      if(width===390){await mobile.page.locator('.genre-filter').scrollIntoViewIfNeeded();await mobile.page.screenshot({path:`${directory}/genres-mobile.png`,animations:'disabled',caret:'hide'});}
    }
    const empty=await open(390,{rows:state.rows.filter(row=>row.type!=='Anime'),holdReads:null});await empty.page.goto(`${base}?tab=Anime`);
    await empty.page.getByText('No genres available yet',{exact:true}).waitFor();await empty.page.getByRole('heading',{name:'Your anime collection starts here',exact:true}).waitFor();
    assert.equal(await tags(empty.page).getByRole('button',{name:'All',exact:true}).getAttribute('aria-pressed'),'true');
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    return {dynamicGenresFromActualTitles:true,perTabOptions:true,multipleGenresMatchAny:true,categoryAndSearchCompose:true,allClearsOnlyGenres:true,keyboardAndFocus:true,noFilterNetworkRequests:true,unmountedAnimeIncluded:true,animeBatchResetPreserved:true,genreOnlyChangesRevalidated:true,removedSelectionsPruned:true,cachedGenresBeforeNetwork:true,tenMobileWidthsFit:true,horizontallyScrollableTouchTargets:true,missingGenresAndEmptyTabSafe:true,productionWrites:0};
  } finally {
    state.holdReads=null;releaseReads?.();for(const context of contexts)await context.close();
  }
}
