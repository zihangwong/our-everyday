import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const root=new URL('../',import.meta.url),source=await readFile(new URL('maincode',root),'utf8');
function fn(name){const p=source.indexOf('function '+name+'(');assert.ok(p>0,name);return source.slice(source.slice(p-6,p)==='async '?p-6:p,source.indexOf('\n}',p)+2);}
const plain=value=>JSON.parse(JSON.stringify(value)),DAY=864e5,NOW=Date.parse('2026-12-13T12:00:00Z');
const photo=(id,extra={})=>({id,kind:'image',caption:'',mime:'image/jpeg',...extra}),day=(id,extra={})=>({id,date:'2026-12-01',title:'标题'+id,places:[],media:[],photos:[],...extra});
function diary(dates=[],extra={}){
  const store=new Map(),h={TRASH_DAYS:30,FREE_SPACE:1024**3,BACKUP_LATER_KEY:'later',localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
    backend:{user:'me',space:'s',ready:true,dirty:false},state:{config:{},dates,messages:[],trash:[]},...extra};
  vm.createContext(h);vm.runInContext(['recordMedia','cleanMedia','putInTrash','restoreFromTrash','purgeTrash','trashDaysLeft','storageReport','backupDue','postponeBackup'].map(fn).join('\n'),h);return h;
}
const ids=list=>plain(list.map(x=>x.id));

test('a deleted memory waits 30 days with everything in it and comes back unchanged',()=>{
  const d=day('a',{story:'故事',media:[photo('p',{caption:'说明'})]}),h=diary([d,day('b')]);
  h.putInTrash('date',d,{},NOW);h.state.dates=h.state.dates.filter(x=>x.id!=='a');
  assert.equal(h.purgeTrash(NOW+29*DAY),false);assert.equal(h.trashDaysLeft(h.state.trash[0],NOW+29*DAY),1);
  assert.equal(h.restoreFromTrash('date','a'),'ok');assert.deepEqual(plain(h.state.dates.find(x=>x.id==='a')),plain(d));assert.equal(h.state.trash.length,0);
  h.putInTrash('date',d,{},NOW);h.state.dates=[];assert.equal(h.purgeTrash(NOW+31*DAY),true);assert.equal(h.state.trash.length,0);
});
test('letters and single photos can be restored too; a photo needs its memory',()=>{
  const h=diary([day('a',{media:[photo('p1')]})]);h.putInTrash('message',{id:'m',text:'信',at:'1'},{},NOW);h.putInTrash('media',photo('p2'),{dateId:'a',title:'标题a'},NOW);h.putInTrash('media',photo('p3'),{dateId:'gone',title:'不在了'},NOW);
  assert.equal(h.restoreFromTrash('message','m'),'ok');assert.deepEqual(ids(h.state.messages),['m']);
  assert.equal(h.restoreFromTrash('media','p2'),'ok');assert.deepEqual(ids(h.state.dates[0].media),['p1','p2']);
  assert.equal(h.restoreFromTrash('media','p3'),'no-memory');assert.deepEqual(ids(h.state.trash),['p3']);
});
test('something the other phone kept by editing it does not linger in the trash',()=>{
  const h=diary([day('a')]);h.putInTrash('date',day('a'),{},NOW);assert.equal(h.purgeTrash(NOW),true);assert.equal(h.state.trash.length,0);assert.deepEqual(ids(h.state.dates),['a']);
});
test('deleting on one phone and restoring on another both travel through a merge',()=>{
  const m={};vm.createContext(m);vm.runInContext(['recordMedia','cleanMedia','sameValue','mergeLists','mergeFields','mergeDocuments'].map(fn).join('\n'),m);
  const doc=(dates,trash)=>({config:{},dates,trash,messages:[],proposals:[],meta:{}}),bin=d=>({id:d.id,kind:'date',at:'t',item:d});
  let r=plain(m.mergeDocuments(doc([day('a'),day('b')],[]),doc([day('b')],[bin(day('a'))]),doc([day('a')],[bin(day('b'))]))).document;
  assert.deepEqual([r.dates.length,ids(r.trash).sort()],[0,['a','b']]);
  r=plain(m.mergeDocuments(doc([],[bin(day('a'))]),doc([day('a')],[]),doc([day('new')],[bin(day('a'))]))).document;assert.deepEqual([ids(r.dates).sort(),r.trash.length],[['a','new'],0]);
});
test('space report counts everything, and only old files that nothing mentions are spare',()=>{
  const cloud=p=>({path:'s/'+p}),h=diary([day('a',{media:[photo('big',{cloud:cloud('big.jpg'),previewCloud:cloud('big-preview.jpg')}),photo('done',{small:true,cloud:cloud('done.jpg')}),photo('film',{kind:'video',cloud:cloud('film.mp4')})]})]);
  h.state.trash=[{id:'t',kind:'media',at:new Date(NOW).toISOString(),item:photo('t',{cloud:cloud('trashed.jpg')})}];
  const file=(name,mb,days=30)=>({name,size:mb*1048576,created:NOW-days*DAY});
  const r=plain(h.storageReport([file('big.jpg',4),file('big-preview.jpg',.1),file('done.jpg',2),file('film.mp4',40),file('trashed.jpg',4),file('orphan.jpg',5),file('just-uploaded.jpg',3,1)],NOW));
  assert.deepEqual(r.spare,['s/orphan.jpg']);assert.equal(r.spareBytes,5*1048576);assert.deepEqual(r.large,['big']);assert.ok(r.saving>2*1048576&&r.saving<4*1048576);assert.equal(Math.round(r.used/1048576*10)/10,58.1);
});
test('the backup note appears monthly, once there is something to lose, and can wait',()=>{
  const h=diary([day('a'),day('b')]);assert.equal(h.backupDue(NOW),false);h.state.dates.push(day('c'));assert.equal(h.backupDue(NOW),true);
  h.postponeBackup(NOW);assert.equal(h.backupDue(NOW+6*DAY),false);assert.equal(h.backupDue(NOW+8*DAY),true);
  h.state.config.lastBackup='2026-12-13';assert.equal(h.backupDue(NOW+29*DAY),false);assert.equal(h.backupDue(NOW+31*DAY),true);
  h.backend.ready=false;assert.equal(h.backupDue(NOW+31*DAY),false);
});

