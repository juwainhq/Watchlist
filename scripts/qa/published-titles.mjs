import assert from 'node:assert/strict';

// All auth, rows and DELETE responses are local browser fixtures. Never use a
// real account/session to test deleting a filtered/sorted published title.
const types = [['TV Shows','TV Show','Show'],['K-Dramas','K-Drama','Drama'],['Movies','Movie','Movie'],['Anime','Anime','Anime']];
const categories = [['Favorites','Favorite','Alpha'],['Liked','Liked','bravo'],['Decent','Decent','Charlie'],['Disliked','Disliked','Zulu']];
const fixture = types.flatMap(([,type,suffix],ti)=>categories.map(([,category,prefix],ci)=>({
  id:`10000000-0000-4000-8000-${String(ti*4+ci+1).padStart(12,'0')}`,
  title:`${prefix} ${suffix}`,type,category,release_year:'2024',genre:'Drama · Adventure',
  poster_url:'https://example.com/admin-poster.png',description:'A fixture story.',note:'',
  tmdb_rating:type === 'Anime' ? null : 8,mal_rating:type === 'Anime' ? 8 : null,
  mal_id:type === 'Anime' ? ci+1 : null,mal_score:type === 'Anime' ? 9 : null,
  watch_status:type === 'Anime' ? 'Completed' : null,mal_metadata_state:type === 'Anime' ? 'ready' : null,
  created_at:new Date(Date.UTC(2026,11,1,0,((ti*4+ci)*7)%16)).toISOString(),
}))).reverse();
const expected = ['Alpha','bravo','Charlie','Zulu'].flatMap(prefix=>['Anime','Drama','Movie','Show'].map(suffix=>`${prefix} ${suffix}`));
const user = {id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'test-admin@example.com'};
const encode = data=>Buffer.from(JSON.stringify(data)).toString('base64url');
const recentNames = rows=>[...rows].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id)).slice(0,10).map(row=>row.title);

