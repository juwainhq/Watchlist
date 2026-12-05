import assert from 'node:assert/strict';

// No real users or rows: all HTTP/Auth writes and Realtime frames stay local.
export async function checkCardReranking({browser,base,directory,pixel}) {
  const errors=[],unexpectedWrites=[],writes=[],connections=new Set();
  const origin=new URL(base).origin;
  const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'test-admin@example.com'};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires=Math.floor(Date.now()/1000)+86400;
  const token=`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:user.id,role:'authenticated',aud:'authenticated',exp:expires})}.local-test-signature`;
  const session={access_token:token,refresh_token:'local-test-refresh',token_type:'bearer',expires_in:86400,expires_at:expires,user};
  const fixtures=['Anime','TV Show','K-Drama','Movie'].map((type,index)=>({id:`20000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,title:`Saved ${type} story`,type,category:'Liked',release_year:'2024',genre:'Drama',description:'Keep this description.',note:'Keep this note.',poster_url:'https://example.com/poster.png',tmdb_rating:type==='Anime'?null:8.5,mal_rating:type==='Anime'?8.75:null,mal_id:type==='Anime'?1:null,mal_score:type==='Anime'?9:null,watch_status:type==='Anime'?'Completed':null,mal_metadata_state:type==='Anime'?'ready':null,created_at:'2026-12-04T00:00:00Z'}));
  const store={rows:structuredClone(fixtures),bundled:[{type:'TV Show',title:'Psych',category:'Decent'}],failure:null,defer:null,holdAdmin:null,adminChecks:0};
  const extras=Array.from({length:419},(_,index)=>({...fixtures[0],id:`70000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,title:`Extra Anime ${String(index+1).padStart(3,'0')}`,mal_id:index+1000,category:index<120?'Disliked':index<220?'Favorite':index<319?'Liked':'Decent'}));
  store.rows=[...extras.slice(0,120),...structuredClone(fixtures),...extras.slice(120)];
  store.holdData=null;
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
            if(store.holdData)await store.holdData;
            let rows=table==='shows'?store.rows:store.bundled;
            for(const column of ['id','type','title'])if(url.searchParams.has(column)){const value=url.searchParams.get(column);rows=value.startsWith('in.(')?rows.filter(row=>value.slice(4,-1).split(',').includes(row[column])):rows.filter(row=>row[column]===value.replace(/^eq\./,''));}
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
  const types={'Anime':'Anime','TV Show':'TV Shows','K-Drama':'K-Dramas','Movie':'Movies'};
  const controls=page=>page.getByRole('combobox',{name:/^Change card category for /});
  const card=(page,title)=>page.locator('.card').filter({has:page.getByRole('link',{name:title,exact:true})});
  const editor=(page,title)=>card(page,title).getByRole('combobox',{name:`Change card category for ${title}`,exact:true});
  const inSection=async(page,group,title)=>{await page.locator(`#section-${group.toLowerCase()}`).getByRole('link',{name:title,exact:true}).waitFor();assert.equal(await card(page,title).count(),1);};
  const savedMessage=(item,label)=>`${item.title} · ${types[item.type] || item.type} → ${label} saved.`;
  async function home(context,type='Anime'){const page=await context.newPage();await page.goto(`${base}?tab=${encodeURIComponent(type)}`);await page.locator('.card').first().waitFor();return page;}
  async function revealEditor(page,title){
    const target=card(page,title);await target.scrollIntoViewIfNeeded();
    if(await page.evaluate(()=>matchMedia('(hover: hover) and (pointer: fine)').matches))await target.hover();
    else {
      const session=await page.context().newCDPSession(page),box=await target.locator('.poster-link').boundingBox();
      try{
        await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(box.x+box.width/2),y:Math.round(box.y+Math.min(80,box.height/2))}]});
        await page.waitForTimeout(560);
        await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await session.detach();}
    }
    assert.ok(await target.locator('.card-rerank').evaluate(element=>Number(getComputedStyle(element).opacity)>0),'reveal the editor before choosing a category');
  }
  async function choose(page,title,group){await revealEditor(page,title);await editor(page,title).selectOption(group);}
  async function select(page,item,group,label=group==='Favorites'?'Favorite':group){await choose(page,item.title,group);await page.getByText(savedMessage(item,label),{exact:true}).waitFor();}
  const contexts=[];
  try{
    const visitor=await openContext({live:true});contexts.push(visitor);
    const visitorAnime=await home(visitor),visitorTv=await home(visitor,'TV Shows');
    assert.equal(await controls(visitorAnime).count(),0);assert.equal(await visitorTv.locator('.card-rerank').count(),0);
    await visitorAnime.locator('.filter-pills').getByRole('button',{name:'Liked',exact:true}).click();
    await inSection(visitorAnime,'Liked',fixtures[0].title);
    const visitorDetail=await visitor.newPage();await visitorDetail.goto(`${base}?page=title&id=${fixtures[0].id}`);await visitorDetail.locator('.personal-category').waitFor();
    const unauthorized=await openContext({signedIn:true,admin:false});contexts.push(unauthorized);
    const deniedCheck=unauthorized.waitForEvent('response',{predicate:response=>response.url().includes('/rest/v1/watchlist_admins')});
    const denied=await home(unauthorized);await deniedCheck;await denied.waitForLoadState('networkidle');assert.equal(await controls(denied).count(),0);assert.equal(writes.length,0);

    let releaseAdmin;store.holdAdmin=new Promise(resolve=>{releaseAdmin=resolve;});
    const owner=await openContext({signedIn:true,admin:true,live:true});contexts.push(owner);
    const checking=owner.waitForEvent('request',{predicate:request=>request.url().includes('/rest/v1/watchlist_admins')});
    const page=await home(owner);await checking;assert.equal(await controls(page).count(),0,'membership must be verified, not merely authenticated');
    store.holdAdmin=null;releaseAdmin();await controls(page).first().waitFor();
    assert.equal(await page.locator('.card').count(),30,'admin controls must not disable Anime batching');
    let releaseData;store.holdData=new Promise(resolve=>{releaseData=resolve;});
    const cached=await home(owner);await cached.waitForLoadState('domcontentloaded');
    assert.equal(await cached.locator('.card').count(),30,'cached cards should render before live data');
    assert.equal(await controls(cached).count(),0,'cached category data alone cannot enable writes');
    store.holdData=null;releaseData();await controls(cached).first().waitFor();await cached.close();

    await page.locator('.filter-pills').getByRole('button',{name:'Liked',exact:true}).click();
    await editor(page,fixtures[0].title).waitFor();assert.deepEqual(await editor(page,fixtures[0].title).locator('option').allTextContents(),['Favorite','Liked','Decent','Disliked']);
    const homeUrl=page.url();await revealEditor(page,fixtures[0].title);await editor(page,fixtures[0].title).click();await page.keyboard.press('Escape');assert.equal(page.url(),homeUrl,'clicking the edit icon must not follow the poster link');
    let releaseWrite;store.defer=new Promise(resolve=>{releaseWrite=resolve;});
    const beforeWrite=writes.length;await choose(page,fixtures[0].title,'Favorites');await page.getByText(/Saving .*Saved Anime story/).waitFor();
    assert.equal(await controls(page).evaluateAll(elements=>elements.every(element=>element.disabled)),true,'in-flight writes must be protected against rapid/duplicate changes');
    assert.equal(await editor(page,fixtures[0].title).inputValue(),'Favorites');await inSection(page,'Liked',fixtures[0].title);
    assert.equal(writes.length,beforeWrite+1);assert.equal(store.rows.find(row=>row.id===fixtures[0].id).category,'Liked','never move/claim success before confirmation');
    store.defer=null;releaseWrite();await page.getByText(savedMessage(fixtures[0],'Favorite'),{exact:true}).waitFor();
    assert.equal(await card(page,fixtures[0].title).count(),0,'a moved card leaves the active source filter');
    await page.getByRole('button',{name:'Show Favorites',exact:true}).click();await inSection(page,'Favorites',fixtures[0].title);
    assert.equal(await visitorAnime.locator('#section-liked').getByRole('link',{name:fixtures[0].title,exact:true}).count(),0);
    await visitorAnime.locator('.filter-pills').getByRole('button',{name:'Favorites',exact:true}).click();await inSection(visitorAnime,'Favorites',fixtures[0].title);
    await visitorDetail.waitForFunction(()=>document.querySelector('.detail-breadcrumb')?.textContent.includes('Favorites'));
    assert.equal(await controls(visitorAnime).count(),0);assert.equal(await visitorDetail.locator('.detail-rerank').count(),0);
    for(const group of ['Decent','Disliked','Liked']){
      await select(page,fixtures[0],group);await page.getByRole('button',{name:`Show ${group}`,exact:true}).click();await inSection(page,group,fixtures[0].title);
      assert.ok(await page.locator('.card').count()<=30,'moving into an unpaged destination must not render the whole Anime list');
    }
    const same=writes.length;await choose(page,fixtures[0].title,'Liked');assert.equal(writes.length,same);
    store.failure='denied';await choose(page,fixtures[0].title,'Disliked');await page.getByRole('alert').waitFor();
    assert.equal(await editor(page,fixtures[0].title).inputValue(),'Liked');await inSection(page,'Liked',fixtures[0].title);
    store.failure=null;await page.getByRole('button',{name:'Retry category save',exact:true}).click();await page.getByText(savedMessage(fixtures[0],'Disliked'),{exact:true}).waitFor();await page.getByRole('button',{name:'Show Disliked',exact:true}).click();
    store.failure='empty';await choose(page,fixtures[0].title,'Favorites');await page.getByRole('alert').waitFor();assert.equal(await editor(page,fixtures[0].title).inputValue(),'Disliked');
    store.failure=null;await page.getByRole('button',{name:'Retry category save',exact:true}).click();await page.getByText(savedMessage(fixtures[0],'Favorite'),{exact:true}).waitFor();
    await page.reload();await editor(page,fixtures[0].title).waitFor();assert.equal(await editor(page,fixtures[0].title).inputValue(),'Favorites');
    assert.deepEqual(store.rows.find(row=>row.id===fixtures[0].id),{...fixtures[0],category:'Favorite'},'scores, artwork, notes, status and metadata must be unchanged');
    await page.screenshot({path:`${directory}/card-ranking-admin.png`,fullPage:false,animations:'disabled',caret:'hide'});

    const tv=await home(owner,'TV Shows');await editor(tv,fixtures[1].title).waitFor();
    const originTime=await tv.evaluate(()=>performance.timeOrigin);
    const genreTags=tv.getByRole('group',{name:'Filter by genre',exact:true});await genreTags.getByRole('button',{name:'Drama',exact:true}).click();
    await tv.getByRole('textbox',{name:'Search titles',exact:true}).fill(fixtures[1].title);
    assert.equal(await tv.locator('.card').count(),1);await select(tv,fixtures[1],'Decent');await inSection(tv,'Decent',fixtures[1].title);
    assert.equal(await tv.getByRole('textbox',{name:'Search titles',exact:true}).inputValue(),fixtures[1].title,'rank changes must not reset search');
    assert.equal(await genreTags.getByRole('button',{name:'Drama',exact:true}).getAttribute('aria-pressed'),'true','a category save must also preserve selected genres');
    assert.equal(await tv.evaluate(()=>performance.timeOrigin),originTime,'card saves must not navigate/reload');
    await tv.locator('.filter-pills').getByRole('button',{name:'Decent',exact:true}).click();
    await select(tv,fixtures[1],'Disliked');await tv.getByRole('heading',{name:'No titles found',exact:true}).waitFor();
    assert.equal(await tv.locator('.card').count(),0,'the final matching card can leave a filtered view safely');
    await tv.getByRole('button',{name:'Show Disliked',exact:true}).click();await inSection(tv,'Disliked',fixtures[1].title);
    assert.equal(await tv.getByRole('textbox',{name:'Search titles',exact:true}).inputValue(),'','explicit Show action may clear filters to reveal the saved title');
    assert.equal(await genreTags.getByRole('button',{name:'All',exact:true}).getAttribute('aria-pressed'),'true','explicit Show also clears genres to guarantee the destination is visible');
    await tv.locator('.filter-pills').getByRole('button',{name:/^All titles/}).click();
    await editor(tv,fixtures[1].title).focus();await editor(tv,fixtures[1].title).press('Home');await tv.getByText(savedMessage(fixtures[1],'Favorite'),{exact:true}).waitFor();
    assert.equal(await tv.getByRole('button',{name:'Show Favorites',exact:true}).evaluate(element=>element===document.activeElement),true,'keyboard focus must survive a card moving out of its old section');
    await inSection(tv,'Favorites',fixtures[1].title);await inSection(visitorTv,'Favorites',fixtures[1].title);
    for(const item of fixtures.slice(2)){
      const typed=await home(owner,types[item.type]);await editor(typed,item.title).waitFor();await select(typed,item,'Favorites');await inSection(typed,'Favorites',item.title);await typed.close();
    }
    const countBefore=store.rows.length;
    for(const item of [{type:'TV Shows',title:'Psych'},{type:'K-Dramas',title:'Queen of Tears'},{type:'Movies',title:'Leap Year'}]){
      const typed=item.type==='TV Shows'?tv:await home(owner,item.type);await editor(typed,item.title).waitFor();await select(typed,item,'Disliked');await inSection(typed,'Disliked',item.title);if(typed!==tv)await typed.close();
    }
    assert.equal(store.rows.length,countBefore,'bundled re-ranking must never insert a duplicate show');await inSection(visitorTv,'Disliked','Psych');
    for(const width of [320,390,768]){
      const mobile=await openContext({signedIn:true,admin:true,width});contexts.push(mobile);
      const narrow=await home(mobile,'TV Shows');await editor(narrow,fixtures[1].title).waitFor();
      assert.equal(await narrow.evaluate(()=>document.documentElement.scrollWidth),width);
      const control=await editor(narrow,fixtures[1].title).boundingBox(),poster=await card(narrow,fixtures[1].title).locator('.poster-link').boundingBox();
      assert.ok(control.width>=42&&control.height>=42,'mobile edit targets must retain a 44px layout size');
      assert.ok(control.x>=poster.x&&control.x+control.width<=poster.x+poster.width&&control.y>=poster.y&&control.y+control.height<=poster.y+poster.height);
      await select(narrow,fixtures[1],'Liked');await inSection(narrow,'Liked',fixtures[1].title);
      if(width===390)await card(narrow,fixtures[1].title).screenshot({path:`${directory}/card-ranking-mobile.png`,animations:'disabled'});
      await select(narrow,fixtures[1],'Favorites');await mobile.close();
    }
    let releaseSignout;store.defer=new Promise(resolve=>{releaseSignout=resolve;});
    await choose(tv,fixtures[1].title,'Decent');await tv.getByText(/Saving .*Saved TV Show story/).waitFor();
    const signout=await owner.newPage();await signout.goto(`${base}?page=admin`);await signout.getByRole('button',{name:'Sign out',exact:true}).click();await signout.locator('.login-card').waitFor();
    await tv.waitForFunction(()=>document.querySelector('.card-rerank')===null);assert.equal(await page.locator('.card-rerank').count(),0);
    store.defer=null;releaseSignout();await inSection(visitorTv,'Decent',fixtures[1].title);await tv.waitForLoadState('networkidle');
    assert.equal(await tv.locator('.card-rerank,.card-ranking-feedback').count(),0,'an in-flight response after sign-out must not restore admin UI/messages');
    assert.ok(writes.every(write=>write.table!=='shows'||write.method==='PATCH'));
    assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
    return {visitorsUnchanged:true,nonAdminsReadOnly:true,verifiedMembershipAndLiveDataRequired:true,exactFourOptions:true,instantCategoryOnlySave:true,movesWithoutNavigation:true,confirmationSurvivesMoveAndFilters:true,allContentTypes:true,bundledNoDuplicates:true,failedAndUnconfirmedWritesRetry:true,duplicateWriteProtection:true,cacheReloadPersistence:true,sameBrowserAndIndependentRealtimeSync:true,animeBatchingPreserved:true,unpagedDestinationRevealed:true,keyboardFocusPreserved:true,mobileFits:true,signoutDuringSaveSafe:true,productionWrites:0};
  }finally{for(const context of contexts)await context.close();}
}
