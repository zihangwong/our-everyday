import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),edge=(await readFile(new URL('supabase/functions/place-names/index.ts',root),'utf8')).replace(/^import .*\n/,'').replace('export function','function').replace(/\nDeno\.serve[\s\S]*$/,'');

// ----- On the server: guess, search the open map, choose -----
const hit=(name,lat,lng,extra={})=>({geometry:{coordinates:[lng,lat]},properties:{name,osm_value:'mall',city:'Kuala Lumpur',country:'Malaysia',...extra}});
function helper({user={id:'u1'},guess={places:[]},picks={picks:[]},search=()=>[],status=200}={}){
  const gemini=[],photon=[],env={SUPABASE_URL:'https://unit.supabase.co',SUPABASE_ANON_KEY:'anon',EMAIL_ENTRY_ORIGINS:'https://our.test',GEMINI_API_KEY:'GEMINI-SECRET'};
  const client={auth:{getUser:async()=>user?{data:{user}}:{error:Error('bad'),data:{user:null}}},from:()=>({select:()=>({eq:()=>({limit:async()=>({data:[{diary_id:'d'}]})})})})};
  const h=vm.createContext({Request,Response,TextEncoder,AbortSignal,URL,console:{log(){},error(){}},setTimeout:f=>setTimeout(f,0)});vm.runInContext(edge,h);
  return {gemini,photon,handler:h.createPlaceNamesHandler({createClient:()=>client,env:n=>env[n],fetch:async(url,options)=>{
    if(String(url).startsWith('https://photon.komoot.io/')){photon.push({q:new URL(url).searchParams.get('q'),options});return new Response(JSON.stringify({features:search(new URL(url).searchParams.get('q'))}));}
    gemini.push(options.body);const answer=gemini.length===1?guess:picks;
    return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(answer)}]}}]}),{status});
  }})};
}
const ask=(body,headers={})=>new Request('https://unit.supabase.co/functions/v1/place-names',{method:'POST',headers:{origin:'https://our.test',authorization:'Bearer token',...headers},body:JSON.stringify(body)});
test('a typed name becomes a real point: the coordinates come from the map, not from the AI',async()=>{
  const h=helper({guess:{places:[{i:0,kind:'place',search:'Mid Valley Megamall',city:'Kuala Lumpur, Malaysia',lat:3.2,lng:101.6}]},picks:{picks:[{i:0,c:1}]},search:()=>[hit('NALE Mid Valley',3.1176,101.6776),hit('Mid Valley Megamall',3.1177,101.6774,{district:'Bangsar'}),hit('Mid Valley Megamall',3.9,101.1)]});
  const r=await h.handler(ask({locate:['谷中城'],area:'某大学附近',travel:'巴士到某站',story:'不该送出去的故事'}));
  assert.equal(r.status,200);const {spots}=await r.json();
  assert.equal(spots[0].name,'谷中城');assert.ok(!spots[0].rough);assert.notEqual(spots[0].lat,3.2);
  assert.match(h.gemini[0],/某大学附近/);assert.match(h.gemini[0],/巴士到某站/);assert.doesNotMatch(h.gemini.join(''),/不该送出去|token|u1|SECRET/);
  assert.deepEqual(h.photon.map(x=>x.q),['Mid Valley Megamall']);assert.doesNotMatch(JSON.stringify(h.photon),/某大学|某站|token|谷中城|SECRET/);
});
test('homes and unclear names are never searched; a place the map lacks is only a rough guess',async()=>{
  const h=helper({guess:{places:[{i:0,kind:'private',search:'My home'},{i:1,kind:'unknown',search:'ZUS Coffee'},{i:2,kind:'place',search:'Secret Garden',city:'KL',lat:3.12,lng:101.65},{i:9,kind:'place',search:'nobody asked',lat:1,lng:1}]}});
  const {spots}=await (await h.handler(ask({locate:['我家','Zus','秘密花园']}))).json();
  assert.deepEqual(spots,[{name:'我家',none:true},{name:'Zus',none:true},{name:'秘密花园',lat:3.12,lng:101.65,label:'Secret Garden',rough:true}]);
  assert.ok(h.photon.every(x=>/^Secret Garden/.test(x.q)));assert.equal(h.gemini.length,1);
});
test('an impossible pick or impossible coordinates never reach the map',async()=>{
  const h=helper({guess:{places:[{i:0,kind:'place',search:'A',lat:999,lng:5},{i:1,kind:'place',search:'B',lat:3,lng:101}]},picks:{picks:[{i:0,c:7},{i:1,c:-1},{i:5,c:0}]},search:()=>[hit('X',3,101)]});
  assert.deepEqual((await (await h.handler(ask({locate:['a','b']}))).json()).spots,[{name:'a',none:true},{name:'b',lat:3,lng:101,label:'B',rough:true}]);
});
test('locating asks for a member, a sensible list and quota',async()=>{
  for(const [options,request,status] of [[{user:null},ask({locate:['a']}),401],[{},ask({locate:['a']},{origin:'https://evil.test'}),403],[{},ask({locate:[]}),400],[{},ask({locate:'a'}),400],[{},ask({locate:Array(13).fill('a')}),400]]){
    const h=helper(options);assert.equal((await h.handler(request)).status,status);assert.equal(h.gemini.length+h.photon.length,0);
  }
  assert.equal((await helper({status:429}).handler(ask({locate:['a']}))).status,429);assert.equal((await helper({status:500}).handler(ask({locate:['a']}))).status,502);
});

