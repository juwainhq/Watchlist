import assert from 'node:assert/strict';

export async function checkPerformance({browser,base,directory,pixel}) {
  const fixture=Array.from({length:420},(_,index)=>({id:`40000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,title:`Anime story ${String(index+1).padStart(3,'0')}`,type:'Anime',category:['Favorite','Liked','Decent','Disliked'][Math.floor(index/105)],poster_url:`https://example.com/performance-${index+1}.png`,description:'A full saved synopsis that should not be re-downloaded on warm visits.',genre:'Adventure · Drama',release_year:'2024',note:'A public personal note.',tmdb_rating:null,mal_rating:8.5,mal_id:index+1,mal_score:9,watch_status:'Completed',mal_metadata_state:'ready',created_at:'2026-12-04T00:00:00Z'}));
  const requests=[],images=[],scripts=[],errors=[],writes=[];
  let imageStarted;const firstImage=new Promise(resolve=>{imageStarted=resolve;});
  const state={rows:fixture.slice(),holdImages:null,holdReads:null,failReads:false};
  async function contextFor(width=1280,{blockedStorage=false}={}) {
    const context=await browser.newContext({viewport:{width,height:900},isMobile:width<=800,hasTouch:width<=800,reducedMotion:'reduce'});
    if(blockedStorage)await context.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage disabled','SecurityError');}}));
    await context.routeWebSocket('**',socket=>socket.close());
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin===new URL(base).origin){
        if(url.pathname.endsWith('watchlist-config.json'))return route.fulfill({json:{supabaseUrl:'https://performance-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'}});
        if(url.pathname.endsWith('.js'))scripts.push(url.pathname);
        return route.continue();
      }
      if(url.hostname==='performance-test.supabase.co'){
        assert.equal(request.method(),'GET');
        if(url.pathname==='/rest/v1/bundled_title_categories')return route.fulfill({json:[]});
        if(url.pathname==='/rest/v1/shows'){
          const fields=url.searchParams.get('select')||'*';requests.push({fields,id:url.searchParams.get('id')});
          if(state.failReads)return route.fulfill({status:503,json:{code:'503',message:'Simulated offline connection'}});
          if(state.holdReads)await state.holdReads;
          let rows=state.rows;
          const selected=url.searchParams.get('id');
          if(selected?.startsWith('eq.'))rows=rows.filter(row=>row.id===selected.slice(3));
          if(selected?.startsWith('in.(')){const ids=selected.slice(4,-1).split(',');rows=rows.filter(row=>ids.includes(row.id));}
          const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||1000);
          rows=rows.slice(offset,offset+limit);
          if(fields!=='*')rows=rows.map(row=>Object.fromEntries(fields.split(',').map(key=>[key,row[key]])));
          return route.fulfill({json:rows});
        }
      }
      if(url.hostname==='example.com'){
        images.push(url.pathname);imageStarted();if(state.holdImages)await state.holdImages;
        return route.fulfill({contentType:'image/png',body:pixel});
      }
      if(url.hostname==='api.themoviedb.org')return route.fulfill({json:{results:[]}});
      if(url.hostname==='image.tmdb.org')return route.fulfill({contentType:'image/png',body:pixel});
      if(!['GET','OPTIONS'].includes(request.method()))writes.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
    return context;
  }
  const contexts=[];
  try{
    const context=await contextFor();contexts.push(context);
    let releaseImages;state.holdImages=new Promise(resolve=>{releaseImages=resolve;});
    const page=await context.newPage();await page.goto(`${base}?tab=Anime`);
    await page.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    const frame=page.locator('.poster-wrap').first(),initialBox=await frame.boundingBox();
    const initialPosterRequests=images.length;
    // The requested genre row can put the first grid just below this fixture's
    // 900px fold. Those posters MUST stay deferred; reveal only the first row
    // before checking skeletons/images rather than assuming the old position.
    if(initialBox.y>=900){
      assert.equal(initialPosterRequests,0,'posters below the fold must not request artwork');
      await frame.evaluate(element=>scrollTo({top:scrollY+element.getBoundingClientRect().top-innerHeight+80,behavior:'instant'}));
    }
    await page.locator('.poster-image').first().waitFor();await firstImage;
    assert.equal(await page.locator('.tabs [aria-selected=true]').textContent(),'Anime420');
    const before=await frame.boundingBox();
    assert.equal(await frame.locator('.poster-skeleton').count(),1);
    assert.equal(await frame.locator('.poster-skeleton').evaluate(element=>getComputedStyle(element).backgroundColor),'rgb(48, 50, 49)');
    assert.equal(await frame.locator('img').getAttribute('loading'),'lazy');
    assert.ok(images.length>0&&images.length<=12,`only visible posters should be requested, got ${images.length}`);
    assert.equal(images.some(path=>path.endsWith('-30.png')),false,'an offscreen poster must not download');
    const coldPosterRequests=images.length,coldFullReads=requests.filter(request=>request.fields==='*').length;
    assert.equal(coldFullReads,1,'420 saved rows should need one 500-row read, not five round trips');
    assert.equal(scripts.some(path=>/\/(Admin|Detail)-/.test(path)),false,'public pages must not download the admin/XML or detail route');
    await page.screenshot({path:`${directory}/poster-skeleton.png`,animations:'disabled',caret:'hide'});
    state.holdImages=null;releaseImages();await frame.locator('img[data-loaded=true]').waitFor();
    const after=await frame.boundingBox();assert.equal(after.width,before.width);assert.equal(after.height,before.height);
    assert.equal(await frame.locator('.poster-skeleton').count(),0);

    const search=page.getByRole('textbox',{name:'Search titles',exact:true});
    await search.fill('Anime story 420');await page.getByRole('link',{name:'Anime story 420',exact:true}).waitFor();assert.equal(await page.locator('.card').count(),1,'search must include unloaded cards');
    await search.fill('');await page.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    const pills=page.locator('.filter-pills');await pills.getByRole('button',{name:'Liked',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.card').length===30);assert.equal(await page.locator('.group').count(),1);assert.equal(await page.locator('#section-liked h3 > span').textContent(),'105');
    await pills.getByRole('button',{name:/^All titles/}).click();await page.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    await page.evaluate(()=>{window.originalRandom=Math.random;Math.random=()=>.999999;});await page.locator('.surprise').click();await page.locator('.modal').waitFor();
    assert.equal(await page.locator('.modal h3').textContent(),fixture[314].title,'random picks must include the whole eligible collection, not just the first batch');
    await page.locator('.modal .close').click();await page.evaluate(()=>{Math.random=window.originalRandom;});
    let previous=30,batches=0;
    while(previous<420){
      await page.locator('.anime-load-more').first().evaluate(element=>scrollTo({top:element.getBoundingClientRect().top+scrollY-innerHeight+100,behavior:'instant'}));
      await page.waitForFunction(count=>document.querySelectorAll('.card').length>count,previous);
      const count=await page.locator('.card').count();assert.ok(count-previous<=30,`each scroll must add at most 30, got ${count-previous}`);previous=count;batches++;
    }
    const titles=await page.locator('.card-title-link').allTextContents();assert.equal(titles.length,420);assert.equal(new Set(titles).size,420);assert.equal(await page.locator('.anime-load-more').count(),0);
    assert.ok(images.some(path=>path.endsWith('-30.png')),'scrolling should eventually request formerly offscreen artwork');

    const start=requests.length;let releaseReads;state.holdReads=new Promise(resolve=>{releaseReads=resolve;});
    const warm=await context.newPage();await warm.goto(`${base}?tab=Anime`);await warm.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    assert.equal(requests.slice(start).filter(request=>request.fields==='*').length,0,'cached first paint must not download the whole collection');
    state.holdReads=null;releaseReads();await warm.waitForLoadState('networkidle');
    const warmReads=requests.slice(start);assert.ok(warmReads.length>0);assert.ok(warmReads.every(request=>request.fields!=='*'&&!request.fields.includes('description')&&!request.fields.includes('note')));
    state.failReads=true;
    const offline=await context.newPage();await offline.goto(`${base}?tab=Anime`);await offline.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    await offline.getByText(/Connection unavailable. Showing cached saved titles/).waitFor();
    state.failReads=false;await offline.evaluate(()=>dispatchEvent(new Event('focus')));await offline.waitForFunction(()=>document.querySelector('.collection-warning')===null);await offline.close();
    const deep=await context.newPage();await deep.goto(`${base}?tab=Anime#section-disliked`);
    await deep.waitForFunction(()=>document.querySelectorAll('#section-disliked .card').length===30);
    assert.equal(await deep.locator('.card').count(),30,'deep links must not mount hundreds of earlier cards');
    assert.ok((await deep.locator('#section-disliked').boundingBox()).y<120);
    const sourceId=fixture[0].id;state.rows=state.rows.map(row=>row.id===sourceId?{...row,category:'Disliked'}:row).filter(row=>row.id!==fixture[1].id);
    const changed=await context.newPage();await changed.goto(`${base}?tab=Anime#section-disliked`);
    await changed.waitForFunction(()=>document.querySelector('.tabs [aria-selected=true]')?.textContent==='Anime419');
    await changed.getByRole('link',{name:fixture[0].title,exact:true}).waitFor();
    assert.equal(await changed.locator('#section-favorites .card-title-link').getByText(fixture[0].title,{exact:true}).count(),0);
    assert.equal(requests.slice(start).filter(request=>request.fields==='*').length,0,'a rank change or deletion needs only the lightweight index');

    const mobileContext=await contextFor(390);contexts.push(mobileContext);const mobile=await mobileContext.newPage();await mobile.goto(`${base}?tab=Anime`);
    await mobile.waitForFunction(()=>document.querySelectorAll('.card').length===30);assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
    assert.equal(await mobile.locator('.poster-grid').first().evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').length),2);
    const blocked=await contextFor(390,{blockedStorage:true});contexts.push(blocked);const noStorage=await blocked.newPage();await noStorage.goto(`${base}?tab=Anime`);await noStorage.waitForFunction(()=>document.querySelectorAll('.card').length===30);
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    return {fixtureTitles:420,initialCards:30,scrollBatchSize:30,additionalBatches:batches,allTitlesReachable:true,coldPosterRequests:initialPosterRequests,firstVisiblePosterRequests:coldPosterRequests,postersBelowFoldStayDeferred:true,coldFullCollectionRequests:coldFullReads,warmFullCollectionRequests:0,warmLightIndexRequests:warmReads.length,cachedFirstPaintBeforeNetwork:true,cachedDataSurvivesOutageAndRecovers:true,greySkeletonWithoutLayoutShift:true,searchAndFiltersIncludeUnloaded:true,surpriseUsesWholeCollection:true,deepLinksStartAtTargetWith30Cards:true,categoryAndDeletionCacheRevalidation:true,adminAndDetailChunksDeferred:true,mobileLayoutUnchanged:true,blockedStorageWorks:true,productionWrites:0};
  }finally{for(const context of contexts)await context.close();}
}
