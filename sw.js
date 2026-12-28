// Universal: is file ko dobara badalne ki zarurat nahi
const C='basta-cache';
const P='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const F=['./','index.html','manifest.json','icon-192.png','icon-512.png',P+'pdf.min.js',P+'pdf.worker.min.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('basta-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const q=e.request;
  const u=new URL(q.url);
  // dusre app se Share ki gayi PDF
  if(q.method==='POST'&&u.origin===location.origin&&u.searchParams.has('share')){
    e.respondWith((async()=>{
      try{
        const files=(await q.formData()).getAll('pdf'),c=await caches.open('shared-pdf');
        let i=0;for(const f of files)await c.put('shared/'+Date.now()+'-'+(i++),new Response(f,{headers:{'x-name':encodeURIComponent(f.name||'Shared.pdf')}}));
      }catch(x){}
      return Response.redirect('./?shared=1',303);
    })());
    return;
  }
  if(q.method!=='GET')return;
  if(new URL(q.url).origin===location.origin){
    // Apni files: pehle internet se taaza, offline ho to cache se
    e.respondWith(fetch(q,{cache:'no-cache'}).then(r=>{
      if(r.ok){const x=r.clone();e.waitUntil(caches.open(C).then(c=>c.put(q,x)));}
      return r;
    }).catch(()=>caches.match(q,{ignoreSearch:true}).then(r=>r||Response.error())));
  }else{
    e.respondWith(caches.match(q).then(r=>r||fetch(q)));
  }
});
