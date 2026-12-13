import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile,stat} from 'node:fs/promises';
const root=new URL('../',import.meta.url),source=await readFile(new URL('maincode',root),'utf8');
function fn(name){const p=source.indexOf('function '+name+'(');assert.ok(p>0,name);return source.slice(p,source.indexOf('\n}',p)+2);}
const plain=value=>JSON.parse(JSON.stringify(value));
function phone(extra={}){
  const store=new Map(),h={NEWS_KEY:'news',shownNews:{dates:[],messages:[]},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
    backend:{space:'s',user:'me',ownerId:'me'},state:{config:{myName:'阿明',herName:'小雨'},dates:[],messages:[]},...extra};
  vm.createContext(h);vm.runInContext(['currentLetterIdentity','partnerName','readNews','writeNews','noteArrivals','seeNews','newsLines','isFresh'].map(fn).join('\n'),h);return h;
}
const memory=(id,by)=>({id,title:'标题'+id,date:'2026-12-01',by}),letter=(id,authorId)=>({id,text:'信',at:'2026-12-01',authorId});
function arrive(h,next){const before=h.state;h.state={...before,...next};h.noteArrivals(before,h.state);}

test('a memory and a letter from the other person are announced; my own from another device are not',()=>{
  const h=phone();h.state.dates=[memory('old')];
  arrive(h,{dates:[memory('old'),memory('hers','her'),memory('mine','me'),memory('unsigned'),{...memory('s'),sample:true}],messages:[letter('m1','her'),letter('m2','me')]});
  assert.deepEqual(plain(h.readNews()),{dates:['hers','unsigned'],messages:['m1']});
  assert.deepEqual(plain(h.newsLines()).map(l=>l.text),['小雨写了 2 页新回忆','小雨寄来一封信']);
  const back=phone();back.state.trash=[{id:'restored',kind:'date'}];arrive(back,{dates:[memory('restored','her')],trash:[]});assert.equal(back.newsLines().length,0);
});
test('one new memory is named and opens directly; opening a section clears it but keeps the mark for this visit',()=>{
  const h=phone();arrive(h,{dates:[memory('hers','her')]});
  assert.deepEqual(plain(h.newsLines()),[{kind:'dates',text:'小雨写了一页新回忆：「标题hers」',id:'hers'}]);
  h.seeNews('dates');assert.equal(h.newsLines().length,0);assert.equal(h.isFresh('dates','hers'),true);assert.equal(h.isFresh('dates','other'),false);
});
test('news survives a reload, belongs to one space, and disappears with a deleted memory',()=>{
  const h=phone();arrive(h,{dates:[memory('hers','her')]});
  h.state={...h.state,dates:[]};assert.deepEqual(plain(h.readNews().dates),[]);
  arrive(h,{dates:[memory('again','her')]});h.backend.space='other';assert.deepEqual(plain(h.readNews()),{dates:[],messages:[]});
});
test('without chosen names the other person is called TA',()=>{
  const h=phone();h.state.config={myName:'我',herName:'你'};arrive(h,{messages:[letter('m','her')]});assert.equal(h.newsLines()[0].text,'TA寄来一封信');
  assert.equal(phone({backend:{space:'s',user:'her',ownerId:'me'}}).partnerName(),'阿明');
});

