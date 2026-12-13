// Keeps one copy of the page so the diary opens without a network. Memories and photos are not handled here:
// the page itself stores them, and every other request goes straight to the network.
const CACHE='our-everyday-page-v1',HOME=self.registration.scope;

self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('our-everyday-page-')&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.mode!=='navigate'||event.request.method!=='GET'||(url.origin+url.pathname!==HOME&&url.origin+url.pathname!==HOME+'index.html'))return;
  const fresh=(async()=>{
    const response=await fetch(HOME,{cache:'no-cache'});
    if(response.ok)await (await caches.open(CACHE)).put(HOME,response.clone());
    return response;
  })();
  event.waitUntil(fresh.catch(()=>{}));
  event.respondWith((async()=>{
    const saved=await (await caches.open(CACHE)).match(HOME);
    if(!saved)return fresh;
    // A very slow network should not hold up what is already on this phone.
    let timer;const late=new Promise(done=>{timer=setTimeout(()=>done(saved),5000);});
    try{const answer=await Promise.race([fresh,late]);return answer.ok?answer:saved;}catch{return saved;}finally{clearTimeout(timer);}
  })());
});
