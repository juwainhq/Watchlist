import assert from 'node:assert/strict';

// Read-only search checks plus explicitly exercised local publish/delete
// fixtures. Auth, providers and every database response stay mocked.
export async function checkAddedTitles({browser,base,directory,pixel}) {
  const origin=new URL(base).origin,contexts=[],stores=[],errors=[],unexpectedWrites=[];
  const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'test-admin@example.com'};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url'),expires=Math.floor(Date.now()/1000)+86400;
  const session={access_token:`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:user.id,role:'authenticated',aud:'authenticated',exp:expires})}.local-test-signature`,refresh_token:'local-test-refresh',token_type:'bearer',expires_in:86400,expires_at:expires,user};
  const movie=(id,title,year)=>({id,title,media_type:'movie',release_date:`${year}-01-01`,poster_path:'/fixture.jpg'});
  const tv=(id,name,year,extra={})=>({id,name,media_type:'tv',first_air_date:`${year}-01-01`,poster_path:'/fixture.jpg',...extra});
  const tmdb=[movie(101,'The Familiar Story',2000),movie(102,'The Familiar Story',2025),tv(103,'The Familiar Story',2000),tv(104,'Existing Series',2006),tv(105,'English Drama',2024,{original_name:'눈물의 여왕',origin_country:['KR']}),movie(106,'Psych',2006),movie(107,'Novel Story',2026)];
  const anime=(id,idMal,english,romaji,year=1998)=>({id,idMal,type:'ANIME',format:'TV',title:{english,romaji},startDate:{year},description:'Keep provider details selectable.',genres:['Drama'],coverImage:{large:'https://s4.anilist.co/fixture.jpg'}});
  const anilist=[anime(601,91,'Renamed Import','Different display title'),anime(602,92,'Same Anime Title','Same Anime Title'),anime(603,null,'Alias Anime','Romaji Title',2010),anime(91,1234,'Native ID is not a MAL ID','Native ID is not a MAL ID')];
  const row=(number,title,type,category,release_year,extra={})=>({id:`95000000-0000-4000-8000-${String(number).padStart(12,'0')}`,title,type,category,release_year,genre:'Drama',description:'Keep this saved description.',note:'Keep this saved note.',poster_url:'https://example.com/fixture.jpg',created_at:'2026-12-04T00:00:00Z',...extra});
  const fixtures=[row(1,'THE FAMILIAR STORY!','Movie','Favorite','2000'),row(2,'existing series','TV Show','Liked','2006'),row(3,'눈물의 여왕','K-Drama','Decent','2024'),row(4,'XML import name','Anime','Disliked','',{mal_id:91,mal_metadata_state:'ready'}),row(5,'Same Anime Title','Anime','Favorite','1998',{mal_id:93,mal_metadata_state:'ready'}),row(6,'Romaji Title','Anime','Favorite','2010',{mal_id:null,mal_metadata_state:'ready'})];
  function hold(store){let release;store.holdRead=new Promise(resolve=>{release=resolve;});store.release=()=>{store.holdRead=null;release();};}
  async function open({width=1280,paged=false,loading=false,fail=false,signedIn=true,admin=true}={}) {
    const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<=800,hasTouch:width<=800,reducedMotion:'reduce'});contexts.push(context);
    const filler=paged?Array.from({length:500},(_,index)=>row(index+1000,`Other saved movie ${index}`,'Movie','Liked','2024')):[];
    const store={rows:[...filler,...structuredClone(fixtures)],readRequests:[],providerRequests:0,writes:[],holdRead:null,release:null,fail};stores.push(store);if(loading)hold(store);
    if(signedIn)await context.addInitScript(({origin,session})=>{if(location.origin===origin)localStorage.setItem('sb-added-test-auth-token',JSON.stringify(session));},{origin,session});
    await context.routeWebSocket('**',socket=>socket.close());
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method();
      const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(url.origin===origin){if(url.pathname.endsWith('watchlist-config.json'))return json({supabaseUrl:'https://added-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'});return route.continue();}
      if(url.hostname==='added-test.supabase.co'){
        if(url.pathname==='/auth/v1/user'&&method==='GET')return json(user);
        if(url.pathname==='/rest/v1/watchlist_admins'&&method==='GET')return json(admin?[{user_id:user.id}]:[]);
        if(url.pathname==='/rest/v1/shows'){
          if(method==='GET'){
            store.readRequests.push(url.search);if(store.holdRead)await store.holdRead;
            if(store.fail)return json({message:'Local collection check unavailable',code:'42501'},403);
            const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||500);
            return json(store.rows.slice(offset,offset+limit));
          }
          assert.ok(signedIn&&admin);
          if(method==='DELETE'){
            const id=url.searchParams.get('id')?.slice(3);assert.ok(store.rows.some(item=>item.id===id));
            store.writes.push({method,id});store.rows=store.rows.filter(item=>item.id!==id);return json({id});
          }
          if(method==='POST'){
            const body=request.postDataJSON();assert.equal(url.searchParams.has('on_conflict'),false);
            store.writes.push({method,body});const id='95000000-0000-4000-8000-000000000999';store.rows.push({id,...body,created_at:'2026-12-04T01:00:00Z'});return json({id},201);
          }
        }
      }
      if(url.hostname==='api.themoviedb.org'){
        store.providerRequests++;
        if(url.pathname.endsWith('/search/multi'))return json({results:tmdb});
        const selected=tmdb.find(item=>url.pathname.endsWith(`/${item.media_type}/${item.id}`));assert.ok(selected);
        return json({...selected,overview:'Selectable provider details.',genres:[{name:'Drama'}],vote_count:10,vote_average:8.2,images:{posters:[]}});
      }
      if(url.hostname==='graphql.anilist.co'&&method==='POST'){
        store.providerRequests++;const {variables}=request.postDataJSON();
        return json(variables.search?{data:{Page:{pageInfo:{hasNextPage:false},media:anilist}}}:{data:{Media:anilist.find(item=>item.id===variables.id)}});
      }
      if(['example.com','image.tmdb.org','s4.anilist.co'].includes(url.hostname))return route.fulfill({contentType:'image/png',body:pixel});
      if(!['GET','OPTIONS'].includes(method))unexpectedWrites.push(`${method} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.goto(`${base}?page=admin`);
    if(signedIn&&admin){await page.locator('.details-panel').waitFor();if(!loading&&!fail)await page.getByRole('region',{name:'All published titles',exact:true}).getByRole('link',{name:fixtures[0].title,exact:true}).waitFor();}
    else await page.locator('.login-card').waitFor();
    return {context,page,store};
  }
  const lookup=page=>page.locator('.lookup-panel input[type=search]');
  const button=(page,title,metadata)=>page.locator('.search-results button').filter({has:page.getByText(title,{exact:true})}).filter({hasText:metadata});
  const badge=(page,title,metadata)=>button(page,title,metadata).locator('.result-added');
  async function search(page,source='tmdb'){
    await page.getByRole('button',{name:source==='anilist'?'Anime · AniList':'Movies & TV · TMDB',exact:true}).click();
    await lookup(page).fill('collection check');await page.waitForFunction(expected=>document.querySelectorAll('.search-results button').length===expected,source==='anilist'?anilist.length:tmdb.length);
  }
  async function label(page,title,metadata,text){await badge(page,title,metadata).getByText(`Already added · ${text}`,{exact:true}).waitFor();}
  async function fits(page,width){
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    const clipped=await page.locator('.result-added').evaluateAll(nodes=>nodes.filter(node=>{const box=node.getBoundingClientRect(),button=node.closest('button').getBoundingClientRect();return node.scrollWidth>node.clientWidth+1||box.left<button.left||box.right>button.right;}).map(node=>node.textContent));
    assert.deepEqual(clipped,[],'badges must wrap without clipping or overflowing result buttons');
  }
  try {
    const {page,store}=await open({paged:true});await search(page);
    await label(page,'The Familiar Story','2000 · Movie','Favorites');await label(page,'Existing Series','2006 · TV series','Liked');await label(page,'English Drama','2024 · K-drama','Decent');
    for(const [title,metadata] of [['The Familiar Story','2025 · Movie'],['The Familiar Story','2000 · TV series'],['Psych','2006 · Movie'],['Novel Story','2026 · Movie']])assert.equal(await badge(page,title,metadata).count(),0);
    assert.equal(store.readRequests.length,2,'reuse the complete paginated live read, not per-result database queries');assert.ok(store.readRequests[1].includes('offset=500'));assert.equal(store.writes.length,0,'searching must never write');
    const requests=store.providerRequests,reads=store.readRequests.length;
    const published=page.getByRole('region',{name:'Your published titles',exact:true});
    await published.getByRole('searchbox',{name:'Search published titles',exact:true}).fill('not a saved title');
    await published.getByRole('group',{name:'Content type',exact:true}).getByRole('button',{name:'Anime',exact:true}).click();
    await label(page,'The Familiar Story','2000 · Movie','Favorites');assert.equal(store.providerRequests,requests);assert.equal(store.readRequests.length,reads,'management filters cannot change badge data or trigger provider lookups');
    await published.getByRole('button',{name:'Clear filters',exact:true}).click();

    store.rows.find(item=>item.id===fixtures[0].id).category='Disliked';
    await page.evaluate(id=>window.dispatchEvent(new CustomEvent('watchlist:category-saved',{detail:{kind:'saved',id,group:'Disliked'}})),fixtures[0].id);
    await label(page,'The Familiar Story','2000 · Movie','Disliked');assert.equal(store.providerRequests,requests,'category changes must update an open result without repeating metadata search');
    await button(page,'The Familiar Story','2000 · Movie').press('Enter');
    await page.getByText('Details imported from TMDB. Review and edit anything before publishing.',{exact:true}).waitFor();
    assert.equal(await page.locator('.details-panel input[required]').inputValue(),'The Familiar Story');assert.equal(await page.getByRole('button',{name:/^Publish to site/}).isEnabled(),true);assert.equal(store.writes.length,0,'selecting an already-added result imports metadata but does not automatically save/replace a row');
    await search(page);
    page.once('dialog',dialog=>dialog.accept());await page.locator('#published-titles-results').getByRole('button',{name:`Delete ${fixtures[0].title}`,exact:true}).click();
    await page.getByText(`Deleted “${fixtures[0].title}” from your collection.`,{exact:true}).waitFor();
    await page.getByText('Checking your collection for existing titles…',{exact:true}).waitFor({state:'detached'});
    assert.equal(await badge(page,'The Familiar Story','2000 · Movie').count(),0);await label(page,'Existing Series','2006 · TV series','Liked');
    await button(page,'Novel Story','2026 · Movie').click();await page.getByText('Details imported from TMDB. Review and edit anything before publishing.',{exact:true}).waitFor();
    await page.locator('.details-panel select[name=group]').selectOption('Decent');await page.getByRole('button',{name:/^Publish to site/}).click();
    await page.locator('.publish-confirmation').getByText('Novel Story has been added to Movies → Decent.',{exact:true}).waitFor();
    await search(page);await label(page,'Novel Story','2026 · Movie','Decent');assert.deepEqual(store.writes.map(write=>write.method),['DELETE','POST']);

    await search(page,'anilist');await label(page,'Renamed Import','1998 · Anime','Disliked');await label(page,'Alias Anime','2010 · Anime','Favorites');
    assert.equal(await badge(page,'Same Anime Title','1998 · Anime').count(),0);assert.equal(await badge(page,'Native ID is not a MAL ID','1998 · Anime').count(),0);
    await button(page,'Renamed Import','1998 · Anime').click();await page.getByText('Details imported from AniList. Review and edit anything before publishing.',{exact:true}).waitFor();
    assert.equal(await page.locator('.details-panel').getByLabel(/^MAL anime ID/).inputValue(),'91');assert.equal(await page.getByRole('button',{name:/^Publish to site/}).isEnabled(),true);
    assert.equal(store.rows.find(item=>item.id===fixtures[3].id).title,'XML import name','checking/selecting must not overwrite an existing imported title or its curation');
    await search(page);await fits(page,1280);await page.locator('.lookup-panel').screenshot({path:`${directory}/already-added-desktop.png`,animations:'disabled',caret:'hide'});await page.close();

    const loading=await open({loading:true});await search(loading.page);
    await loading.page.getByText('Checking your collection for existing titles…',{exact:true}).waitFor();assert.equal(await loading.page.locator('.result-added').count(),0);
    assert.equal(await button(loading.page,'The Familiar Story','2000 · Movie').isEnabled(),true);loading.store.release();await label(loading.page,'The Familiar Story','2000 · Movie','Favorites');await loading.page.close();
    const failed=await open({fail:true});await search(failed.page);await failed.page.getByRole('button',{name:'Retry collection check',exact:true}).waitFor();assert.equal(await failed.page.locator('.result-added').count(),0);assert.equal(await button(failed.page,'The Familiar Story','2000 · Movie').isEnabled(),true);
    const beforeRetry=failed.store.providerRequests;failed.store.fail=false;await failed.page.getByRole('button',{name:'Retry collection check',exact:true}).click();await label(failed.page,'The Familiar Story','2000 · Movie','Favorites');assert.equal(failed.store.providerRequests,beforeRetry,'retry only the failed collection check, not provider metadata');await failed.page.close();

    for(const width of [320,390,768]){
      const mobile=await open({width});await search(mobile.page);await label(mobile.page,'The Familiar Story','2000 · Movie','Favorites');await fits(mobile.page,width);
      if(width===390)await mobile.page.locator('.lookup-panel').screenshot({path:`${directory}/already-added-mobile.png`,animations:'disabled',caret:'hide'});
      await button(mobile.page,'The Familiar Story','2000 · Movie').tap();await mobile.page.getByText('Details imported from TMDB. Review and edit anything before publishing.',{exact:true}).waitFor();assert.equal(await mobile.page.locator('.details-panel input[required]').inputValue(),'The Familiar Story');assert.equal(mobile.store.writes.length,0);await mobile.page.close();
    }
    for(const options of [{signedIn:false},{admin:false}]){const visitor=await open(options);assert.equal(await visitor.page.locator('.lookup-panel,.result-added').count(),0);assert.equal(visitor.store.providerRequests,0);await visitor.page.close();}
    assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
    return {currentCategories:true,allFourContentTypes:true,wholePaginatedDatabase:true,noPerResultDbQueries:true,readOnlySearch:true,knownRemakesAndMediaTypesSeparated:true,originalTitleAliases:true,malIdentityAndAliases:true,liveCategoryPublicationAndDeletionUpdates:true,independentOfManagementFilters:true,loadingErrorAndRetry:true,keyboardAndTouchSelectionPreserved:true,publishStillAvailable:true,mobileFits:true,nonAdminsExcluded:true,productionWrites:0};
  } finally {for(const store of stores)store.release?.();for(const context of contexts)await context.close();}
}