// ----- Photo dates -----
const exif={};vm.createContext(exif);vm.runInContext(fn('photoDate')+'\n'+fn('commonPhotoDate'),exif);
function jpeg({little=true,when='2026:12:01 18:30:00',tag=0x9003,before=0}={}){
  const tiff=Buffer.alloc(80),w16=(v,o)=>little?tiff.writeUInt16LE(v,o):tiff.writeUInt16BE(v,o),w32=(v,o)=>little?tiff.writeUInt32LE(v,o):tiff.writeUInt32BE(v,o);
  tiff.write(little?'II':'MM',0);w16(42,2);w32(8,4);w16(1,8);w16(0x8769,10);w16(4,12);w32(1,14);w32(26,18);
  w16(1,26);w16(tag,28);w16(2,30);w32(20,32);w32(44,36);tiff.write(when+'\0',44,'latin1');
  const app1=Buffer.concat([Buffer.from('Exif\0\0','latin1'),tiff]),seg=(id,data)=>{const h=Buffer.alloc(4);h.writeUInt16BE(id,0);h.writeUInt16BE(data.length+2,2);return Buffer.concat([h,data]);};
  const all=Buffer.concat([Buffer.from([0xff,0xd8]),...(before?[seg(0xffe0,Buffer.alloc(before))]:[]),seg(0xffe1,app1),Buffer.from([0xff,0xda,0,2])]);return all.buffer.slice(all.byteOffset,all.byteOffset+all.length);
}
test('the capture day is read from iPhone and Android JPEG files',()=>{
  assert.equal(exif.photoDate(jpeg()),'2026-12-01');assert.equal(exif.photoDate(jpeg({little:false,when:'2025:01:31 00:00:01',before:14})),'2025-01-31');
});
test('files without a trustworthy day are left alone',()=>{
  for(const bad of [jpeg({when:'0000:00:00 00:00:00'}),jpeg({when:'2026:13:40 00:00:00'}),jpeg({when:'    :  :     :  :  '}),jpeg({tag:0x0132}),new ArrayBuffer(0),new ArrayBuffer(3),Buffer.from('not a photo at all').buffer])assert.equal(exif.photoDate(bad),'');
  const whole=new Uint8Array(jpeg());for(let cut=1;cut<whole.length;cut++)assert.doesNotThrow(()=>exif.photoDate(whole.slice(0,cut).buffer));
  for(let i=0;i<300;i++){const noisy=new Uint8Array(jpeg());for(let j=0;j<6;j++)noisy[2+(i*31+j*17)%(noisy.length-2)]=(i*7+j*53)%256;assert.doesNotThrow(()=>exif.photoDate(noisy.buffer));}
});
test('the day most photos share wins, ties go to the earlier day, and the future is ignored',()=>{
  const pick=list=>plain(exif.commonPhotoDate(list,'2026-12-13'));
  assert.deepEqual(pick(['2026-12-02','2026-12-01','2026-12-02','']),{date:'2026-12-02',days:2});assert.deepEqual(pick(['2026-12-02','2026-12-01']),{date:'2026-12-01',days:2});
  assert.equal(pick(['','2027-01-01']),null);
});

// ----- Home screen app -----
test('the installable app has every file it names, with relative addresses so forks work too',async()=>{
  const manifest=JSON.parse(await readFile(new URL('manifest.webmanifest',root),'utf8'));
  assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');
  for(const icon of manifest.icons){const png=await readFile(new URL(icon.src,root));assert.equal(png.toString('latin1',1,4),'PNG');assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),icon.sizes);}
  assert.match(source,/<link rel="manifest" href="manifest\.webmanifest">/);const touch=source.match(/<link rel="apple-touch-icon" href="([^"]+)">/);await stat(new URL(touch[1],root));
});
test('the page opens offline from its last copy, always prefers the newest one, and leaves other requests alone',async()=>{
  const handlers={},cache=new Map();let online=true,version='one';const scope='https://u.github.io/our-everyday/';
  const ctx={URL,Response,Promise,setTimeout,clearTimeout,self:{registration:{scope},skipWaiting(){},clients:{claim:async()=>{}},addEventListener:(n,f)=>{handlers[n]=f;}},
    caches:{open:async()=>({put:async(k,r)=>{cache.set(String(k),await r.text());},match:async k=>cache.has(String(k))?new Response(cache.get(String(k))):undefined}),keys:async()=>[],delete:async()=>true},
    fetch:async(url,options)=>{assert.equal(options.cache,'no-cache');if(!online)throw new TypeError('offline');return new Response(version);}};
  vm.createContext(ctx);vm.runInContext(await readFile(new URL('sw.js',root),'utf8'),ctx);
  const go=async(url,mode='navigate')=>{let answer;const waits=[];handlers.fetch({request:{url,mode,method:'GET'},respondWith:p=>{answer=p;},waitUntil:p=>waits.push(p)});const r=answer&&await answer;await Promise.all(waits);return r&&r.text();};
  assert.equal(await go(scope),'one');version='two';assert.equal(await go(scope+'#dates'),'two');online=false;assert.equal(await go(scope),'two');
  assert.equal(await go('https://p.supabase.co/rest','cors'),undefined);assert.equal(await go('https://u.github.io/other/'),undefined);
});