export async function checkPublishedTitles({browser,base,directory,pixel}) {
  const errors=[],unexpectedWrites=[],providerRequests=[];
  async function open(width) {
    const context=await browser.newContext({viewport:{width,height:900},isMobile:width<=800,hasTouch:width<=800,reducedMotion:'reduce'});
    await context.routeWebSocket('**',socket=>socket.close());
    const expires=Math.floor(Date.now()/1000)+86400;
    const token=`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:user.id,role:'authenticated',aud:'authenticated',exp:expires})}.test-signature`;
    await context.addInitScript(({user,token,expires})=>localStorage.setItem('sb-mobile-test-auth-token',JSON.stringify({access_token:token,refresh_token:'local-test-refresh-token',token_type:'bearer',expires_in:86400,expires_at:expires,user})),{user,token,expires});
    const store={rows:fixture.slice(),deletes:[],failDelete:true};
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(url.origin===new URL(base).origin){
        if(url.pathname.endsWith('watchlist-config.json'))return json({supabaseUrl:'https://mobile-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'});
        return route.continue();
      }
      if(url.hostname==='mobile-test.supabase.co'){
        if(url.pathname==='/auth/v1/user'&&request.method()==='GET')return json(user);
        if(url.pathname==='/rest/v1/watchlist_admins'&&request.method()==='GET')return json([{user_id:user.id}]);
        if(url.pathname==='/rest/v1/shows'){
          if(request.method()==='GET'){
            const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||100);
            return json(store.rows.slice(offset,offset+limit));
          }
          if(request.method()==='DELETE'){
            const id=url.searchParams.get('id')?.replace(/^eq\./,'');store.deletes.push(id);
            if(store.failDelete)return json({code:'42501',message:'Deletion denied for test'},403);
            assert.ok(store.rows.some(row=>row.id===id),'the filtered deletion must reference a real fixture UUID');
            store.rows=store.rows.filter(row=>row.id!==id);return json({id});
          }
        }
      }
      if(url.hostname==='example.com')return route.fulfill({contentType:'image/png',body:pixel});
      if(['api.themoviedb.org','graphql.anilist.co'].includes(url.hostname))providerRequests.push(url.origin+url.pathname);
      if(!['GET','OPTIONS'].includes(request.method()))unexpectedWrites.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`${base}?page=admin`);
    const panel=page.getByRole('region',{name:'Your published titles',exact:true});
    await panel.waitFor();await page.waitForFunction(()=>document.querySelectorAll('#published-titles-results .collection-card').length===16);
    await page.evaluate(()=>document.fonts.ready);
    return {context,page,panel,store};
  }
  const {context,page,panel,store}=await open(1280);
  const names=()=>panel.locator('#published-titles-results .collection-info a').allTextContents();
  const recent=panel.getByRole('region',{name:'Recently Added',exact:true});
  const recentTitles=()=>recent.locator('.collection-info a').allTextContents();
  assert.deepEqual(await recentTitles(),recentNames(fixture),'the newest ten must use created_at rather than A–Z or response order');
  assert.equal(await recent.locator('time[datetime]').count(),10);assert.equal(await recent.locator('img').count(),10);
  assert.ok((await recent.boundingBox()).y<(await panel.locator('.published-controls').boundingBox()).y,'recent additions belong above the management list');
  await recent.screenshot({path:`${directory}/recently-added-desktop.png`,animations:'disabled',caret:'hide'});
  const search=panel.getByRole('searchbox',{name:'Search published titles',exact:true});
  const typeGroup=panel.getByRole('group',{name:'Content type',exact:true});
  const categoryGroup=panel.getByRole('group',{name:'Category',exact:true});
  assert.deepEqual(await names(),expected,'default list must be A–Z, not database creation order');
  await page.locator('.details-panel input[required]').fill('Unsaved draft');
  await search.fill(' ALPHA ');assert.deepEqual(await names(),expected.slice(0,4));
  assert.deepEqual(await recentTitles(),recentNames(fixture),'recent additions must stay independent of management search/type/category filters');
  assert.equal(await page.locator('.lookup-panel input[type=search]').inputValue(),'','published-title search must not trigger metadata lookup');
  await typeGroup.getByRole('button',{name:'Movies',exact:true}).click();
  await categoryGroup.getByRole('button',{name:'Favorites',exact:true}).click();assert.deepEqual(await names(),['Alpha Movie']);
  await categoryGroup.getByRole('button',{name:'Liked',exact:true}).click();
  assert.equal(await panel.locator('#published-titles-results .collection-card').count(),0);await panel.getByText('No published titles match your filters.',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Clear filters',exact:true}).click();assert.deepEqual(await names(),expected);
  assert.equal(await search.inputValue(),'');assert.equal(await typeGroup.getByRole('button',{name:'All types',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await categoryGroup.getByRole('button',{name:'All categories',exact:true}).getAttribute('aria-pressed'),'true');
  for(const [type,,suffix] of types){
    await typeGroup.getByRole('button',{name:type,exact:true}).click();
    for(const [category,,prefix] of categories){
      await categoryGroup.getByRole('button',{name:category,exact:true}).click();assert.deepEqual(await names(),[`${prefix} ${suffix}`]);
    }
  }
  await panel.getByRole('button',{name:'Reset filters',exact:true}).click();
  await search.fill('BRAVO');await search.press('Enter');
  await typeGroup.getByRole('button',{name:'Anime',exact:true}).click();await categoryGroup.getByRole('button',{name:'Liked',exact:true}).click();
  assert.deepEqual(await names(),['bravo Anime']);
  const target=fixture.find(row=>row.title==='bravo Anime');
  const remove=panel.locator('#published-titles-results').getByRole('button',{name:'Delete bravo Anime',exact:true});
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/bravo Anime/);await dialog.dismiss();});await remove.click();
  assert.equal(store.deletes.length,0,'cancelled confirmations must not delete');
  page.once('dialog',dialog=>dialog.accept());await remove.click();
  await panel.getByRole('alert').filter({hasText:'Deletion denied for test'}).waitFor();assert.deepEqual(await names(),['bravo Anime']);
  assert.equal(await search.inputValue(),'BRAVO');assert.equal(await typeGroup.getByRole('button',{name:'Anime',exact:true}).getAttribute('aria-pressed'),'true');
  store.failDelete=false;page.once('dialog',dialog=>dialog.accept());await remove.click();
  await panel.getByText('No published titles match your filters.',{exact:true}).waitFor();
  await panel.getByText('Showing 0 of 15 titles',{exact:true}).waitFor();
  assert.deepEqual(store.deletes,[target.id,target.id],'sorting/filtering must never change the UUID passed to deletion');
  assert.deepEqual(store.rows.map(row=>row.id),fixture.filter(row=>row.id!==target.id).map(row=>row.id));
  assert.deepEqual(await recentTitles(),recentNames(store.rows),'deleting from the main list must also remove/fill the newest-ten list');
  assert.equal(await page.locator('.details-panel input[required]').inputValue(),'Unsaved draft','filtering/deleting must preserve the publication draft');
  await panel.getByRole('button',{name:'Clear filters',exact:true}).click();assert.deepEqual(await names(),expected.filter(name=>name!=='bravo Anime'));
  const recentTarget=store.rows.find(row=>row.title===recentNames(store.rows)[0]);
  const recentRemove=recent.getByRole('button',{name:`Delete ${recentTarget.title}`,exact:true});
  const deletesBefore=store.deletes.length;
  page.once('dialog',dialog=>dialog.dismiss());await recentRemove.click();assert.equal(store.deletes.length,deletesBefore);
  store.failDelete=true;page.once('dialog',dialog=>dialog.accept());await recentRemove.click();
  await panel.getByRole('alert').filter({hasText:'Deletion denied for test'}).waitFor();assert.ok((await recentTitles()).includes(recentTarget.title));
  store.failDelete=false;page.once('dialog',dialog=>dialog.accept());await recentRemove.click();
  await recent.getByText(recentTarget.title,{exact:true}).waitFor({state:'detached'});
  assert.deepEqual(await recentTitles(),recentNames(store.rows));assert.equal(await recent.locator('.collection-card').count(),10);
  assert.equal((await names()).includes(recentTarget.title),false);assert.deepEqual(store.deletes.slice(deletesBefore),[recentTarget.id,recentTarget.id]);
  assert.equal(await page.locator('.details-panel input[required]').inputValue(),'Unsaved draft');
  await panel.screenshot({path:`${directory}/admin-published-desktop.png`,animations:'disabled',caret:'hide'});
  await context.close();
  for(const width of [320,390,768]){
    const {context,page,panel}=await open(width);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,`admin tools overflow at ${width}px`);
    const controls=await panel.locator('.published-controls').boundingBox();assert.ok(controls.x>=0&&controls.x+controls.width<=width);
    const recent=panel.getByRole('region',{name:'Recently Added',exact:true});assert.deepEqual(await recent.locator('.collection-info a').allTextContents(),recentNames(fixture));
    const target=await recent.locator('.collection-delete').first().boundingBox();assert.ok(target.width>=44&&target.height>=44);
    if(width===390)await recent.screenshot({path:`${directory}/recently-added-mobile.png`,animations:'disabled',caret:'hide'});
    await panel.getByRole('searchbox',{name:'Search published titles',exact:true}).fill('alpha');
    assert.deepEqual(await panel.locator('#published-titles-results .collection-info a').allTextContents(),expected.slice(0,4));
    if(width===390)await panel.screenshot({path:`${directory}/admin-published-mobile.png`,animations:'disabled',caret:'hide'});
    await context.close();
  }
  assert.deepEqual(errors,[]);assert.deepEqual(providerRequests,[]);assert.deepEqual(unexpectedWrites,[]);
  return {alphabeticalByDefault:true,searchAndBothFilters:true,allSixteenTypeCategoryPairs:true,emptyStateAndReset:true,confirmedUuidDeletion:true,cancelledAndDeniedDeletionSafe:true,draftPreserved:true,recentTenByCreationDate:true,recentIndependentOfFilters:true,recentConfirmedUuidDeletion:true,recentRefillsAndUpdatesBothLists:true,mobileFits:true,providerRequests:0,productionWrites:0};
}
