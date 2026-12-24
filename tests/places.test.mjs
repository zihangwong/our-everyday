import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../maincode',import.meta.url),'utf8');
function fn(name){const p=source.indexOf('function '+name+'(');assert.ok(p>0,name);return source.slice(p,source.indexOf('\n}',p)+2);}
const plain=value=>JSON.parse(JSON.stringify(value));
const PLACES=['ownValue','placeKey','placeBook','resolvePlaceKey','placeGroups','memoryPlaces','placePair','mergePlaces','splitPlace','keepPlacesApart','renamePlace','editDistance','placesLookAlike','placeSuggestions'];
function diary(lists,placeBook){
  const h={state:{config:placeBook?{placeBook}:{},dates:lists.map((places,i)=>({id:'d'+i,date:'2026-11-'+String(i+1).padStart(2,'0'),places}))},placeHints:[]};
  vm.createContext(h);vm.runInContext(PLACES.map(fn).join('\n'),h);return h;
}
const names=h=>plain(h.placeGroups()).map(g=>g.name+'×'+g.dates.length);

test('capitals, spaces, full-width letters and punctuation never make a second place',()=>{
  assert.deepEqual(names(diary([['1U'],['1u'],[' 1 u '],['１Ｕ'],['1-U']])),['1U×5']);
  assert.deepEqual(names(diary([['1 Utama'],['1utama'],['1 UTAMA']])),['1 Utama×3']);
  assert.deepEqual(names(diary([['Café Lumière'],['cafe lumiere']])).length,1);
  assert.deepEqual(names(diary([['吉隆坡'],['双威'],['吉隆坡']])),['吉隆坡×2','双威×1']);
});
test('one memory counts once even when it names the same place twice',()=>{
  const h=diary([['1u','1U','KLCC']]);assert.deepEqual(names(h),['1U×1','KLCC×1']);assert.deepEqual(plain(h.memoryPlaces(h.state.dates[0])).map(p=>p.name),['1U','KLCC']);
});
test('1U is suggested as 1 Utama, and one confirmation joins every old and future spelling',()=>{
  const h=diary([['1u'],['1U'],['1 Utama'],['KLCC']]);
  assert.deepEqual(plain(h.placeSuggestions()).map(s=>[s.a.name,s.b.name].sort()),[['1 Utama','1U']]);
  h.mergePlaces('1u','1utama');assert.deepEqual(names(h),['1 Utama×3','KLCC×1']);assert.equal(h.placeSuggestions().length,0);
  h.state.dates.push({id:'new',date:'2026-12-01',places:['1 u']});assert.deepEqual(names(h),['1 Utama×4','KLCC×1']);
  assert.deepEqual(plain(h.placeGroups()[0].aliases).map(a=>a.name),['1U'],'what was typed stays visible and can be separated again');
});
test('a wrong merge can be undone and is not suggested again',()=>{
  const h=diary([['Pavilion'],['Pavilion Bukit Jalil']]);assert.equal(h.placeSuggestions().length,1);
  h.mergePlaces('pavilion','pavilionbukitjalil');assert.equal(h.placeGroups().length,1);
  h.splitPlace('pavilion');assert.equal(h.placeGroups().length,2);assert.equal(h.placeSuggestions().length,0);
  const other=diary([['Pavilion'],['Pavilion Bukit Jalil']]);other.keepPlacesApart('pavilion','pavilionbukitjalil');assert.equal(other.placeSuggestions().length,0);assert.equal(other.placeGroups().length,2);
});
test('unrelated or merely short names are not suggested; a small typo is',()=>{
  assert.equal(diary([['KLCC'],['KL'],['海边'],['公园'],['Ikea'],['Aeon']]).placeSuggestions().length,0);
  assert.equal(diary([['Pavillion KL'],['Pavilion KL']]).placeSuggestions().length,1);
});
test('the helper finds names that letters cannot connect, and unknown names from it are ignored',()=>{
  const h=diary([['谷中城'],['Mid Valley'],['KLCC']]);assert.equal(h.placeSuggestions().length,0);
  h.placeHints=[['谷中城','Mid Valley'],['KLCC','不存在的地方']];const s=plain(h.placeSuggestions());assert.equal(s.length,1);assert.equal(s[0].ai,true);
});
test('renaming keeps every spelling together; typing the new name later lands in the same place',()=>{
  const h=diary([['1u'],['KLCC']]);h.renamePlace('1u','One Utama');assert.deepEqual(names(h).sort(),['KLCC×1','One Utama×1']);
  h.state.dates.push({id:'x',date:'2026-12-02',places:['one utama']});assert.deepEqual(names(h),['One Utama×2','KLCC×1']);
  h.renamePlace('klcc','1u');assert.equal(h.placeGroups().length,1,'a name that already belongs to another place joins it');
});
test('chains and circles of merges always settle; odd names are only text',()=>{
  const h=diary([['A1'],['B2'],['C3'],['constructor'],['__proto__'],['!!!']]);
  h.mergePlaces('a1','b2');h.mergePlaces('b2','c3');h.mergePlaces('c3','a1');
  const groups=plain(h.placeGroups());assert.equal(groups.length,4);assert.equal(groups[0].dates.length,3);
  h.state.config.placeBook.same={a1:'b2',b2:'a1'};assert.ok(h.placeGroups().length>=1);
});
test('place decisions from two phones merge instead of replacing each other',()=>{
  const m={};vm.createContext(m);vm.runInContext(['recordMedia','cleanMedia','sameValue','mergeLists','mergeFields','mergeDocuments'].map(fn).join('\n'),m);
  const doc=config=>({config,dates:[],messages:[],proposals:[],meta:{}});
  let r=plain(m.mergeDocuments(doc({}),doc({placeBook:{same:{a:'b'},names:{},apart:{}}}),doc({placeBook:{same:{c:'d'},names:{b:'名字'},apart:{}}})));
  assert.deepEqual(r.document.config.placeBook,{same:{a:'b',c:'d'},names:{b:'名字'},apart:{}});
  r=plain(m.mergeDocuments(doc({placeBook:{same:{a:'b',c:'d'}}}),doc({placeBook:{same:{c:'d'}}}),doc({placeBook:{same:{a:'b',c:'d',e:'f'}}})));
  assert.deepEqual(r.document.config.placeBook.same,{c:'d',e:'f'});
});

