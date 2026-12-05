import assert from 'node:assert/strict';

// No real users or rows: all HTTP/Auth writes and Realtime frames stay local.
export async function checkDetailReranking({browser,base,directory,pixel}) {
  const errors=[],unexpectedWrites=[],writes=[],connections=new Set();
  const origin=new URL(base).origin;
  const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'test-admin@example.com'};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires=Math.floor(Date.now()/1000)+86400;
  const token=`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:user.id,role:'authenticated',aud:'authenticated',exp:expires})}.local-test-signature`;
  const session={access_token:token,refresh_token:'local-test-refresh',token_type:'bearer',expires_in:86400,expires_at:expires,user};
  const fixtures=['Anime','TV Show','K-Drama','Movie'].map((type,index)=>({id:`20000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,title:`Saved ${type} story`,type,category:'Liked',release_year:'2024',genre:'Drama',description:'Keep this description.',note:'Keep this note.',poster_url:'https://example.com/poster.png',tmdb_rating:type==='Anime'?null:8.5,mal_rating:type==='Anime'?8.75:null,mal_id:type==='Anime'?1:null,mal_score:type==='Anime'?9:null,watch_status:type==='Anime'?'Completed':null,mal_metadata_state:type==='Anime'?'ready':null,created_at:'2026-12-04T00:00:00Z'}));
  const store={rows:structuredClone(fixtures),bundled:[{type:'TV Show',title:'Psych',category:'Decent'}],failure:null,defer:null,holdAdmin:null,adminChecks:0};
  let sequence=0;
  function broadcast(table,row,eventType='UPDATE') {
    for(const connection of connections)for(const [topic,joined] of connection.topics){
      const ids=joined.filters.filter(filter=>filter.table===table&&(filter.event==='*'||filter.event===eventType)).map(filter=>filter.id);
      if(ids.length)connection.socket.send(JSON.stringify([joined.joinRef,null,topic,'postgres_changes',{ids,data:{schema:'public',table,type:eventType,commit_timestamp:new Date().toISOString(),record:row,old_record:{},columns:Object.entries(row).map(([name,value])=>({name,type:typeof value==='number'?'float8':'text'})),errors:null}}]));
    }
  }
  async function openContext({signedIn=false,admin=false,width=1280,live=false}={}) {
    const context=await browser.newContext({viewport:{width,height:900},isMobile:width<=800,hasTouch:width<=800,reducedMotion:'reduce'});
    if(signedIn)await context.addInitScript(({session,origin})=>{if(location.origin===origin&&!sessionStorage.getItem('fixture-started')){localStorage.setItem('sb-mobile-test-auth-token',JSON.stringify(session));sessionStorage.setItem('fixture-started','1');}},{session,origin});
    await context.routeWebSocket('**',socket=>{
      assert.equal(new URL(socket.url()).hostname,'mobile-test.supabase.co','no real Realtime connection is permitted');
      if(!live){socket.close();return;}
      const connection={socket,topics:new Map()};connections.add(connection);
      socket.onClose(()=>connections.delete(connection));
      socket.onMessage(raw=>{
        const [joinRef,ref,topic,event,payload]=JSON.parse(String(raw));
        if(event==='phx_join'){
          const filters=(payload.config?.postgres_changes||[]).map(filter=>({...filter,id:++sequence}));
          connection.topics.set(topic,{joinRef,filters});
          socket.send(JSON.stringify([joinRef,ref,topic,'phx_reply',{status:'ok',response:{postgres_changes:filters}}]));
        }else if(event==='phx_leave'){
          connection.topics.delete(topic);socket.send(JSON.stringify([joinRef,ref,topic,'phx_reply',{status:'ok',response:{}}]));
        }else if(event==='heartbeat')socket.send(JSON.stringify([null,ref,topic,'phx_reply',{status:'ok',response:{}}]));
      });
    });
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method();
      const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(url.origin===origin){
        if(url.pathname.endsWith('watchlist-config.json'))return json({supabaseUrl:'https://mobile-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'});
        return route.continue();
      }
      if(url.hostname==='mobile-test.supabase.co'){
        if(url.pathname==='/auth/v1/user'&&method==='GET')return json(user);
        if(url.pathname==='/auth/v1/logout'&&method==='POST')return json({});
        if(url.pathname==='/rest/v1/watchlist_admins'&&method==='GET'){
          store.adminChecks++;if(store.holdAdmin)await store.holdAdmin;
          return json(admin?[{user_id:user.id}]:[]);
        }
        const table=url.pathname.split('/').at(-1);
        if(['shows','bundled_title_categories'].includes(table)){
          if(method==='GET'){
            let rows=table==='shows'?store.rows:store.bundled;
            for(const column of ['id','type','title'])if(url.searchParams.has(column))rows=rows.filter(row=>row[column]===url.searchParams.get(column).replace(/^eq\./,''));
            const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||1000);
            return json(rows.slice(offset,offset+limit));
          }
          if((table==='shows'&&method==='PATCH')||(table==='bundled_title_categories'&&method==='POST')){
            assert.ok(signedIn&&admin,'a visitor/non-admin must never send a category write');
            const body=request.postDataJSON();writes.push({table,method,body,id:url.searchParams.get('id')});
            if(store.defer)await store.defer;
            if(store.failure==='denied')return json({code:'42501',message:'Local fixture denied this category update'},403);
            if(store.failure==='empty')return json(null);
            if(store.failure==='network')return route.abort();
            let row,eventType='UPDATE';
            if(table==='shows'){
              assert.deepEqual(Object.keys(body),['category']);assert.match(url.searchParams.get('id')||'',/^eq\.[0-9a-f-]{36}$/);
              row=store.rows.find(item=>item.id===url.searchParams.get('id').slice(3));assert.ok(row);row.category=body.category;
            }else{
              assert.deepEqual(Object.keys(body).sort(),['category','title','type']);assert.equal(url.searchParams.get('on_conflict'),'type,title');
              row=store.bundled.find(item=>item.type===body.type&&item.title===body.title);
              if(row)row.category=body.category;else{row={...body};store.bundled.push(row);eventType='INSERT';}
            }
            broadcast(table,row,eventType);return json(row);
          }
        }
      }
      if(['example.com','image.tmdb.org','s4.anilist.co'].includes(url.hostname))return route.fulfill({contentType:'image/png',body:pixel});
      if(url.hostname==='api.themoviedb.org')return json({results:[]});
      if(!['GET','OPTIONS'].includes(method))unexpectedWrites.push(`${method} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
    return context;
  }
  const detailUrl=item=>`${base}?${new URLSearchParams(item.id?{page:'title',id:item.id}:{page:'title',type:item.type,title:item.title})}`;
  const editor=page=>page.getByRole('combobox',{name:/^Change category for /});
  const categoryLabel=page=>page.locator('.personal-category').evaluate(element=>{const clone=element.cloneNode(true);clone.querySelector('select')?.remove();return clone.textContent.trim();});
  async function detail(context,item){const page=await context.newPage();await page.goto(detailUrl(item));await page.locator('.personal-category').waitFor();return page;}
  const card=(page,section,title)=>page.locator(`#section-${section.toLowerCase()}`).getByRole('link',{name:title,exact:true});
  const hasCard=async(page,section,title)=>{await card(page,section,title).waitFor();assert.equal(await card(page,section,title).count(),1);};
  async function home(context,type){const page=await context.newPage();await page.goto(`${base}?tab=${encodeURIComponent(type)}`);await page.locator('.card').first().waitFor();return page;}
  const contexts=[];
  try{
    const visitor=await openContext({live:true});contexts.push(visitor);
    const visitorAnime=await home(visitor,'Anime'),visitorTv=await home(visitor,'TV Shows');
    await hasCard(visitorAnime,'Liked',fixtures[0].title);await hasCard(visitorTv,'Decent','Psych');
    const visitorDetail=await detail(visitor,fixtures[0]);
    assert.match(await categoryLabel(visitorDetail),/Liked$/);assert.equal(await editor(visitorDetail).count(),0);
    const visitorSeed=await detail(visitor,{type:'TV Shows',title:'Psych'});
    await visitorSeed.waitForFunction(()=>document.querySelector('.detail-breadcrumb')?.textContent.includes('Decent'));
    assert.equal(await editor(visitorSeed).count(),0);assert.match(await categoryLabel(visitorSeed),/Decent$/);
    await visitorSeed.screenshot({path:`${directory}/detail-visitor.png`,fullPage:true,animations:'disabled',caret:'hide'});
    const unauthorized=await openContext({signedIn:true,admin:false});contexts.push(unauthorized);
    const deniedVerification=unauthorized.waitForEvent('response',{predicate:response=>response.url().includes('/rest/v1/watchlist_admins')});
    const deniedDetail=await detail(unauthorized,fixtures[0]);await deniedVerification;await deniedDetail.evaluate(()=>new Promise(requestAnimationFrame));
    await deniedDetail.waitForFunction(()=>document.querySelector('.detail-breadcrumb')?.textContent.includes('Liked'));
    assert.equal(await editor(deniedDetail).count(),0);assert.equal(writes.length,0);

    let releaseAdmin;store.holdAdmin=new Promise(resolve=>{releaseAdmin=resolve;});
    const owner=await openContext({signedIn:true,admin:true});contexts.push(owner);
    const ownerAnime=await home(owner,'Anime'),ownerTv=await home(owner,'TV Shows');
    const verification=owner.waitForEvent('request',{predicate:request=>request.url().includes('/rest/v1/watchlist_admins')});
    const page=await detail(owner,fixtures[0]);await verification;
    assert.equal(await editor(page).count(),0,'do not expose an editor before admin membership is confirmed');
    store.holdAdmin=null;releaseAdmin();await editor(page).waitFor();
    assert.deepEqual(await editor(page).locator('option').allTextContents(),['Favorite','Liked','Decent','Disliked']);
    await page.getByText('Personal MAL score: 9/10',{exact:true}).waitFor();
    await page.getByText('MAL community score',{exact:true}).waitFor();
    let releaseWrite;store.defer=new Promise(resolve=>{releaseWrite=resolve;});
    await editor(page).selectOption('Favorites');await page.getByText('Saving category…',{exact:true}).waitFor();
    assert.match(await categoryLabel(page),/Favorite$/);assert.equal(await editor(page).isDisabled(),true);
    assert.equal(await card(ownerAnime,'Favorites',fixtures[0].title).count(),0,'never advertise an unconfirmed write to the homepage');
    store.defer=null;releaseWrite();await page.getByText('Favorite saved.',{exact:true}).waitFor();
    for(const target of [ownerAnime,visitorAnime])await hasCard(target,'Favorites',fixtures[0].title);
    await visitorDetail.waitForFunction(()=>document.querySelector('.detail-breadcrumb')?.textContent.includes('Favorites'));
    assert.equal(await editor(visitorDetail).count(),0,'Realtime must not expose editing to visitors');
    for(const [value,label] of [['Decent','Decent'],['Disliked','Disliked'],['Liked','Liked']]){
      await editor(page).selectOption(value);await page.getByText(`${label} saved.`,{exact:true}).waitFor();
      for(const target of [ownerAnime,visitorAnime])await hasCard(target,value,fixtures[0].title);
    }
    const writesBefore=writes.length;await editor(page).selectOption('Liked');assert.equal(writes.length,writesBefore,'selecting the current category must be a no-op');
    store.failure='denied';await editor(page).selectOption('Disliked');await page.getByRole('alert').waitFor();
    assert.equal(await editor(page).inputValue(),'Liked');assert.match(await categoryLabel(page),/Liked$/);
    assert.equal(await page.getByText('Disliked saved.',{exact:true}).count(),0);await hasCard(ownerAnime,'Liked',fixtures[0].title);
    store.failure=null;await page.getByRole('button',{name:'Retry save',exact:true}).click();await page.getByText('Disliked saved.',{exact:true}).waitFor();
    store.failure='empty';await editor(page).selectOption('Favorites');await page.getByRole('alert').waitFor();assert.equal(await editor(page).inputValue(),'Disliked');
    store.failure=null;await page.getByRole('button',{name:'Retry save',exact:true}).click();await page.getByText('Favorite saved.',{exact:true}).waitFor();
    await page.reload();await editor(page).waitFor();assert.equal(await editor(page).inputValue(),'Favorites');
    const originalAnime={...fixtures[0],category:'Favorite'};assert.deepEqual(store.rows[0],originalAnime,'category-only updates must preserve scores, watch status, notes, metadata and artwork');
    await page.screenshot({path:`${directory}/detail-admin.png`,fullPage:true,animations:'disabled',caret:'hide'});

    const seed=await detail(owner,{type:'TV Shows',title:'Psych'});await editor(seed).waitFor();assert.equal(await editor(seed).inputValue(),'Decent');
    await editor(seed).selectOption('Disliked');await seed.getByText('Disliked saved.',{exact:true}).waitFor();
    for(const target of [ownerTv,visitorTv]){
      await hasCard(target,'Disliked','Psych');assert.equal(await target.getByRole('link',{name:'Psych',exact:true}).count(),1,'re-ranking a bundled title must not duplicate it');
    }
    await seed.reload();await editor(seed).waitFor();assert.equal(await editor(seed).inputValue(),'Disliked');
    assert.equal(store.rows.length,fixtures.length,'bundled re-ranking must not insert a show');
    await seed.getByRole('link',{name:'Back to the collection',exact:true}).click();await hasCard(seed,'Disliked','Psych');
    await seed.goBack();await editor(seed).waitFor();assert.equal(await editor(seed).inputValue(),'Disliked');
    for(const item of fixtures.slice(1)){
      const typed=await detail(owner,item);await editor(typed).waitFor();await editor(typed).selectOption('Favorites');await typed.getByText('Favorite saved.',{exact:true}).waitFor();await typed.close();
    }
    for(const item of [{type:'K-Dramas',title:'Queen of Tears'},{type:'Movies',title:'Leap Year'}]){
      const typed=await detail(owner,item);await editor(typed).waitFor();await editor(typed).selectOption('Disliked');await typed.getByText('Disliked saved.',{exact:true}).waitFor();await typed.close();
    }
    for(const width of [320,390,768]){
      const mobile=await openContext({signedIn:true,admin:true,width});contexts.push(mobile);
      const narrow=await detail(mobile,fixtures[0]);await editor(narrow).waitFor();
      assert.equal(await narrow.evaluate(()=>document.documentElement.scrollWidth),width,`detail re-ranking must fit at ${width}px`);
      const box=await editor(narrow).boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width);assert.ok(box.height>=44);
      await editor(narrow).selectOption('Decent');await narrow.getByText('Decent saved.',{exact:true}).waitFor();
      await editor(narrow).selectOption('Favorites');await narrow.getByText('Favorite saved.',{exact:true}).waitFor();
      if(width===390)await narrow.screenshot({path:`${directory}/detail-admin-mobile.png`,fullPage:true,animations:'disabled',caret:'hide'});
      await mobile.close();
    }
    const signout=await owner.newPage();await signout.goto(`${base}?page=admin`);await signout.getByRole('button',{name:'Sign out',exact:true}).click();await signout.locator('.login-card').waitFor();
    await seed.waitForFunction(()=>document.querySelector('.detail-rerank')===null);
    assert.equal(await editor(page).count(),0,'signing out in another tab must remove detail-page editing');
    assert.match(await categoryLabel(seed),/Disliked$/);
    assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
    return {visitorsReadOnly:true,nonAdminReadOnly:true,verifiedAdminOnly:true,allFourOptions:true,optimisticUpdate:true,confirmedSaveMessage:true,failedWritesRollbackAndRetry:true,uuidCategoryOnlyUpdates:true,allFourContentTypes:true,allBundledTypes:true,bundledNeverDuplicated:true,homepageSameBrowserInstant:true,homepageOtherBrowserRealtime:true,readOnlyDetailRealtime:true,reloadAndBackNavigation:true,signoutRemovesEditor:true,mobileFits:true,productionWrites:0};
  }finally{for(const context of contexts)await context.close();}
}
