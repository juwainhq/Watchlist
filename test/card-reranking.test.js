import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cardRankingKey,canRankCard,cardCategoryLabel,cardRankingError,rankedAnimeBatch} from '../src/cardReranking.js';
import {findBundledTitle,mergeCollection} from '../src/collection.js';

const id='60000000-0000-4000-8000-000000000001';
const saved={id,type:'Anime',title:'A saved story',group:'Liked',poster:'https://example.com/art.jpg',malScore:9,note:'Keep this'};
const seed=findBundledTitle('TV Shows','Psych');
const access={admin:{status:'signed-in'},titlesReady:true,bundledReady:true};

test('card editing requires verified admin membership and live data for that identity type',()=>{
  for(const admin of [null,{}, {status:'signed-out'},{status:'unauthorized'},{status:'error'},{status:'setup'}])for(const item of [saved,seed])assert.equal(canRankCard(item,{...access,admin}),false);
  assert.equal(canRankCard(saved,access),true);assert.equal(canRankCard(seed,access),true);
  assert.equal(canRankCard(saved,{...access,titlesReady:false}),false);assert.equal(canRankCard(seed,{...access,bundledReady:false}),false);
  assert.equal(canRankCard(saved,{...access,bundledReady:false}),true);assert.equal(canRankCard(seed,{...access,titlesReady:false}),true);
  for(const item of [null,{...saved,id:'bad'}, {...saved,type:'Unknown'},{...saved,group:'Favorite'},{...seed,title:'Not bundled'}])assert.equal(canRankCard(item,access),false);
});

test('card identities distinguish UUID namesakes and exact bundled type/title combinations',()=>{
  assert.equal(cardRankingKey(saved),`saved:${id}`);
  assert.notEqual(cardRankingKey({...saved,title:'Psych',type:'TV Shows'}),cardRankingKey(seed));
  assert.equal(cardRankingKey({...seed,group:'Disliked'}),cardRankingKey(seed));
  assert.notEqual(cardRankingKey(seed),cardRankingKey(findBundledTitle('Movies','Leap Year')));
  for(const item of [undefined,{...seed,id:''},{...seed,type:'__proto__'},{type:'TV Shows',title:'__proto__'}])assert.equal(cardRankingKey(item),null);
});

test('the card editor uses exact singular labels and truthful denied/unconfirmed messages',()=>{
  assert.deepEqual(['Favorites','Liked','Decent','Disliked'].map(cardCategoryLabel),['Favorite','Liked','Decent','Disliked']);
  assert.match(cardRankingError({code:'42501'}),/not saved.*admin session/);
  assert.match(cardRankingError({code:'PGRST301'}),/not saved.*admin session/);
  assert.match(cardRankingError({message:'Timed out'}),/Couldn’t confirm.*Timed out/);
  assert.match(cardRankingError(null),/Couldn’t confirm/);
});

test('a moved Anime card is revealed inside the existing batch instead of rendering hundreds of prior entries',()=>{
  const items=Array.from({length:420},(_,index)=>({...saved,id:`60000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,title:`Story ${index}`}));
  const snapshot=JSON.stringify(items),target=items[419];
  assert.equal(rankedAnimeBatch(items,30,null).length,30);
  const page=rankedAnimeBatch(items,30,target);assert.equal(page.length,30);assert.equal(page[0],target);
  assert.equal(new Set(page.map(cardRankingKey)).size,30);assert.equal(JSON.stringify(items),snapshot);
  assert.deepEqual(rankedAnimeBatch(items,0,target),[target]);
  assert.equal(rankedAnimeBatch(items,31,target).length,31);
  assert.deepEqual(rankedAnimeBatch(items,420,target),items,'normal ordering resumes once the batch reaches the target');
  assert.deepEqual(rankedAnimeBatch(items,30,items[0]),items.slice(0,30));
});

test('the reveal path cannot duplicate titles, bring back a deleted card, or invent an invalid identity',()=>{
  const items=[saved];
  assert.deepEqual(rankedAnimeBatch(items,30,{...saved,id:'60000000-0000-4000-8000-000000000002'}),items);
  assert.deepEqual(rankedAnimeBatch([],30,saved),[]);assert.deepEqual(rankedAnimeBatch(items,0,{type:'Unknown'}),[]);
  const moved=mergeCollection([{...saved,group:'Disliked'}],[{...seed,group:'Decent'}]);
  assert.equal(Object.values(moved.Anime).flat().filter(item=>item.id===id).length,1);
  assert.equal(moved.Anime.Disliked.find(item=>item.id===id).malScore,9);
  assert.equal(moved['TV Shows'].Decent.find(item=>item.title==='Psych').note,seed.note);
});

test('card controls remain separate from links, use native exact options, and are gated above each card',()=>{
  const component=readFileSync('src/CardRanking.jsx','utf8'),groups=readFileSync('src/CollectionGroups.jsx','utf8'),hook=readFileSync('src/useCardReranking.js','utf8');
  assert.match(component,/<select\b/);assert.match(component,/myTakeOptions\.map/);assert.doesNotMatch(component,/<a\b/);
  assert.match(groups,/canEdit && <CardCategoryControl/);assert.match(groups,/canRankCard\(item,ranking\)/);
  assert.match(hook,/saveTitleCategory\(item,group\)/);assert.match(hook,/lock\.current/);assert.match(hook,/operation\.epoch===epoch\.current/);
  assert.match(hook,/adminRef\.current=null;epoch\.current\+\+/);
});