// ----- The Supabase function that asks Gemini -----
const edge=(await readFile(new URL('../supabase/functions/place-names/index.ts',import.meta.url),'utf8')).replace(/^import .*\n/,'').replace('export function','function').replace(/\nDeno\.serve[\s\S]*$/,'');
function helper({user={id:'u1'},member=true,key='GEMINI-SECRET',reply={groups:[[0,1]]},status=200}={}){
  const sent=[];const env={SUPABASE_URL:'https://unit.supabase.co',SUPABASE_ANON_KEY:'anon',EMAIL_ENTRY_ORIGINS:'https://our.test',GEMINI_API_KEY:key};
  const client={auth:{getUser:async()=>user?{data:{user}}:{error:Error('bad'),data:{user:null}}},from:()=>({select:()=>({eq:()=>({limit:async()=>({data:member?[{diary_id:'d'}]:[]})})})})};
  const h=vm.createContext({Request,Response,TextEncoder,AbortSignal,console:{log(){},error(){}}});vm.runInContext(edge,h);
  return {sent,handler:h.createPlaceNamesHandler({createClient:()=>client,env:n=>env[n],fetch:async(url,options)=>{sent.push({url,options});return new Response(JSON.stringify({candidates:[{content:{parts:[{text:typeof reply==='string'?reply:JSON.stringify(reply)}]}}]}),{status});}})};
}
const ask=(body,headers={})=>new Request('https://unit.supabase.co/functions/v1/place-names',{method:'POST',headers:{origin:'https://our.test','content-type':'application/json',authorization:'Bearer token',...headers},body:JSON.stringify(body)});
test('the helper sends only place names to Gemini and returns only names it was given',async()=>{
  const h=helper({reply:{groups:[[0,1],[2],[1,99],['x',0]]}}),r=await h.handler(ask({names:['谷中城','Mid Valley','KLCC'],story:'不该送出去的故事'})),data=await r.json();
  assert.equal(r.status,200);assert.deepEqual(data.groups,[['谷中城','Mid Valley']]);
  assert.match(h.sent[0].url,/generativelanguage\.googleapis\.com/);assert.doesNotMatch(h.sent[0].url,/SECRET/);assert.equal(h.sent[0].options.headers['x-goog-api-key'],'GEMINI-SECRET');
  assert.doesNotMatch(h.sent[0].options.body,/不该送出去|token|u1/);assert.doesNotMatch(JSON.stringify(data),/SECRET/);
});
test('strangers, outside pages and bad requests never reach Gemini',async()=>{
  for(const [options,request,status] of [[{user:null},ask({names:['a','b']}),401],[{member:false},ask({names:['a','b']}),403],[{},ask({names:['a','b']},{origin:'https://evil.test'}),403],[{},ask({names:'a'}),400],[{},ask({names:['a']}),400],[{},ask({names:Array(81).fill('a')}),400],[{key:''},ask({names:['a','b']}),503]]){
    const h=helper(options),r=await h.handler(request);assert.equal(r.status,status);assert.equal(h.sent.length,0);
  }
});
test('a full quota or an unreadable answer is reported without details',async()=>{
  assert.equal((await helper({status:429}).handler(ask({names:['a','b']}))).status,429);
  const r=await helper({reply:'not json'}).handler(ask({names:['a','b']}));assert.equal(r.status,502);assert.doesNotMatch(await r.text(),/SECRET|not json/);
});
