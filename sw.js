const V='reader-8238610302',F=["./", "index.html", "style.css", "epub.js", "app.js", "icon-180.png"];
// app files only: books live in IndexedDB. Other apps share this origin, so touch only reader-* caches.
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>Promise.all(F.map(f=>c.add(new Request(f,{cache:'reload'}))))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('reader-')&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||/\.bin$|shelf\.json$/.test(u.pathname))return;
  e.respondWith(caches.open(V).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)))});
