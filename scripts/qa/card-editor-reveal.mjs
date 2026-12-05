import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {PNG} from 'pngjs';

export async function checkCardEditorReveal({browser,base,directory,pixel,baseline=false}) {
  const origin=new URL(base).origin,errors=[],unexpectedWrites=[],contexts=[];
  const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'test-admin@example.com'};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires=Math.floor(Date.now()/1000)+86400;
  const session={access_token:`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:user.id,role:'authenticated',aud:'authenticated',exp:expires})}.local-signature`,refresh_token:'local-test-refresh',token_type:'bearer',expires_in:86400,expires_at:expires,user};
  const fixtures=['A','B'].map((suffix,index)=>({id:`93000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,title:`Gesture fixture ${suffix}`,type:'TV Show',category:'Favorite',release_year:'2024',genre:'Drama',description:'Keep the description.',note:'Keep the existing note.',poster_url:'https://example.com/gesture.png',tmdb_rating:8.5,created_at:'2026-12-04T00:00:00Z'}));
  async function open(width,admin=true) {
    const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<=800,hasTouch:width<=800,reducedMotion:'reduce'});contexts.push(context);
    if(admin)await context.addInitScript(({origin,session})=>{if(location.origin===origin)localStorage.setItem('sb-reveal-test-auth-token',JSON.stringify(session));},{origin,session});
    const store={rows:structuredClone(fixtures),writes:[],hold:null};
    await context.routeWebSocket('**',socket=>socket.close());
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method();
      const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(url.origin===origin){if(url.pathname.endsWith('watchlist-config.json'))return json({supabaseUrl:'https://reveal-test.supabase.co',supabaseAnonKey:'public-test-key',tmdbApiKey:'public-test-key'});return route.continue();}
      if(url.hostname==='reveal-test.supabase.co'){
        if(url.pathname==='/auth/v1/user'&&method==='GET')return json(user);
        if(url.pathname==='/rest/v1/watchlist_admins'&&method==='GET')return json(admin?[{user_id:user.id}]:[]);
        if(url.pathname==='/rest/v1/bundled_title_categories'&&method==='GET')return json([]);
        if(url.pathname==='/rest/v1/shows'){
          if(method==='GET')return json(url.searchParams.has('id')?store.rows.filter(row=>row.id===url.searchParams.get('id').slice(3)):store.rows);
          if(method==='PATCH'){
            assert.ok(admin);const body=request.postDataJSON();assert.deepEqual(Object.keys(body),['category']);store.writes.push(body);
            if(store.hold)await store.hold;
            const row=store.rows.find(row=>row.id===url.searchParams.get('id')?.slice(3));assert.ok(row);row.category=body.category;return json(row);
          }
        }
      }
      if(['example.com','image.tmdb.org','s4.anilist.co'].includes(url.hostname))return route.fulfill({contentType:'image/png',body:pixel});
      if(url.hostname==='api.themoviedb.org')return json({results:[]});
      if(!['GET','OPTIONS'].includes(method))unexpectedWrites.push(`${method} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    const home=async()=>{
      await page.goto(base);await page.getByRole('textbox',{name:'Search titles',exact:true}).fill('Gesture fixture');
      await page.waitForFunction(()=>document.querySelectorAll('.card').length===2);
      if(admin)await page.waitForFunction(()=>document.querySelectorAll('.card-rerank').length===2);
      await page.evaluate(()=>document.fonts.ready);await page.locator('.card').first().scrollIntoViewIfNeeded();
      await page.locator('.card .poster-image[data-loaded=true]').first().waitFor();await page.mouse.move(0,0);
    };
    await home();return {context,page,store,home};
  }
  const card=(page,suffix='A')=>page.locator('.card').filter({has:page.getByRole('link',{name:`Gesture fixture ${suffix}`,exact:true})});
  const control=(page,suffix='A')=>card(page,suffix).locator('.card-rerank');
  const opacity=(page,suffix='A')=>control(page,suffix).evaluate(element=>Number(getComputedStyle(element).opacity));
  const hidden=async(page)=>{assert.equal(await opacity(page),0);assert.equal(await opacity(page,'B'),0);};
  const tick=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  async function touch(context,page,target,duration=560,{move=false,cancel=false}={}) {
    const session=await context.newCDPSession(page),box=await target.boundingBox(),point={x:Math.round(box.x+box.width/2),y:Math.round(box.y+Math.min(box.height/2,80))};
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    if(move){await page.waitForTimeout(80);await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x,y:point.y+50}]});}
    await page.waitForTimeout(duration);
    await session.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});await session.detach();
  }
  async function appearance(page,width,admin) {
    const target=card(page),name=`appearance-${admin?'admin':'visitor'}-${width}`;
    const metrics=await target.evaluate(element=>{
      const root=element.getBoundingClientRect();
      return Object.fromEntries(['.poster-link','.poster-wrap','.poster-image','.card-title-link','.card-meta','.card-rating','.card-note'].map(selector=>{const node=element.querySelector(selector),box=node.getBoundingClientRect(),style=getComputedStyle(node);return [selector,{x:box.x-root.x,y:box.y-root.y,width:box.width,height:box.height,font:style.font,color:style.color,margin:style.margin,padding:style.padding,border:style.border,borderRadius:style.borderRadius,objectFit:style.objectFit,href:node.getAttribute('href')}];}));
    });
    const shot=await target.screenshot({animations:'disabled',caret:'hide'}),path=`${directory}/${name}`;
    if(baseline){assert.ok(!existsSync(`${path}.json`),'never overwrite a pre-change card capture');writeFileSync(`${path}.json`,JSON.stringify(metrics));writeFileSync(`${path}.png`,shot);return false;}
    if(!existsSync(`${path}.json`))return false;
    assert.deepEqual(metrics,JSON.parse(readFileSync(`${path}.json`)),'card layout/metadata/link styles must not change');
    const before=PNG.sync.read(readFileSync(`${path}.png`)),after=PNG.sync.read(shot);assert.equal(before.width,after.width);assert.equal(before.height,after.height);
    // Only the specifically requested pencil visibility may differ. Compare
    // every other pixel, including all visitor-card pixels, without tolerance.
    const side=width<=800?56:48;let changed=0;
    for(let y=0;y<before.height;y++)for(let x=0;x<before.width;x++){
      if(admin&&x<side&&y<side)continue;
      const offset=(y*before.width+x)*4;
      for(let channel=0;channel<4;channel++)if(before.data[offset+channel]!==after.data[offset+channel]){changed++;break;}
    }
    assert.equal(changed,0,`card appearance changed outside the pencil slot (${width}px, admin=${admin})`);
    return true;
  }
  let compared=0;
  try {
    for(const width of [320,390,768,1280])for(const admin of [false,true]){
      const fixture=await open(width,admin),{page,context,home,store}=fixture;
      if(await appearance(page,width,admin))compared++;
      if(baseline){await context.close();continue;}
      if(!admin){assert.equal(await page.locator('.card-rerank').count(),0);await card(page).hover();assert.equal(await page.locator('.card-rerank').count(),0);await context.close();continue;}
      await hidden(page);
      if(width>800){
        await card(page).hover();assert.equal(await opacity(page),1);assert.equal(await opacity(page,'B'),0);
        await card(page,'B').hover();assert.equal(await opacity(page),0);assert.equal(await opacity(page,'B'),1);
        await page.mouse.move(0,0);await hidden(page);
        await card(page).locator('.poster-link').evaluate(element=>element.focus({preventScroll:true}));await page.keyboard.press('Tab');
        assert.equal(await control(page).locator('select').evaluate(element=>element===document.activeElement),true);assert.equal(await opacity(page),1);assert.equal(await opacity(page,'B'),0);
        await page.keyboard.press('Escape');await hidden(page);
        await card(page).hover();await control(page).locator('select').click();await page.keyboard.press('Escape');await page.mouse.move(0,0);await hidden(page);
        let release;store.hold=new Promise(resolve=>{release=resolve;});
        await card(page).hover();await control(page).locator('select').selectOption('Liked');await page.getByText(/Saving .*Gesture fixture A/).waitFor();
        assert.equal(await opacity(page),.7);assert.equal(await opacity(page,'B'),0,'saving must not reveal controls on other cards');
        await page.mouse.move(0,0);await hidden(page);store.hold=null;release();await page.getByText('Gesture fixture A · TV Shows → Liked saved.',{exact:true}).waitFor();
        await page.mouse.move(0,0);await hidden(page);assert.equal(store.writes.length,1);
      } else {
        const original=page.url();
        // Tapping the hidden icon's old hit area must follow the normal link.
        const box=await control(page).boundingBox();await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
        await page.waitForURL(url=>url.searchParams.get('page')==='title');await home();
        const beforeScroll=await page.evaluate(()=>scrollY);await touch(context,page,card(page).locator('.poster-link'),160,{move:true});await page.waitForTimeout(380);
        assert.equal(page.url(),original);await hidden(page);assert.notEqual(await page.evaluate(()=>scrollY),beforeScroll,'native touch scrolling must not be prevented');
        await card(page).scrollIntoViewIfNeeded();await touch(context,page,card(page).locator('.poster-link'),160,{cancel:true});await page.waitForTimeout(380);await hidden(page);
        await touch(context,page,card(page).locator('.poster-link'));assert.equal(page.url(),original);assert.equal(await opacity(page),1);assert.equal(await opacity(page,'B'),0);assert.equal(store.writes.length,0);
        await touch(context,page,card(page,'B').locator('.poster-link'));assert.equal(await opacity(page),0);assert.equal(await opacity(page,'B'),1,'a new hold reveals only its own card');
        await page.getByRole('textbox',{name:'Search titles',exact:true}).tap();await hidden(page);
        await card(page).scrollIntoViewIfNeeded();await touch(context,page,card(page).locator('.poster-link'));assert.equal(await opacity(page),1);
        await page.evaluate(()=>scrollBy(0,30));await tick(page);await hidden(page);
        await card(page).scrollIntoViewIfNeeded();await touch(context,page,card(page).locator('.poster-link'));
        if(width===390){await control(page).waitFor();await card(page).screenshot({path:`${directory}/long-press-control.png`,animations:'disabled'});await page.waitForFunction(()=>getComputedStyle(document.querySelector('.card-rerank')).opacity==='0',{},{timeout:5000});await hidden(page);await touch(context,page,card(page).locator('.poster-link'));}
        await control(page).locator('select').tap();await control(page).locator('select').selectOption('Liked');await page.keyboard.press('Escape');
        await page.getByText('Gesture fixture A · TV Shows → Liked saved.',{exact:true}).waitFor();assert.equal(store.writes.length,1);await hidden(page);
        // Removing a held card must clean up its delayed reveal/listeners.
        await home();const session=await context.newCDPSession(page),poster=await card(page).locator('.poster-link').boundingBox();
        await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:poster.x+20,y:poster.y+30}]});
        await page.getByRole('textbox',{name:'Search titles',exact:true}).fill('Gesture fixture B');await page.waitForTimeout(560);
        await session.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await session.detach();
        assert.equal(await card(page).count(),0);assert.equal(await opacity(page,'B'),0);assert.equal(store.writes.length,1);
      }
      await context.close();
    }
    assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
    if(baseline)return {baseline:true,appearanceCaptures:8,productionWrites:0};
    return {baseline,appearanceComparisons:compared,desktopHoverOnly:true,oneCardAtATime:true,keyboardAccess:true,mobileLongPressOnly:true,normalTapsAndScrolling:true,cancelAndOutsideDismiss:true,autoDismiss:true,nativeCategorySave:true,noSavingIconLeak:true,unmountCleanup:true,visitorsUnchanged:true,productionWrites:0};
  } finally {for(const context of contexts)await context.close();}
}