test('a refused key is explained to the couple and logged without the key itself',async()=>{
  const lines=[],h=vm.createContext({Request,Response,TextEncoder,AbortSignal,URL,setTimeout,console:{log:(...a)=>lines.push(a.join(' ')),error:(...a)=>lines.push(a.join(' '))}});vm.runInContext(edge,h);
  const answer=(status,error)=>new Response(JSON.stringify({error}),{status}),key='AQ.secretsecretsecretsecret';
  assert.equal((await h.refusal(answer(403,{status:'PERMISSION_DENIED',message:'Consumer '+key+' is suspended'}),key))[0],503);
  assert.match((await h.refusal(answer(400,{status:'INVALID_ARGUMENT',message:'API key not valid.',details:[{reason:'API_KEY_INVALID'}]}),key))[1],/key/);
  assert.equal((await h.refusal(answer(429,{}),key))[0],429);assert.match((await h.refusal(answer(503,{}),key))[1],/很忙/);
  assert.match((await h.refusal(answer(402,{status:'RESOURCE_EXHAUSTED',message:'Your prepayment credits are depleted.'}),key))[1],/预付额度/);
  assert.match(lines[0],/403 PERMISSION_DENIED/);assert.doesNotMatch(lines.join(' '),/secret/);
});

// ----- In the page -----
const source=await readFile(new URL('maincode',root),'utf8'),plain=value=>JSON.parse(JSON.stringify(value));
function fn(name){const p=source.indexOf('function '+name+'(');assert.ok(p>0,name);return source.slice(source.slice(p-6,p)==='async '?p-6:p,source.indexOf('\n}',p)+2);}
function page(names,lists,extra={}){
  const h={state:{config:{},dates:lists.map((places,i)=>({id:'d'+i,date:'2026-11-'+String(i+1).padStart(2,'0'),places}))},...extra};vm.createContext(h);
  vm.runInContext(['ownValue','placeKey','placeBook','resolvePlaceKey','placeGroups','placePair','mergePlaces','renamePlace','placeSpot',...names].map(fn).join('\n'),h);return h;
}
test('pins that would cover each other become one, led by the most visited place',()=>{
  const h=page(['clusterPins'],[]),p=(key,x,y,n)=>({key,x,y,n});
  assert.deepEqual(plain(h.clusterPins([p('a',0,0,1),p('b',30,0,5),p('c',300,0,1)],62)).map(c=>c.items.map(i=>i.key)),[['b','a'],['c']]);
});
test('merging keeps a position, a hand-set one wins, and a new name is looked up again',()=>{
  const h=page([],[['A'],['B'],['C']]),at=(lat,by)=>({lat,lng:101,by}),spots=()=>plain(h.placeBook().spots);
  Object.assign(h.placeBook().spots,{a:at(1,'hand'),b:at(2,'ai'),c:{none:true,by:'ai'}});
  assert.equal(h.placeSpot('c'),null);h.mergePlaces('a','b');assert.deepEqual(spots(),{b:at(1,'hand'),c:{none:true,by:'ai'}});
  h.renamePlace('b','新名字');assert.ok(h.placeSpot('b'));h.renamePlace('c','清楚的名字');assert.equal(spots().c,undefined);
});
test('each place is asked about once, and a pin placed meanwhile is never replaced',async()=>{
  const sent=[],h=page(['findSpots','networkError'],[['A'],['B'],['C']],{mapSearching:false,mapMessage:'',backend:{ready:true,url:'https://x',key:'k'},sbClient:{auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}},save:()=>true,renderPlaces(){},
    fetch:async(u,o)=>{const b=JSON.parse(o.body);sent.push(b);h.placeBook().spots.b={lat:9,lng:9,by:'hand'};return new Response(JSON.stringify({spots:b.locate.map(name=>name==='C'?{name,none:true}:{name,lat:3.123456,lng:101.5,label:'X',rough:true})}));}});
  await h.findSpots(false);await h.findSpots(false);assert.equal(sent.length,1);assert.deepEqual(Object.keys(sent[0]),['locate','area','travel']);
  assert.deepEqual(plain(h.placeBook().spots),{b:{lat:9,lng:9,by:'hand'},a:{lat:3.12346,lng:101.5,label:'X',by:'ai',rough:true},c:{none:true,by:'ai'}});
  await h.findSpots(true);assert.deepEqual(sent[1].locate,['C','A']);
  h.placeBook().spots.a={lat:1,lng:1,by:'ai'};await h.findSpots('all');assert.deepEqual([...sent[2].locate].sort(),['A','C'],'changed hints look again at every AI answer, never at hand-set ones');
  h.fetch=async()=>new Response('{"error":"用完了"}',{status:429});await h.findSpots(true);assert.ok(h.placeSpot('a'),'a failed second look keeps the first answer');assert.match(h.mapMessage,/用完了/);
});
test('positions set on two phones are both kept',()=>{assert.match(source,/apart:entries,spots:entries/);});
