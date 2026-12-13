import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../maincode',import.meta.url),'utf8');
function fn(name){const p=source.indexOf('function '+name+'(');assert.ok(p>0,name);return source.slice(source.slice(p-6,p)==='async '?p-6:p,source.indexOf('\n}',p)+2);}
const plain=value=>JSON.parse(JSON.stringify(value));
const MERGE=['recordMedia','cleanMedia','sameValue','mergeLists','mergeFields','mergeDocuments'];
const pure={};vm.createContext(pure);vm.runInContext(MERGE.map(fn).join('\n'),pure);
const merge=(base,mine,theirs)=>plain(pure.mergeDocuments(base,mine,theirs));
const day=(id,extra={})=>({id,date:'2026-11-08',title:id,mood:'开心',story:'原文',places:['吉隆坡'],media:[],photos:[],...extra});
const doc=(dates,extra={})=>({config:{myName:'甲',herName:'乙'},dates,messages:[],proposals:[],meta:{updatedAt:'t'},...extra});
// Postgres jsonb returns object keys in its own order; the merge must not read that as an edit.
const reorder=v=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().reverse().map(k=>[k,reorder(v[k])])):v;

test('different memories written on two phones are both kept',()=>{
  const base=doc([day('a')]),r=merge(base,doc([day('mine'),day('a')]),reorder(doc([day('theirs'),day('a')])));
  assert.deepEqual(r.document.dates.map(d=>d.id).sort(),['a','mine','theirs']);assert.equal(r.conflicts.length,0);
});
test('different fields of one memory merge without asking',()=>{
  const base=doc([day('a')]),r=merge(base,doc([day('a',{story:'我补了一句'})]),reorder(doc([day('a',{mood:'甜',favorite:true})])));
  const d=r.document.dates[0];assert.equal(d.story,'我补了一句');assert.equal(d.mood,'甜');assert.equal(d.favorite,true);assert.equal(r.conflicts.length,0);
});
test('a delete wins over an untouched copy, but never over an edit',()=>{
  const base=doc([day('a'),day('b')]);
  assert.deepEqual(merge(base,doc([day('b')]),reorder(base)).document.dates.map(d=>d.id),['b']);
  assert.deepEqual(merge(base,plain(base),doc([day('b')])).document.dates.map(d=>d.id),['b']);
  const kept=merge(base,doc([day('b')]),doc([day('a',{story:'对方刚写的'}),day('b')]));
  assert.equal(kept.document.dates.find(d=>d.id==='a').story,'对方刚写的');
});
test('photos, places and captions merge inside one memory',()=>{
  const photo=(id,extra={})=>({id,kind:'image',caption:'',...extra});
  const base=doc([day('a',{media:[photo('p1'),photo('p2')]})]);
  const r=merge(base,doc([day('a',{media:[photo('p1',{caption:'我写的说明'}),photo('p2'),photo('mine')],places:['吉隆坡','公园']})]),reorder(doc([day('a',{media:[photo('p1'),photo('theirs')],places:['吉隆坡','海边']})])));
  const d=r.document.dates[0];
  assert.deepEqual(d.media.map(m=>m.id).sort(),['mine','p1','theirs']);assert.equal(d.media.find(m=>m.id==='p1').caption,'我写的说明');
  assert.deepEqual(d.places.slice().sort(),['公园','吉隆坡','海边'].sort());assert.equal(r.conflicts.length,0);
});
test('the same words changed on both phones are reported with both versions',()=>{
  const base=doc([day('a',{media:[{id:'p',kind:'image',caption:'旧'}]})]);
  const r=merge(base,doc([day('a',{story:'我的版本',media:[{id:'p',kind:'image',caption:'我的说明'}]})]),doc([day('a',{story:'对方版本',media:[{id:'p',kind:'image',caption:'对方说明'}]})]));
  assert.deepEqual(r.conflicts.map(c=>[c.id,c.mediaId||'',c.field,c.mine,c.theirs]),[['a','','story','我的版本','对方版本'],['a','p','caption','我的说明','对方说明']]);
  assert.equal(merge(base,doc([day('a',{story:'一样'})]),doc([day('a',{story:'一样'})])).conflicts.length,0);
});
test('without a remembered base nothing is thrown away',()=>{
  const r=merge(null,doc([day('mine'),day('a')]),reorder(doc([day('theirs'),day('a')])));
  assert.deepEqual(r.document.dates.map(d=>d.id).sort(),['a','mine','theirs']);assert.equal(r.conflicts.length,0);
});
test('letters from both people survive and settings merge by field',()=>{
  const base=doc([],{messages:[{id:'m1',text:'旧信',at:'1'}]});
  const mine=doc([],{messages:[{id:'m1',text:'旧信',at:'1'},{id:'m2',text:'我写',at:'2'}],config:{myName:'新名字',herName:'乙'}});
  const theirs=doc([],{messages:[{id:'m1',text:'旧信',at:'1'},{id:'m3',text:'对方写',at:'3'}],config:{myName:'甲',herName:'乙',spotifyUrl:'歌'}});
  const r=merge(base,mine,theirs);assert.deepEqual(r.document.messages.map(m=>m.id).sort(),['m1','m2','m3']);assert.equal(r.document.config.myName,'新名字');assert.equal(r.document.config.spotifyUrl,'歌');
});

