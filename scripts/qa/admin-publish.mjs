import assert from 'node:assert/strict';

// All sessions, metadata and inserts are local fixtures. Never publish a real
// show just to test resetting the add-title form.
export async function checkAdminPublish({browser,base,directory,pixel}) {
  const origin=new URL(base).origin,errors=[],unexpectedWrites=[],contexts=[];
  const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'test-admin@example.com'};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires=Math.floor(Date.now()/1000)+86400;
  const token=`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:user.id,role:'authenticated',aud:'authenticated',exp:expires})}.local-test-signature`;
  const session={access_token:token,refresh_token:'local-test-refresh',token_type:'bearer',expires_in:86400,expires_at:expires,user};
  const anime={id:303,idMal:405,type:'ANIME',format:'TV',title:{english:'Imported anime',romaji:'Imported anime'},startDate:{year:1998},description:'AniList description.',genres:['Adventure'],coverImage:{large:'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/fixture.jpg'}};
  const movie={id:101,title:'Imported movie',media_type:'movie',release_date:'2001-01-01',poster_path:'/fixture.jpg'};
  const drama={id:202,name:'Imported drama',media_type:'tv',first_air_date:'2024-01-01',origin_country:['KR'],poster_path:'/drama.jpg'};
  const defaults={title:'',type:'TV Shows',group:'Favorites',year:'',description:'',genre:'',rating:'',poster:'',note:'',malId:'',malScore:'',watchStatus:''};
  const stores=[];
  const hold=(store,key)=>{let release;store[key]=new Promise(resolve=>{release=resolve;});const done=()=>{store[key]=null;release();};store.releases.push(done);return done;};
  async function open(width=1280) {
    const context=await browser.newContext({viewport:{width,height:900},isMobile:width<=800,hasTouch:width<=800,reducedMotion:'reduce'});contexts.push(context);
    const store={rows:[],writes:[],failure:null,holdWrite:null,holdSearch:null,holdDetails:null,releases:[],searchRequests:0};stores.push(store);
    await context.addInitScript(({origin,session})=>{if(location.origin===origin)localStorage.setItem('sb-mobile-test-auth-token',JSON.stringify(session));},{origin,session});
    await context.routeWebSocket('**',socket=>socket.close());
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method();
      const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(url.origin===origin){
        if(url.pathname.endsWith('watchlist-config.json'))return json({supabaseUrl:'https://mobile-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'});
        return route.continue();
      }
      if(url.hostname==='mobile-test.supabase.co'){
        if(url.pathname==='/auth/v1/user'&&method==='GET')return json(user);
        if(url.pathname==='/rest/v1/watchlist_admins'&&method==='GET')return json([{user_id:user.id}]);
        if(url.pathname==='/rest/v1/shows'){
          if(method==='GET'){
            const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||500);
            return json(store.rows.slice(offset,offset+limit));
          }
          if(method==='POST'){
            const body=request.postDataJSON();
            assert.equal(url.searchParams.has('on_conflict'),false,'manual publication must insert, not upsert a previous title');
            assert.equal(Object.hasOwn(body,'id'),false,'a new entry must not reuse a previous UUID/provider identity');
            assert.doesNotMatch(request.headers().prefer||'',/resolution=merge-duplicates/);
            store.writes.push(structuredClone(body));
            if(store.holdWrite)await store.holdWrite;
            if(store.failure==='denied')return json({code:'42501',message:'Local fixture denied publication'},403);
            if(store.failure==='empty')return json(null);
            const id=`80000000-0000-4000-8000-${String(store.rows.length+1).padStart(12,'0')}`;
            store.rows.push({id,...body,created_at:'2026-12-04T00:00:00Z'});
            return json({id},201);
          }
        }
      }
      if(url.hostname==='api.themoviedb.org'){
        if(url.pathname.endsWith('/search/multi')){
          store.searchRequests++;if(store.holdSearch)await store.holdSearch;
          if(url.searchParams.get('query')==='broken lookup')return json({},429);
          return json({results:[movie,drama]});
        }
        if(store.holdDetails)await store.holdDetails;
        const selected=url.pathname.endsWith('/tv/202')?drama:movie;
        return json({...selected,overview:'TMDB description.',genres:[{name:'Drama'}],vote_count:10,vote_average:8.2,images:{posters:[]}});
      }
      if(url.hostname==='graphql.anilist.co'&&method==='POST'){
        const {variables}=request.postDataJSON();
        if(variables.search){store.searchRequests++;if(store.holdSearch)await store.holdSearch;return json({data:{Page:{pageInfo:{hasNextPage:false},media:[anime]}}});}
        if(store.holdDetails)await store.holdDetails;
        return json({data:{Media:anime}});
      }
      if(['example.com','image.tmdb.org','s4.anilist.co'].includes(url.hostname))return route.fulfill({contentType:'image/png',body:pixel});
      if(!['GET','OPTIONS'].includes(method))unexpectedWrites.push(`${method} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`${base}?page=admin`);await page.locator('.details-panel').waitFor();
    await page.getByRole('region',{name:'Your published titles',exact:true}).getByText('No published titles yet. Find one above to add it.',{exact:true}).waitFor();
    return {context,page,store};
  }
  const panel=page=>page.locator('.details-panel');
  const title=page=>panel(page).locator('input[required]');
  const lookup=page=>page.locator('.lookup-panel input[type=search]');
  const publish=page=>page.getByRole('button',{name:/^Publish to site/});
  const success=(page,value)=>page.locator('.publish-confirmation').getByText(`${value.title.trim()} has been added to ${value.type} → ${value.group}.`,{exact:true});
  async function fill(page,value) {
    await panel(page).getByLabel(/^Content type/).selectOption(value.type);
    for(const [key,label] of [['title',/^Title/],['year','Release year'],['description','Description'],['genre','Genre'],['rating',/community rating/],['poster','Poster image URL'],['note',/^Personal note/]])if(value[key]!=null)await panel(page).getByLabel(label).fill(value[key]);
    if(value.type==='Anime'){
      if(value.malId!=null)await panel(page).getByLabel(/^MAL anime ID/).fill(value.malId);
      if(value.malScore!=null)await panel(page).getByLabel(/^My MAL score/).fill(value.malScore);
      if(value.watchStatus!=null)await panel(page).getByLabel(/^My watch status/).selectOption(value.watchStatus);
    }
    await panel(page).locator('select[name=group]').selectOption(value.group);
  }
  async function values(page) {
    return panel(page).evaluate(element=>{
      const fields=[...element.querySelectorAll('input,select,textarea')];
      const value=prefix=>fields.find(input=>(input.labels?.[0]?.textContent.trim()||'').startsWith(prefix))?.value||'';
      return {title:value('Title'),type:value('Content type'),group:element.querySelector('[name=group]').value,year:value('Release year'),description:value('Description'),genre:value('Genre'),rating:value('TMDB community rating')||value('MAL community rating'),poster:value('Poster image URL'),note:value('Personal note'),malId:value('MAL anime ID'),malScore:value('My MAL score'),watchStatus:value('My watch status')};
    });
  }
  async function cleared(page) {
    assert.deepEqual(await values(page),defaults,'every entry field must reset to a fresh default, including optional personal/provider fields');
    assert.equal(await lookup(page).inputValue(),'');assert.equal(await page.locator('.search-results').count(),0);
    assert.equal(await page.locator('.lookup-panel .admin-alert.error,.lookup-panel .spin').count(),0,'clear stale results, errors and loading state');
    assert.equal(await page.getByRole('button',{name:'Movies & TV · TMDB',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await publish(page).isEnabled(),true);assert.equal(await title(page).isEnabled(),true);
    assert.equal(await page.locator('.admin-preview h3').textContent(),'Your next story');assert.equal(await page.locator('.preview-poster img').count(),0);
  }
  try {
    const {page,store}=await open();
    const timeOrigin=await page.evaluate(()=>performance.timeOrigin);
    const first={title:'  First movie  ',type:'Movies',group:'Disliked',year:'2001',description:'First description.',genre:'Mystery',rating:'7.3',poster:'https://example.com/first.jpg',note:'First note.'};
    await fill(page,first);await lookup(page).fill('movie');await page.locator('.search-results button').first().waitFor();
    const release=hold(store,'holdWrite');
    await publish(page).click();await page.waitForFunction(()=>document.querySelector('.save-row button')?.textContent.includes('Publishing'));
    await page.waitForTimeout(100);assert.equal(store.writes.length,1);assert.equal((await values(page)).title,first.title,'do not clear before Supabase confirms');
    await page.locator('form').filter({has:panel(page)}).evaluate(form=>form.dispatchEvent(new SubmitEvent('submit',{bubbles:true,cancelable:true})));
    await page.waitForTimeout(150);assert.equal(store.writes.length,1,'rapid/repeated submit events must not publish the previous draft twice');
    release();await success(page,first).waitFor();await cleared(page);
    const detailUrl=new URL(await page.locator('.publish-confirmation a').last().getAttribute('href'),base);
    assert.equal(detailUrl.searchParams.get('id'),'80000000-0000-4000-8000-000000000001');
    assert.equal(detailUrl.searchParams.get('page'),'title');
    const recent=page.getByRole('region',{name:'Recently Added',exact:true});
    await recent.getByRole('link',{name:first.title.trim(),exact:true}).waitFor();
    const firstSaved=structuredClone(store.rows[0]);

    // A selected metadata request owns the form until it finishes. A queued
    // submit cannot race it, publish old data, then refill a reset draft later.
    await title(page).fill('Temporary draft');
    await page.getByRole('button',{name:'Anime · AniList',exact:true}).click();await lookup(page).fill('imported anime');
    await page.locator('.search-results button').first().waitFor();
    const releaseDetails=hold(store,'holdDetails');
    await page.evaluate(()=>{
      document.querySelector('.search-results button').click();
      document.querySelector('.details-panel').closest('form').dispatchEvent(new SubmitEvent('submit',{bubbles:true,cancelable:true}));
    });
    await page.waitForTimeout(150);assert.equal(store.writes.length,1,'a late detail import must not race publishing');
    releaseDetails();await page.getByText('Details imported from AniList. Review and edit anything before publishing.',{exact:true}).waitFor();
    assert.equal(await title(page).inputValue(),anime.title.english);
    const second={title:anime.title.english,type:'Anime',group:'Liked',malId:'405',malScore:'8',watchStatus:'Completed',note:'Anime note.'};
    await fill(page,second);await publish(page).click();await success(page,second).waitFor();await cleared(page);
    await panel(page).getByLabel(/^Content type/).selectOption('Anime');
    for(const label of [/^MAL anime ID/,/^My MAL score/,/^My watch status/])assert.equal(await panel(page).getByLabel(label).inputValue(),'','hidden anime identity/personal fields must be gone as well');
    await panel(page).getByLabel(/^Content type/).selectOption('TV Shows');

    await lookup(page).fill('imported drama');await page.locator('.search-results button').filter({hasText:drama.name}).click();
    await page.getByText('Details imported from TMDB. Review and edit anything before publishing.',{exact:true}).waitFor();
    const third={title:drama.name,type:'K-Dramas',group:'Decent'};
    assert.equal((await values(page)).type,'K-Dramas');await panel(page).locator('select[name=group]').selectOption(third.group);
    await publish(page).click();await success(page,third).waitFor();await cleared(page);

    // Reset must synchronously invalidate a search that resolves after saving,
    // without erasing what the admin starts typing for the next entry.
    const releaseSearch=hold(store,'holdSearch');
    const started=page.waitForRequest(request=>request.url().includes('/search/multi')&&new URL(request.url()).searchParams.get('query')==='late search');
    await lookup(page).fill('late search');await started;
    const fourth={title:'New TV story',type:'TV Shows',group:'Favorites'};
    await title(page).fill(fourth.title);await publish(page).click();await success(page,fourth).waitFor();await cleared(page);
    await title(page).fill('A brand new unsaved draft');releaseSearch();await page.waitForTimeout(200);
    assert.equal(await title(page).inputValue(),'A brand new unsaved draft');assert.equal(await page.locator('.search-results').count(),0);await success(page,fourth).waitFor();
    await title(page).fill('');await cleared(page);
    assert.equal(store.rows[3].description,'');assert.equal(store.rows[3].poster_url,'');assert.equal(store.rows[3].tmdb_rating,null);
    assert.equal(store.rows[3].mal_id,undefined,'a new TV story must not inherit the preceding anime identity');
    assert.deepEqual(store.rows[0],firstSaved,'later publishes must never replace the first saved row');
    assert.equal(new Set(store.rows.map(row=>row.id)).size,4);assert.equal(store.rows.length,4);
    assert.equal(await recent.locator('.collection-info a').first().textContent(),fourth.title,'a successful publish must immediately become the newest addition');

    const failed={title:'Keep my draft',type:'Movies',group:'Liked',year:'2025',description:'Do not lose this.',genre:'Comedy',rating:'9.1',poster:'https://example.com/draft.jpg',note:'Retry note.'};
    await fill(page,failed);await lookup(page).fill('broken lookup');await page.locator('.lookup-panel .admin-alert.error').waitFor();
    const beforeFailure=await values(page);
    for(const failure of ['denied','empty']){
      store.failure=failure;await publish(page).click();await panel(page).getByRole('alert').waitFor();
      assert.deepEqual(await values(page),beforeFailure,'failed/unconfirmed saves must keep the complete draft');
      assert.equal(await lookup(page).inputValue(),'broken lookup');assert.equal(await page.locator('.publish-confirmation').count(),0);assert.equal(store.rows.length,4);
    }
    store.failure=null;await publish(page).click();await success(page,failed).waitFor();await cleared(page);
    assert.equal(await page.evaluate(()=>performance.timeOrigin),timeOrigin,'publishing/resetting must not refresh or navigate');
    await page.screenshot({path:`${directory}/admin-publish-reset.png`,fullPage:false,animations:'disabled',caret:'hide'});

    const mobile=await open(390);
    const mobileEntry={title:'A mobile entry',type:'Movies',group:'Decent',description:'Touch-friendly publication.'};
    await fill(mobile.page,mobileEntry);await publish(mobile.page).click();await success(mobile.page,mobileEntry).waitFor();await cleared(mobile.page);
    assert.equal(await mobile.page.evaluate(()=>document.documentElement.scrollWidth),390);
    await title(mobile.page).fill('The next mobile entry');assert.equal(await title(mobile.page).isEnabled(),true);
    assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
    return {allFieldsReset:true,defaultTypeCategoryAndProvider:true,searchResultsErrorsAndLoadingCleared:true,submittedTitleConfirmationPreserved:true,consecutiveDistinctInsertOnlyTitles:true,previousRowsUnchanged:true,lateMetadataCannotRefillDraft:true,duplicateAndLookupSubmitProtected:true,failedAndUnconfirmedDraftsPreserved:true,allFourContentTypes:true,animePersonalAndIdentityFieldsCleared:true,noPageRefresh:true,mobileReadyForNextEntry:true,productionWrites:0};
  } finally {
    for(const store of stores)for(const release of store.releases)release();
    for(const context of contexts)await context.close();
  }
}