test('PostgreSQL itself protects every file still in use, in the trash, new, or owned by someone else',async()=>{
  const db=new PGlite(),u=n=>'00000000-0000-4000-8000-00000000000'+n;
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,created_at timestamptz default now());alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;grant select,insert,update,delete on storage.objects to anon,authenticated;insert into auth.users values('${u(1)}'),('${u(2)}');`);
  for(const file of ['schema.sql','media-cleanup.sql','media-cleanup.sql'])await db.exec(await readFile(new URL('supabase/'+file,root),'utf8'));
  const as=async(n,f)=>{await db.exec(`set role ${n?'authenticated':'anon'};select set_config('request.jwt.claim.sub','${n?u(n):''}',false);`);try{return await f();}finally{await db.exec('reset role');}};
  const space=(await as(1,()=>db.query('select public.create_diary() as v'))).rows[0].v.id,other=(await as(2,()=>db.query('select public.create_diary() as v'))).rows[0].v.id;
  const put=(name,age)=>db.query("insert into storage.objects(bucket_id,name,created_at) values('diary-media',$1,now()-$2::interval)",[name,age]);
  await put(space+'/orphan.jpg','30 days');await as(1,()=>db.query('delete from storage.objects'));assert.equal((await db.query('select * from storage.objects')).rows.length,1,'nothing is spare before the diary has been saved');
  const document={config:{},dates:[{media:[{cloud:{path:space+'/used.jpg'}}]}],trash:[{item:{media:[{cloud:{path:space+'/trashed.jpg'}}]}}]};
  await as(1,()=>db.query('select public.save_diary($1,0,$2)',[space,document]));
  await put(space+'/used.jpg','30 days');await put(space+'/trashed.jpg','30 days');await put(space+'/new.jpg','1 day');await put(other+'/theirs.jpg','30 days');
  const left=async()=>(await db.query('select name from storage.objects order by name')).rows.map(r=>r.name.split('/')[1]).sort();
  await as(2,()=>db.query('delete from storage.objects'));await as(0,()=>db.query('delete from storage.objects').catch(()=>{}));assert.deepEqual(await left(),['new.jpg','orphan.jpg','theirs.jpg','trashed.jpg','used.jpg']);
  await as(1,()=>db.query('delete from storage.objects'));assert.deepEqual(await left(),['new.jpg','theirs.jpg','trashed.jpg','used.jpg']);
});