// Two complete devices running the real push, pull and merge code against one revision-checked cloud.
function cloud(document){
  const c={document:plain(document),revision:1,saves:0};
  c.client={rpc:async(name,a)=>{if(a.p_revision!==c.revision)return{error:Error('DIARY_CONFLICT')};c.document=reorder(plain(a.p_document));c.revision++;c.saves++;return{data:c.revision};},
    from:()=>({select:()=>({eq:()=>({single:async()=>({data:{document:plain(c.document),revision:c.revision}})})})})};return c;
}
function device(server,extra={}){
  const store=new Map(),d={console,URL,Map,Set,mediaCache:new Map(),cloudBusy:false,cloudOperation:'',cloudTransfer:{},notices:[],opened:0,online:true,
    DEFAULT_STATE:{config:{myName:'我',herName:'你',meetDate:'',togetherDate:'',spotifyUrl:'',sync:{on:false}}},BASE_KEY:'base',
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    backend:{url:'https://p.supabase.co',space:'s',user:'u',revision:0,ready:false,dirty:false,status:'',uploads:{},conflicts:[]},
    toast(t){d.notices.push(t);},renderAll(){},renderCloudUI(){},persistBackend(){},persistConfigOnly:()=>true,hydrateMedia:async()=>{},scheduleCloudPush(){},arrivals:[],announceArrivals(before){d.arrivals.push(d.state.dates.filter(x=>!before.dates.some(y=>y.id===x.id)).map(x=>x.id));},
    openConflictPicker(){d.opened++;},memoryEditorOpen:()=>false,getSupabase:async()=>{if(!d.online)throw new TypeError('Failed to fetch');return server.client;},
    state:{config:{sync:{}},dates:[],messages:[],proposals:[],meta:{updatedAt:''}},...extra};
  vm.createContext(d);vm.runInContext([...MERGE,'normalizeState','sharedState','saveSyncBase','loadSyncBase','activeConflicts','conflictStatus','networkError','friendlyCloudError','rememberUploaded','prepareCloudDocument','mergeRemoteChanges','cloudPush','cloudPull','applyConflictChoice'].map(fn).join('\n'),d);
  d.edit=change=>{change(d.state);d.state.meta.updatedAt=String(Math.random());d.backend.dirty=true;};return d;
}
test('two phones edit at the same time and both end up with everything',async()=>{
  const server=cloud(doc([day('a')])),one=device(server),two=device(server);await one.cloudPull(true);await two.cloudPull(true);
  one.edit(s=>s.dates.unshift(day('from-one')));two.edit(s=>{s.dates.unshift(day('from-two'));s.dates.find(d=>d.id==='a').mood='甜';});
  assert.equal(await one.cloudPush(),true);assert.equal(await two.cloudPush(),true);await one.cloudPull();
  for(const d of [one,two]){assert.deepEqual(plain(d.state.dates.map(x=>x.id)).sort(),['a','from-one','from-two']);assert.equal(d.state.dates.find(x=>x.id==='a').mood,'甜');assert.equal(d.backend.dirty,false);assert.equal(d.backend.status,'');}
  assert.deepEqual(plain(two.arrivals),[['from-one']]);assert.deepEqual(plain(one.arrivals),[['from-two']],'each phone hears about the other one, never about its own page or the first load');
});
test('a memory deleted on one phone stays deleted after the other phone syncs a separate edit',async()=>{
  const server=cloud(doc([day('a'),day('b')])),one=device(server),two=device(server);await one.cloudPull(true);await two.cloudPull(true);
  one.edit(s=>{s.dates=s.dates.filter(d=>d.id!=='a');});two.edit(s=>{s.dates.find(d=>d.id==='b').story='改过';});
  await one.cloudPush();await two.cloudPush();await one.cloudPull();
  assert.deepEqual(server.document.dates.map(d=>d.id),['b']);assert.equal(one.state.dates[0].story,'改过');
});
test('when both changed the same story the second phone asks first and uploads nothing until a choice is made',async()=>{
  const server=cloud(doc([day('a')])),one=device(server),two=device(server);await one.cloudPull(true);await two.cloudPull(true);
  one.edit(s=>{s.dates[0].story='一号写的';});two.edit(s=>{s.dates[0].story='二号写的';s.dates[0].title='二号标题';});
  await one.cloudPush();assert.equal(await two.cloudPush(),false);assert.equal(two.opened,1);assert.match(two.backend.status,/1 处/);
  assert.equal(await two.cloudPush(),false);assert.equal(server.document.dates[0].story,'一号写的');
  two.applyConflictChoice(two.activeConflicts()[0],'both');two.backend.conflicts=[];two.backend.status='';
  assert.equal(await two.cloudPush(),true);assert.equal(server.document.dates[0].story,'二号写的\n\n一号写的');assert.equal(server.document.dates[0].title,'二号标题');
});
test('opening the editor postpones both reading and merging, so a form never overwrites newer words',async()=>{
  const server=cloud(doc([day('a')])),one=device(server);await one.cloudPull(true);server.document.dates[0].story='新的';server.revision++;
  one.memoryEditorOpen=()=>true;await one.cloudPull();assert.equal(one.state.dates[0].story,'原文');
  one.memoryEditorOpen=()=>false;await one.cloudPull();assert.equal(one.state.dates[0].story,'新的');
});
test('photos that finished uploading are remembered when a later one fails',async()=>{
  const server=cloud(doc([])),uploads=[];let broken=true;
  const one=device(server,{assetStore:async()=>new Blob(['x'],{type:'image/jpeg'}),validateMediaFile(){},uploadMediaBlob:async(_,m)=>{if(broken&&m.id==='p3')throw new TypeError('Load failed');uploads.push(m.id);return's/'+m.id+'.jpg';}});
  await one.cloudPull(true);one.edit(s=>s.dates.push(day('a',{media:['p1','p2','p3'].map(id=>({id,kind:'image',localKey:id,name:id+'.jpg',caption:''}))})));
  assert.equal(await one.cloudPush(),false);assert.match(one.backend.status,/连不上云端.*p3\.jpg/);assert.doesNotMatch(one.backend.status,/Load failed/);assert.equal(one.backend.dirty,true);
  broken=false;assert.equal(await one.cloudPush(),true);assert.deepEqual(uploads,['p1','p2','p3']);assert.equal(server.document.dates[0].media.every(m=>m.cloud),true);
});
test('losing the network explains itself in Chinese, and keeps the edit for the next try',async()=>{
  const server=cloud(doc([])),one=device(server);await one.cloudPull(true);
  one.edit(s=>s.dates.push(day('a')));one.online=false;assert.equal(await one.cloudPush(),false);
  assert.match(one.backend.status,/连不上云端/);assert.match(one.backend.status,/已存在这台设备/);assert.equal(one.notices.length,1);
  await one.cloudPush();assert.equal(one.notices.length,1,'the same notice is not repeated on every retry');
  one.online=true;assert.equal(await one.cloudPush(),true);assert.equal(server.document.dates.length,1);
});
