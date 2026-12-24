import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),source=await readFile(new URL('maincode',root),'utf8');
const edge=(await readFile(new URL('supabase/functions/place-names/index.ts',root),'utf8')).replace(/^import .*\n/,'').replace('export function','function').replace(/\nDeno\.serve[\s\S]*$/,'');
function fn(name){const p=source.indexOf('function '+name+'(');assert.ok(p>0,name);return source.slice(source.slice(p-6,p)==='async '?p-6:p,source.indexOf('\n}',p)+2);}
const plain=value=>JSON.parse(JSON.stringify(value));

// ----- On the server -----
function helper({user={id:'u1'},member=true,reply={text:'亲爱的小雨：\r\n今天很想你。'},status=200}={}){
  const sent=[],env={SUPABASE_URL:'https://unit.supabase.co',SUPABASE_ANON_KEY:'anon',EMAIL_ENTRY_ORIGINS:'https://our.test',GEMINI_API_KEY:'GEMINI-SECRET'};
  const client={auth:{getUser:async()=>user?{data:{user}}:{error:Error('bad'),data:{user:null}}},from:()=>({select:()=>({eq:()=>({limit:async()=>({data:member?[{diary_id:'d'}]:[]})})})})};
  const h=vm.createContext({Request,Response,TextEncoder,AbortSignal,console:{log(){},error(){}}});vm.runInContext(edge,h);
  return {sent,handler:h.createPlaceNamesHandler({createClient:()=>client,env:n=>env[n],fetch:async(url,options)=>{sent.push({url,options});return new Response(JSON.stringify({candidates:[{content:{parts:[{text:typeof reply==='string'?reply:JSON.stringify(reply)}]}}]}),{status});}})};
}
const ask=(body,headers={})=>new Request('https://unit.supabase.co/functions/v1/place-names',{method:'POST',headers:{origin:'https://our.test',authorization:'Bearer token',...headers},body:JSON.stringify(body)});
const page={mime:'image/jpeg',data:'aGVsbG8='};
test('only the photos of the letter go to Gemini, in order, and only the words come back',async()=>{
  const h=helper(),r=await h.handler(ask({letter:[page,{mime:'image/png',data:'d29ybGQ='}],story:'不该送出去的故事'})),body=JSON.parse(h.sent[0].options.body);
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{text:'亲爱的小雨：\n今天很想你。'});
  assert.deepEqual(body.contents[0].parts.slice(1),[{inlineData:{mimeType:'image/jpeg',data:'aGVsbG8='}},{inlineData:{mimeType:'image/png',data:'d29ybGQ='}}]);
  assert.doesNotMatch(h.sent[0].options.body,/不该送出去|token|u1|SECRET/);
});
test('strangers and anything that is not one to four photos never reach Gemini',async()=>{
  for(const [options,request,status] of [[{user:null},ask({letter:[page]}),401],[{member:false},ask({letter:[page]}),403],[{},ask({letter:[page]},{origin:'https://evil.test'}),403],[{},ask({letter:[]}),400],[{},ask({letter:Array(5).fill(page)}),400],[{},ask({letter:'x'}),400],[{},ask({letter:[{mime:'text/html',data:'aGVsbG8='}]}),400],[{},ask({letter:[{mime:'image/jpeg',data:'<script>'}]}),400],[{},ask({letter:[{mime:'image/jpeg',data:'A'.repeat(7*1024*1024)}]}),400]]){
    const h=helper(options),r=await h.handler(request);assert.equal(r.status,status);assert.equal(h.sent.length,0);
  }
});
test('a long page is cut at what one letter can hold; a full quota or a broken answer is reported plainly',async()=>{
  assert.equal((await (await helper({reply:{text:'字'.repeat(3000)}}).handler(ask({letter:[page]}))).json()).text.length,2000);
  assert.equal((await helper({status:429}).handler(ask({letter:[page]}))).status,429);
  const r=await helper({reply:'not json'}).handler(ask({letter:[page]}));assert.equal(r.status,502);assert.doesNotMatch(await r.text(),/SECRET|not json/);
});

// ----- In the page -----
test('a handwritten greeting and signature are not doubled',()=>{
  const h=vm.createContext({});vm.runInContext(fn('letterParts'),h);const parts=(...a)=>plain(h.letterParts(...a));
  assert.deepEqual(parts('亲爱的小雨：\n今天很想你。\n阿明','小雨','阿明'),{to:'亲爱的小雨：',body:'今天很想你。'});
  assert.deepEqual(parts('今天很想你。','小雨','阿明'),{to:'小雨：',body:'今天很想你。'});
  assert.deepEqual(parts('小雨：','小雨','阿明'),{to:'小雨：',body:'小雨：'});
  assert.deepEqual(parts('今天下雨了，我们走了很远的路，\n还是很开心','小雨','阿明').to,'小雨：');
});
test('originals go up before the letter, and a retry does not upload a finished page again',async()=>{
  const uploads=[];let fail=true;
  const h=vm.createContext({backend:{url:'https://p.supabase.co',space:'s'},state:{messages:[{id:'m',text:'信'}]},URL:{revokeObjectURL(){}},saved:0,save(){h.saved++;},uploadMediaBlob:async(_,m)=>{if(m.id==='b'&&fail){fail=false;throw Error('offline');}uploads.push(m.id);return 's/'+m.id+'.jpg';}});
  vm.runInContext("var letterScans=[{id:'a',width:1,height:2,blob:{size:3},url:'blob:a'},{id:'b',width:1,height:2,blob:{size:3},url:'blob:b'}];\n"+['uploadScans','keepScans'].map(fn).join('\n'),h);
  await assert.rejects(()=>h.uploadScans({}));const scans=await h.uploadScans({});assert.deepEqual(uploads,['a','b']);
  h.keepScans('m',scans);assert.equal(h.saved,1);assert.equal(h.letterScans.length,0);
  assert.deepEqual(plain(h.state.messages[0].scans[1]),{id:'b',width:1,height:2,size:3,cloud:{path:'s/b.jpg',project:'https://p.supabase.co',space:'s'}});
});
test('an original counts as used while its letter exists or waits in the trash',()=>{
  const DAY=864e5,NOW=Date.parse('2026-12-13'),h=vm.createContext({backend:{space:'s'},state:{dates:[],trash:[],messages:[]}});vm.runInContext(fn('storageReport')+'\n'+fn('recordMedia'),h);
  const files=[{name:'a.jpg',size:5e5,created:NOW-30*DAY}],letter={id:'m',scans:[{id:'a',cloud:{path:'s/a.jpg'}}]};
  h.state.messages=[letter];assert.equal(h.storageReport(files,NOW).spare.length,0);
  h.state.messages=[];h.state.trash=[{id:'m',kind:'message',item:letter}];assert.equal(h.storageReport(files,NOW).spare.length,0);
  h.state.trash=[];assert.deepEqual(plain(h.storageReport(files,NOW).spare),['s/a.jpg']);
});
test('reading with AI is never automatic: the page says where photos go and waits for the button',()=>{
  assert.match(source,/照片还会发给 Google/);
  const calls=source.match(/readScans\b/g);assert.equal(calls.length,2,'defined once, wired to its button once');
  assert.match(source,/getElementById\('letterScanRead'\)\.addEventListener\('click',readScans\)/);
});
